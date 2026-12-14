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

type Context = RouteContext<"/api/partner/properties/[propertyId]/video">;
const route = "/api/partner/properties/[propertyId]/video";
const uploadSchema = z.object({ action: z.literal("upload"), fileName: z.string().min(1).max(180), mimeType: z.enum(["video/mp4", "video/quicktime"]), sizeBytes: z.number().int().positive().max(100 * 1024 * 1024), checksum: z.string().regex(/^[a-f0-9]{64}$/i) }).strict();
const idSchema = z.string().min(1).max(128).refine(value => !value.includes("/"));
function failure(error: unknown) { const message = error instanceof Error ? error.message : "Unable to manage hotel video."; return Response.json({ error: message }, { status: message === "Unauthenticated." ? 401 : message === "FORBIDDEN" ? 403 : 422 }); }
async function access(context: Context) {
  const user = await getAuthenticatedUser(); if (!user) throw new Error("Unauthenticated.");
  const { propertyId } = await context.params; await propertyOwner(user.uid, propertyId);
  const propertyRef = adminDb.collection("properties").doc(propertyId), property = await propertyRef.get();
  if (!property.exists || property.get("deletedAt")) throw new Error("Hotel not found.");
  return { user, propertyId, propertyRef, property };
}
const rawGET = async (_request: Request, context: Context) => {
  try {
    const { property, propertyId } = await access(context);
    const ids = [...new Set([property.get("videoId"), property.get("pendingVideoId")].filter((id): id is string => typeof id === "string" && Boolean(id)))];
    const docs = ids.length ? await adminDb.getAll(...ids.map(id => adminDb.collection("mediaAssets").doc(id))) : [];
    const videos = await Promise.all(docs.filter(doc => doc.exists && doc.get("kind") === "property_video" && doc.get("propertyId") === propertyId && !doc.get("deletedAt")).map(async doc => ({ id: doc.id, fileName: doc.get("fileName"), status: doc.get("moderationStatus"), publicationStatus: doc.get("publication.status"), error: doc.get("publication.lastErrorCode") ?? null, reason: doc.get("reviewReason") ?? null, active: property.get("videoId") === doc.id, previewUrl: (await createPrivateReadUrl(doc.get("r2ObjectKey"))).url })));
    return Response.json({ videos }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return failure(error); }
};
const rawPOST = async (request: Request, context: Context) => {
  try {
    const { user, propertyId, propertyRef } = await access(context); const body = await request.json();
    if (body.action === "upload") {
      const input = uploadSchema.parse(body), uploadId = randomUUID(), objectKey = `uploads/properties/${propertyId}/${uploadId}`;
      const signed = await createPrivateUploadUrl(objectKey, input.mimeType, input.checksum, 7200, 7200);
      await adminDb.collection("pendingUploads").doc(uploadId).set({ ...input, kind: "property_video", propertyId, ownerId: user.uid, objectKey, expiresAt: Date.now() + 7200_000, createdAt: FieldValue.serverTimestamp() });
      return Response.json({ uploadId, ...signed });
    }
    const { uploadId } = z.object({ action: z.literal("finalize"), uploadId: z.string().uuid() }).strict().parse(body);
    const uploadRef = adminDb.collection("pendingUploads").doc(uploadId), upload = await uploadRef.get(), data = upload.data();
    if (!data || data.kind !== "property_video" || data.ownerId !== user.uid || data.propertyId !== propertyId || data.expiresAt < Date.now()) throw new Error("Upload expired. Please upload again.");
    await verifyR2Object(data.objectKey, data.sizeBytes, data.checksum);
    const assetRef = adminDb.collection("mediaAssets").doc(), originalKey = `originals/properties/${propertyId}/${assetRef.id}`;
    await copyPrivateObject(data.objectKey, originalKey);
    try {
      await verifyR2Object(originalKey, data.sizeBytes, data.checksum);
      await adminDb.runTransaction(async tx => {
        const [pending, property, membership] = await Promise.all([tx.get(uploadRef), tx.get(propertyRef), tx.get(adminDb.collection("propertyMemberships").doc(`${propertyId}_${user.uid}`))]);
        if (!pending.exists || pending.get("expiresAt") < Date.now()) throw new Error("Upload expired. Please upload again.");
        if (!property.exists || property.get("deletedAt") || membership.get("status") !== "active" || membership.get("role") !== "owner") throw new Error("FORBIDDEN");
        if (property.get("pendingVideoId")) throw new Error("Remove the current processing video before uploading another.");
        tx.create(assetRef, { kind: "property_video", propertyId, ownerId: user.uid, fileName: data.fileName, mimeType: data.mimeType, sizeBytes: data.sizeBytes, checksum: data.checksum.toLowerCase(), r2ObjectKey: originalKey, moderationStatus: "approved", publication: { status: "private", variants: {} }, createdAt: FieldValue.serverTimestamp(), createdBy: user.uid, updatedAt: FieldValue.serverTimestamp() });
        enqueuePublicationInTransaction(tx, { operation: "publish", assetType: "property_video", assetId: assetRef.id, sourceCollection: "mediaAssets", sourceObjectKey: originalKey, sourceChecksum: data.checksum.toLowerCase() });
        tx.update(propertyRef, { pendingVideoId: assetRef.id, updatedAt: FieldValue.serverTimestamp() }); tx.delete(uploadRef);
      });
    } catch (error) { await deletePrivateObject(originalKey).catch(() => {}); throw error; }
    await deletePrivateObject(data.objectKey).catch(() => {}); return Response.json({ id: assetRef.id });
  } catch (error) { return failure(error); }
};
const rawDELETE = async (request: Request, context: Context) => {
  try {
    const { user, propertyId, propertyRef } = await access(context);
    const { id } = z.object({ id: idSchema }).strict().parse(await request.json());
    await adminDb.runTransaction(async tx => {
      const assetRef = adminDb.collection("mediaAssets").doc(id);
      const [property, asset, membership] = await Promise.all([tx.get(propertyRef), tx.get(assetRef), tx.get(adminDb.collection("propertyMemberships").doc(`${propertyId}_${user.uid}`))]);
      if (!property.exists || property.get("deletedAt") || membership.get("status") !== "active" || membership.get("role") !== "owner") throw new Error("FORBIDDEN");
      const data = asset.data(); if (!data || data.kind !== "property_video" || data.propertyId !== propertyId || ![property.get("videoId"), property.get("pendingVideoId")].includes(id)) throw new Error("Video not found.");
      tx.update(propertyRef, { ...(property.get("videoId") === id ? { videoId: null } : {}), ...(property.get("pendingVideoId") === id ? { pendingVideoId: null } : {}), updatedAt: FieldValue.serverTimestamp() });
      tx.update(assetRef, { moderationStatus: "rejected", deletedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
      enqueuePublicationInTransaction(tx, { operation: "unpublish", assetType: "property_video", assetId: id, sourceCollection: "mediaAssets", sourceObjectKey: data.r2ObjectKey, sourceChecksum: data.checksum });
    });
    await invalidatePublic("search:*"); return Response.json({ ok: true });
  } catch (error) { return failure(error); }
};
export const GET = withApiHandler(rawGET, { route, auth: "read", requireAuth: true, cache: "private" });
export const POST = withApiHandler(rawPOST, { route, auth: "strict", requireAuth: true, cache: "private" });
export const DELETE = withApiHandler(rawDELETE, { route, auth: "strict", requireAuth: true, cache: "private" });
