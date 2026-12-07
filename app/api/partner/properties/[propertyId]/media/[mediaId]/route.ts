import { enqueueProjection } from "@/lib/projections";
import { withApiHandler } from "@/lib/api/handler";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { propertyOwner } from "@/lib/partner/service";
import { deletePrivateObject } from "@/lib/r2";
import { photoCategoryValues, isRoomPhoto } from "@/lib/partner/photo-requirements";
import { invalidatePublic } from "@/lib/api/cache";
import { enqueuePublicationInTransaction } from "@/lib/media-publication";

const schema = z
  .object({
    altText: z.string().max(125).optional(),
    makeCover: z.literal(true).optional(),
    category: z.enum(photoCategoryValues).optional(),
    roomTypeId: z.string().min(1).max(128).nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "NOTHING_TO_UPDATE",
  });

const rawPATCH = async function PATCH(
  request: Request,
  { params }: RouteContext<"/api/partner/properties/[propertyId]/media/[mediaId]">,
) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });

  try {
    const { propertyId, mediaId } = await params;
    const propertyRef = await propertyOwner(user.uid, propertyId);
    const input = schema.parse(await request.json());

    const mediaRef = adminDb.collection("mediaAssets").doc(mediaId);
    await adminDb.runTransaction(async tx => {
      const [media, property, rooms, membership] = await Promise.all([
        tx.get(mediaRef), tx.get(propertyRef),
        tx.get(adminDb.collection("roomTypes").where("propertyId", "==", propertyId)),
        tx.get(adminDb.collection("propertyMemberships").doc(`${propertyId}_${user.uid}`)),
      ]);
      if (!property.exists || (membership.get("status") !== "active" || membership.get("role") !== "owner")) throw new Error("FORBIDDEN");
      if (!media.exists || media.get("propertyId") !== propertyId || media.get("kind") !== "property_image") throw new Error("MEDIA_NOT_FOUND");
      if (input.makeCover && !["pending", "approved"].includes(media.get("moderationStatus") ?? media.get("status"))) throw new Error("Choose a pending or approved property photo as the cover.");
      const now = FieldValue.serverTimestamp();
      const update: Record<string, unknown> = { updatedAt: now, updatedBy: user.uid };
      if (input.altText !== undefined) update.altText = input.altText;
      if (input.category !== undefined || input.roomTypeId !== undefined) {
        const category = input.category ?? media.get("category");
        const selected = input.roomTypeId !== undefined ? input.roomTypeId : media.get("roomTypeId");
        if (!isRoomPhoto(category) && input.roomTypeId) throw new Error("Only bedroom and bathroom photos can be assigned to a room type.");
        const roomTypeId = isRoomPhoto(category) ? selected : null;
        if (roomTypeId && !rooms.docs.some(room => room.id === roomTypeId && room.get("status") !== "archived")) throw new Error("ROOM_TYPE_NOT_FOUND");
        Object.assign(update, { category, roomTypeId: roomTypeId ?? null });
        // Changing between room photo categories must not alter shared assignments.
        const preserveAssignments = input.roomTypeId === undefined && isRoomPhoto(media.get("category")) && isRoomPhoto(category);
        for (const room of preserveAssignments ? [] : rooms.docs) {
          const previous: string[] = room.get("mediaIds") ?? [];
          const mediaIds = previous.filter(id => id !== mediaId);
          if (room.id === roomTypeId) mediaIds.push(mediaId);
          if (previous.includes(mediaId) || room.id === roomTypeId || room.get("coverMediaId") === mediaId) {
            const cover = room.get("coverMediaId");
            tx.update(room.ref, { mediaIds, coverMediaId: cover === mediaId && room.id !== roomTypeId ? mediaIds[0] ?? null : cover || (room.id === roomTypeId && category === "room" ? mediaId : null), updatedAt: now, updatedBy: user.uid });
          }
        }
      }
      tx.update(mediaRef, update);
      if (input.makeCover) tx.update(propertyRef, { coverMediaId: mediaId, updatedAt: now, updatedBy: user.uid });
      enqueueProjection(tx, "property_search", propertyId, 1, { components: ["cover"] });
    });

    await invalidatePublic("property:*", "home", "search:*");

    return Response.json({ ok: true, mediaId, ...(input.makeCover ? { coverMediaId: mediaId } : {}), ...(input.altText !== undefined ? { altText: input.altText } : {}) });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to update photo." },
      { status: 422 },
    );
  }
}

