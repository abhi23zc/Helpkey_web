import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { withApiHandler } from "@/lib/api/handler";
import { invalidatePublic } from "@/lib/api/cache";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { propertyOwner } from "@/lib/partner/service";
import { enqueuePublicationInTransaction } from "@/lib/media-publication";
import { copyPrivateObject, createPrivateReadUrl, createPrivateUploadUrl, deletePrivateObject, verifyR2Object } from "@/lib/r2";

type Context = RouteContext<"/api/partner/properties/[propertyId]/room-types/[roomTypeId]/video">;
const route = "/api/partner/properties/[propertyId]/room-types/[roomTypeId]/video";
const uploadSchema = z.object({ action: z.literal("upload"), fileName: z.string().min(1).max(180), mimeType: z.enum(["video/mp4", "video/quicktime"]), sizeBytes: z.number().int().positive().max(100 * 1024 * 1024), checksum: z.string().regex(/^[a-f0-9]{64}$/i) }).strict();
const finalizeSchema = z.object({ action: z.literal("finalize"), uploadId: z.string().uuid() }).strict();
const processSchema = z.object({ action: z.literal("process"), id: z.string().min(1).max(128).refine(value => !value.includes("/")) }).strict();
function failure(error: unknown, fallback: string) { const message = error instanceof Error ? error.message : fallback; return Response.json({ error: message }, { status: message === "Unauthenticated." ? 401 : message === "FORBIDDEN" ? 403 : 422 }); }

async function access(context: Context) {
  const user = await getAuthenticatedUser(); if (!user) throw new Error("Unauthenticated.");
  const { propertyId, roomTypeId } = await context.params;
  await propertyOwner(user.uid, propertyId);
  const roomRef = adminDb.collection("roomTypes").doc(roomTypeId), room = await roomRef.get();
  if (!room.exists || room.get("propertyId") !== propertyId || room.get("status") === "archived") throw new Error("Room not found.");
  return { user, propertyId, roomTypeId, roomRef, room };
}

const rawGET = async (_request: Request, context: Context) => {
  try {
    const { room, propertyId, roomTypeId } = await access(context);
    const ids = [...new Set([room.get("videoId"), room.get("pendingVideoId")].filter((id): id is string => typeof id === "string" && Boolean(id)))];
    const docs = ids.length ? await adminDb.getAll(...ids.map(id => adminDb.collection("mediaAssets").doc(id))) : [];
    const videos = await Promise.all(docs.filter(doc => doc.exists && doc.get("kind") === "room_video" && doc.get("propertyId") === propertyId && doc.get("roomTypeId") === roomTypeId).map(async doc => ({ id: doc.id, fileName: doc.get("fileName"), status: doc.get("moderationStatus"), publicationStatus: doc.get("publication.status"), error: doc.get("publication.lastErrorCode") ?? null, reason: doc.get("reviewReason") ?? null, active: room.get("videoId") === doc.id, previewUrl: (await createPrivateReadUrl(doc.get("r2ObjectKey"))).url })));
    return Response.json({ videos }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error, "Unable to load room video."); }
};

const rawPOST = async (request: Request, context: Context) => {
  try {
    const { user, propertyId, roomTypeId, roomRef } = await access(context);
    const body = await request.json();
    if (body.action === "process") {
      const { id } = processSchema.parse(body);
      const assetRef = adminDb.collection("mediaAssets").doc(id);
      await adminDb.runTransaction(async tx => {
        const [room, asset, property, membership] = await Promise.all([tx.get(roomRef), tx.get(assetRef), tx.get(adminDb.collection("properties").doc(propertyId)), tx.get(adminDb.collection("propertyMemberships").doc(`${propertyId}_${user.uid}`))]);
        const data = asset.data();
        if (!property.exists || property.get("deletedAt") || membership.get("status") !== "active" || membership.get("role") !== "owner") throw new Error("FORBIDDEN");
        if (!room.exists || room.get("propertyId") !== propertyId || room.get("status") === "archived" || room.get("pendingVideoId") !== id || !data || data.kind !== "room_video" || data.propertyId !== propertyId || data.roomTypeId !== roomTypeId || data.deletedAt) throw new Error("Video not found.");
        if (data.moderationStatus !== "pending") return;
        if (typeof data.r2ObjectKey !== "string" || typeof data.checksum !== "string") throw new Error("Video cannot be processed.");
        tx.update(assetRef, { moderationStatus: "approved", updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
        enqueuePublicationInTransaction(tx, { operation: "publish", assetType: "room_video", assetId: id, sourceCollection: "mediaAssets", sourceObjectKey: data.r2ObjectKey, sourceChecksum: data.checksum });
      });
      return Response.json({ ok: true });
    }
    if (body.action === "upload") {
      const input = uploadSchema.parse(body), uploadId = randomUUID(), objectKey = `uploads/properties/${propertyId}/${uploadId}`;
      const signed = await createPrivateUploadUrl(objectKey, input.mimeType, input.checksum, 2 * 60 * 60, 2 * 60 * 60);
      await adminDb.collection("pendingUploads").doc(uploadId).set({ ...input, kind: "room_video", propertyId, roomTypeId, ownerId: user.uid, objectKey, expiresAt: Date.now() + 2 * 60 * 60_000, createdAt: FieldValue.serverTimestamp() });
      return Response.json({ uploadId, ...signed });
    }
    const { uploadId } = finalizeSchema.parse(body), uploadRef = adminDb.collection("pendingUploads").doc(uploadId), upload = await uploadRef.get(), data = upload.data();
    if (!data || data.kind !== "room_video" || data.ownerId !== user.uid || data.propertyId !== propertyId || data.roomTypeId !== roomTypeId || data.expiresAt < Date.now()) throw new Error("Upload expired. Please upload again.");
    await verifyR2Object(data.objectKey, data.sizeBytes, data.checksum);
    const assetRef = adminDb.collection("mediaAssets").doc(), originalKey = `originals/properties/${propertyId}/${assetRef.id}`;
    await copyPrivateObject(data.objectKey, originalKey);
    try {
      await verifyR2Object(originalKey, data.sizeBytes, data.checksum);
      await adminDb.runTransaction(async tx => {
        const [pending, room, property, membership] = await Promise.all([tx.get(uploadRef), tx.get(roomRef), tx.get(adminDb.collection("properties").doc(propertyId)), tx.get(adminDb.collection("propertyMemberships").doc(`${propertyId}_${user.uid}`))]);
        if (!pending.exists || pending.get("expiresAt") < Date.now() || !room.exists || room.get("propertyId") !== propertyId || room.get("status") === "archived") throw new Error("Upload expired or room unavailable.");
        if (!property.exists || property.get("deletedAt") || membership.get("status") !== "active" || membership.get("role") !== "owner") throw new Error("FORBIDDEN");
        if (room.get("pendingVideoId")) throw new Error("Remove the current pending video before uploading another.");
        tx.create(assetRef, { kind: "room_video", propertyId, roomTypeId, ownerId: user.uid, fileName: data.fileName, mimeType: data.mimeType, sizeBytes: data.sizeBytes, checksum: data.checksum.toLowerCase(), r2ObjectKey: originalKey, moderationStatus: "approved", publication: { status: "private", variants: {} }, createdAt: FieldValue.serverTimestamp(), createdBy: user.uid, updatedAt: FieldValue.serverTimestamp() });
        enqueuePublicationInTransaction(tx, { operation: "publish", assetType: "room_video", assetId: assetRef.id, sourceCollection: "mediaAssets", sourceObjectKey: originalKey, sourceChecksum: data.checksum.toLowerCase() });
        tx.update(roomRef, { pendingVideoId: assetRef.id, updatedAt: FieldValue.serverTimestamp() });
        tx.delete(uploadRef);
      });
    } catch (error) { await deletePrivateObject(originalKey).catch(() => {}); throw error; }
    await deletePrivateObject(data.objectKey).catch(() => {});
    return Response.json({ id: assetRef.id });
  } catch (error) { return failure(error, "Unable to upload room video."); }
};

const rawDELETE = async (request: Request, context: Context) => {
  try {
    const { user, propertyId, roomTypeId, roomRef } = await access(context);
    const { id } = z.object({ id: z.string().min(1).max(128).refine(value => !value.includes("/")) }).strict().parse(await request.json());
    await adminDb.runTransaction(async tx => {
      const assetRef = adminDb.collection("mediaAssets").doc(id), [room, asset] = await Promise.all([tx.get(roomRef), tx.get(assetRef)]), data = asset.data();
      if (!data || data.kind !== "room_video" || data.propertyId !== propertyId || data.roomTypeId !== roomTypeId || ![room.get("videoId"), room.get("pendingVideoId")].includes(id)) throw new Error("Video not found.");
      tx.update(roomRef, { ...(room.get("videoId") === id ? { videoId: null } : {}), ...(room.get("pendingVideoId") === id ? { pendingVideoId: null } : {}), updatedAt: FieldValue.serverTimestamp() });
      tx.update(assetRef, { moderationStatus: "rejected", deletedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
      enqueuePublicationInTransaction(tx, { operation: "unpublish", assetType: "room_video", assetId: id, sourceCollection: "mediaAssets", sourceObjectKey: data.r2ObjectKey, sourceChecksum: data.checksum });
    });
    await invalidatePublic("search:*");
    return Response.json({ ok: true });
  } catch (error) { return failure(error, "Unable to delete video."); }
};

export const GET = withApiHandler(rawGET, { route, auth: "read", requireAuth: true, cache: "private" });
export const POST = withApiHandler(rawPOST, { route, auth: "strict", requireAuth: true, cache: "private" });
export const DELETE = withApiHandler(rawDELETE, { route, auth: "strict", requireAuth: true, cache: "private" });