const rawDELETE = async function DELETE(
  _request: Request,
  { params }: RouteContext<"/api/partner/properties/[propertyId]/media/[mediaId]">,
) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });

  try {
    const { propertyId, mediaId } = await params;
    const propertyRef = await propertyOwner(user.uid, propertyId);
    const mediaRef = adminDb.collection("mediaAssets").doc(mediaId);
    const { fallbackCoverId, objectKey } = await adminDb.runTransaction(async tx => {
      const [property, media, rooms, membership] = await Promise.all([
        tx.get(propertyRef), tx.get(mediaRef),
        tx.get(adminDb.collection("roomTypes").where("propertyId", "==", propertyId)),
        tx.get(adminDb.collection("propertyMemberships").doc(`${propertyId}_${user.uid}`)),
      ]);
      if (!property.exists || membership.get("status") !== "active" || membership.get("role") !== "owner") throw new Error("FORBIDDEN");
      const propertyData = property.data()!;
      const mediaData = media.data();
      if (!mediaData || mediaData.propertyId !== propertyId || mediaData.kind !== "property_image") throw new Error("MEDIA_NOT_FOUND");
      const remaining = (Array.isArray(propertyData.mediaIds) ? propertyData.mediaIds : []).filter((id: unknown): id is string => typeof id === "string" && id !== mediaId);
      const fallbackCoverId = propertyData.coverMediaId === mediaId ? remaining[0] ?? null : propertyData.coverMediaId ?? null;
      tx.update(propertyRef, { mediaIds: remaining, coverMediaId: fallbackCoverId, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
      for (const room of rooms.docs) {
        const data = room.data();
        const ids = Array.isArray(data.mediaIds) ? data.mediaIds : [];
        const mediaIds = ids.filter((id: unknown) => id !== mediaId);
        if (mediaIds.length !== ids.length || data.coverMediaId === mediaId) tx.update(room.ref, { mediaIds, coverMediaId: data.coverMediaId === mediaId ? mediaIds[0] ?? null : data.coverMediaId ?? null, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
      }
      // Keep a detached record until the publication worker has removed any public variants.
      if (typeof mediaData.r2ObjectKey === "string" && typeof mediaData.checksum === "string") {
        tx.update(mediaRef, { propertyId: null, roomTypeId: null, moderationStatus: "rejected", deletedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
        enqueuePublicationInTransaction(tx, { operation: "unpublish", assetType: "property_image", assetId: mediaId, sourceCollection: "mediaAssets", sourceObjectKey: mediaData.r2ObjectKey, sourceChecksum: mediaData.checksum });
      } else tx.delete(mediaRef);
      enqueueProjection(tx, "property_search", propertyId, 1, { components: ["cover"] });
      return { fallbackCoverId, objectKey: mediaData.r2ObjectKey as string | undefined };
    });
    if (objectKey) await deletePrivateObject(objectKey).catch(() => {});
    await invalidatePublic("property:*", "home", "search:*", "bookable:*");
    return Response.json({ ok: true, mediaId, coverMediaId: fallbackCoverId });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to remove photo." }, { status: 422 });
  }
}

export const PATCH = withApiHandler(rawPATCH, { route: "/api/partner/properties/[propertyId]/media/[mediaId]", auth: "strict", requireAuth: true, cache: "private" });
export const DELETE = withApiHandler(rawDELETE, { route: "/api/partner/properties/[propertyId]/media/[mediaId]", auth: "strict", requireAuth: true, cache: "private" });
