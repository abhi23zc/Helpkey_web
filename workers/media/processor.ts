import { createHash } from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import sharp from "sharp";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import { UnrecoverableError, type Job } from "bullmq";
import { db } from "./firebase";
import type { PublicationJob } from "./queue";
import { publicationSchema } from "../../lib/background/jobs";
import { withFencedLease } from "../shared/lease";
import { executeOutbox } from "../shared/outbox";
import { writeProjection } from "../../lib/background/enqueue";
import { deletePrivateObject, deletePublicObject, getPrivateObject, headPrivateObject, headPublicObject, purgePublicUrls, putPublicObject, putPublicFile } from "./r2";
import { inspectRoomVideo, transcodeRoomVideo, MAX_ROOM_VIDEO_BYTES } from "./video";
import { writePublication } from "../../lib/background/publication";

type VariantName = "thumb" | "card" | "large";
type Variant = { objectKey: string; width: number; height: number; byteSize: number; mimeType: "image/webp" };
const variants: Record<VariantName, { width: number; quality: number }> = { thumb: { width: 384, quality: 72 }, card: { width: 960, quality: 78 }, large: { width: 1920, quality: 82 } };
const sourceLimit = 25 * 1024 * 1024, pixelLimit = 64_000_000;
const terminalCodes = new Set(["MEDIA_CHECKSUM_MISMATCH", "MEDIA_UNSUPPORTED_TYPE", "MEDIA_DECODE_FAILED", "MEDIA_DIMENSIONS_INVALID", "MEDIA_NOT_APPROVED", "ROOM_VIDEO_SIZE_INVALID", "ROOM_VIDEO_CHECKSUM_MISMATCH", "ROOM_VIDEO_INVALID_CONTENT"]);
function cleanChecksum(value: unknown) { return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null; }
const isVideo = (type: PublicationJob["assetType"]) => type === "room_video" || type === "property_video";
function objectPrefix(job: PublicationJob) { return `${job.assetType === "review_photo" ? "reviews" : job.assetType === "room_video" ? "room-videos" : job.assetType === "property_video" ? "property-videos" : "properties"}/${job.assetId}/${job.sourceChecksum}${job.requestId ? `/${job.requestId}` : ""}`; }

async function publishVideo(job: PublicationJob) {
  const dir = await mkdtemp(join(tmpdir(), "helpkey-room-video-"));
  try {
    const input = join(dir, "input"), output = join(dir, "video.mp4"), poster = join(dir, "poster.jpg");
    const source = await getPrivateObject(job.sourceObjectKey);
    if (!source.Body || !source.ContentLength || source.ContentLength > MAX_ROOM_VIDEO_BYTES) throw new Error("ROOM_VIDEO_SIZE_INVALID");
    await pipeline(source.Body as Readable, createWriteStream(input));
    await inspectRoomVideo(input, job.sourceChecksum);
    await transcodeRoomVideo(input, output, poster);
    const prefix = objectPrefix(job), videoKey = `${prefix}/video.mp4`, posterKey = `${prefix}/poster.jpg`;
    const metadata = { sourcechecksum: job.sourceChecksum, mediaid: job.assetId };
    await putPublicFile(videoKey, output, "video/mp4", metadata);
    await putPublicFile(posterKey, poster, "image/jpeg", metadata);
    const [videoStat, posterStat, videoHead, posterHead] = await Promise.all([stat(output), stat(poster), headPublicObject(videoKey), headPublicObject(posterKey)]);
    if (!videoStat.size || !posterStat.size || videoHead.ContentLength !== videoStat.size || posterHead.ContentLength !== posterStat.size || videoHead.ContentType !== "video/mp4" || posterHead.ContentType !== "image/jpeg" || videoHead.Metadata?.sourcechecksum !== job.sourceChecksum || posterHead.Metadata?.sourcechecksum !== job.sourceChecksum) throw new Error("MEDIA_PUBLICATION_FAILED");
    return { video: { objectKey: videoKey, mimeType: "video/mp4", byteSize: videoStat.size }, poster: { objectKey: posterKey, mimeType: "image/jpeg", byteSize: posterStat.size } };
  } finally { await rm(dir, { recursive: true, force: true }); }
}
function code(error: unknown) { const message = error instanceof Error ? error.message : "MEDIA_PUBLICATION_FAILED"; return ["MEDIA_SOURCE_MISSING", "MEDIA_CHECKSUM_MISMATCH", "MEDIA_UNSUPPORTED_TYPE", "MEDIA_DECODE_FAILED", "MEDIA_DIMENSIONS_INVALID", "MEDIA_NOT_APPROVED", "MEDIA_STALE_JOB", "CACHE_PURGE_FAILED", "ROOM_VIDEO_SIZE_INVALID", "ROOM_VIDEO_CHECKSUM_MISMATCH", "ROOM_VIDEO_INVALID_CONTENT", "ROOM_VIDEO_PROCESSING_FAILED"].includes(message) ? message : "MEDIA_PUBLICATION_FAILED"; }

async function publish(job: PublicationJob) {
  const source = await getPrivateObject(job.sourceObjectKey).catch(() => { throw new Error("MEDIA_SOURCE_MISSING"); });
  if (!source.Body || !source.ContentLength || source.ContentLength > sourceLimit) throw new Error("MEDIA_DIMENSIONS_INVALID");
  const input = Buffer.from(await source.Body.transformToByteArray());
  if (createHash("sha256").update(input).digest("hex") !== job.sourceChecksum) throw new Error("MEDIA_CHECKSUM_MISMATCH");
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>; try { meta = await sharp(input, { animated: false, limitInputPixels: pixelLimit, failOn: "warning" }).metadata(); } catch { throw new Error("MEDIA_DECODE_FAILED"); }
  if (!meta.width || !meta.height || (meta.pages ?? 1) > 1) throw new Error("MEDIA_DIMENSIONS_INVALID");
  const contentTypes: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif", tiff: "image/tiff", heif: "image/heif" };
  if (!meta.format || !contentTypes[meta.format] || (source.ContentType && contentTypes[meta.format] !== source.ContentType.toLowerCase())) throw new Error("MEDIA_UNSUPPORTED_TYPE");
  const output: Partial<Record<VariantName, Variant>> = {};
  for (const name of Object.keys(variants) as VariantName[]) {
    const options = variants[name], objectKey = `${objectPrefix(job)}/${name}.webp`;
    const rendered = await sharp(input, { animated: false, limitInputPixels: pixelLimit, failOn: "warning" }).rotate().resize({ width: options.width, withoutEnlargement: true }).webp({ quality: options.quality }).toBuffer({ resolveWithObject: true });
    const existing = await headPublicObject(objectKey).catch(() => null);
    if (existing?.Metadata?.sourcechecksum !== job.sourceChecksum || existing.Metadata?.mediaid !== job.assetId || existing.Metadata?.variant !== name) await putPublicObject(objectKey, rendered.data, { sourcechecksum: job.sourceChecksum, mediaid: job.assetId, variant: name });
    const verified = await headPublicObject(objectKey);
    if (verified.ContentLength !== rendered.data.byteLength || verified.ContentType !== "image/webp" || verified.Metadata?.sourcechecksum !== job.sourceChecksum || verified.Metadata?.mediaid !== job.assetId || verified.Metadata?.variant !== name) throw new Error("MEDIA_PUBLICATION_FAILED");
    output[name] = { objectKey, width: rendered.info.width, height: rendered.info.height, byteSize: rendered.data.byteLength, mimeType: "image/webp" };
  }
  if ((await headPrivateObject(job.sourceObjectKey)).Metadata?.sha256 !== job.sourceChecksum) throw new Error("MEDIA_CHECKSUM_MISMATCH");
  return output;
}
function variantKeys(asset: FirebaseFirestore.DocumentData) {
  return Object.values(asset.publication?.variants ?? {}).flatMap(value => typeof (value as { objectKey?: unknown })?.objectKey === "string" ? [(value as { objectKey: string }).objectKey] : []);
}
async function removeKeys(keys: string[]) { await Promise.all(keys.map(deletePublicObject)); if (keys.length) await purgePublicUrls(keys); }
async function unpublish(asset: FirebaseFirestore.DocumentData) { await removeKeys([...new Set([...variantKeys(asset), ...(asset.publication?.cleanupKeys ?? [])])]); }

async function deletePartial(job: PublicationJob) { const names = isVideo(job.assetType) ? ["video.mp4", "poster.jpg"] : (Object.keys(variants) as VariantName[]).map(name => `${name}.webp`); await Promise.all(names.map((name) => deletePublicObject(`${objectPrefix(job)}/${name}`).catch(() => undefined))); }

export async function processPublication(job: Job<PublicationJob>) {
  await executeOutbox(db, job, "mediaPublicationOutbox", "mediaPublicationJobs", async () => {
    const data = publicationSchema.parse(job.data);
    await withFencedLease(db, `media:${data.sourceCollection}:${data.assetId}`, async assert => {
      const ref = db.collection(data.sourceCollection).doc(data.assetId);
      let previous: FirebaseFirestore.DocumentData | undefined;
      const ready = await db.runTransaction(async tx => {
        await assert(tx);
        const asset = (await tx.get(ref)).data(); previous = asset;
        if (!asset || (asset.publication?.requestId && asset.publication.requestId !== data.requestId)) return false;
        if (asset.r2ObjectKey !== data.sourceObjectKey || cleanChecksum(asset.checksum) !== data.sourceChecksum) throw new UnrecoverableError("MEDIA_CHECKSUM_MISMATCH");
        const approved = (asset.moderationStatus ?? asset.status) === "approved";
        if (approved !== (data.operation === "publish")) return false;
        // Resume acknowledgement after a successful commit without generating images again.
        if (data.requestId && ["published", "private"].includes(asset.publication?.status)) return false;
        tx.set(ref, { publication: { status: data.operation === "publish" ? "processing" : "unpublishing", updatedAt: FieldValue.serverTimestamp() } }, { merge: true });
        return true;
      });
      const cleanup = async () => {
        const asset = (await ref.get()).data();
        if (!asset || asset.publication?.requestId !== data.requestId) return;
        if (asset.publication?.cleanupKeys?.length) {
          await removeKeys(asset.publication.cleanupKeys);
          await db.runTransaction(async tx => {
            await assert(tx);
            const current = (await tx.get(ref)).data();
            if (current?.publication?.requestId === data.requestId) tx.update(ref, { "publication.cleanupKeys": [] });
          });
        }
        if (isVideo(data.assetType) && data.operation === "unpublish" && asset.deletedAt && asset.publication?.status === "private") await deletePrivateObject(data.sourceObjectKey);
      };
      if (!ready) { if (data.requestId && previous?.publication?.requestId === data.requestId) await cleanup(); return; }
      let publicationCommitted = false;
      try {
        const generated = data.operation === "publish" ? isVideo(data.assetType) ? await publishVideo(data) : await publish(data) : (await unpublish(previous!), {});
        const committed = await db.runTransaction(async tx => {
          await assert(tx);
          const current = (await tx.get(ref)).data();
          if (!current || (data.requestId && current.publication?.requestId !== data.requestId) || ((current.moderationStatus ?? current.status) === "approved") !== (data.operation === "publish")) return false;
          if (current.r2ObjectKey !== data.sourceObjectKey || cleanChecksum(current.checksum) !== data.sourceChecksum) throw new UnrecoverableError("MEDIA_CHECKSUM_MISMATCH");
          if (isVideo(data.assetType) && data.operation === "publish") {
            const roomRef = data.assetType === "room_video" ? db.collection("roomTypes").doc(current.roomTypeId) : db.collection("properties").doc(current.propertyId);
            const room = await tx.get(roomRef);
            if (!room.exists || room.get("deletedAt") || (data.assetType === "room_video" && room.get("propertyId") !== current.propertyId) || room.get("pendingVideoId") !== data.assetId) return false;
            const oldId = room.get("videoId");
            const old = oldId && oldId !== data.assetId ? await tx.get(db.collection("mediaAssets").doc(oldId)) : null;
            tx.update(roomRef, { videoId: data.assetId, pendingVideoId: null, updatedAt: FieldValue.serverTimestamp() });
            if (old?.exists && old.get("propertyId") === current.propertyId && old.get("kind") === data.assetType) {
              tx.update(old.ref, { moderationStatus: "rejected", deletedAt: FieldValue.serverTimestamp() });
              writePublication(db, tx, { operation: "unpublish", assetType: data.assetType, assetId: old.id, sourceCollection: "mediaAssets", sourceObjectKey: old.get("r2ObjectKey"), sourceChecksum: old.get("checksum") });
            }
          }
          tx.update(ref, { publication: { ...(data.requestId ? { requestId: data.requestId } : {}), status: data.operation === "publish" ? "published" : "private", sourceChecksum: data.sourceChecksum, variants: generated, cleanupKeys: data.operation === "publish" ? [...new Set([...variantKeys(previous!), ...(previous!.publication?.cleanupKeys ?? [])])] : [], attempts: job.attemptsMade + 1, lastErrorCode: null, queuedAt: current.publication?.queuedAt ?? null, publishedAt: data.operation === "publish" ? FieldValue.serverTimestamp() : null, updatedAt: FieldValue.serverTimestamp() } });
          if (current.propertyId) writeProjection(db, tx, "property_search", current.propertyId, 1, { components: ["cover"] });
          if ((data.assetType === "review_photo" || isVideo(data.assetType)) && current.propertyId) writeProjection(db, tx, "cache_invalidation", current.propertyId);
          return true;
        });
        publicationCommitted = committed;
        if (!committed && data.operation === "publish" && data.requestId) await deletePartial(data);
        // Old generations are kept until replacement commits. They are never the new generation's keys.
        if (committed && data.requestId) await cleanup();
      } catch (error) {
        if (!publicationCommitted && isVideo(data.assetType) && data.operation === "publish") await deletePartial(data);
        const errorCode = code(error);
        const exhausted = terminalCodes.has(errorCode) || job.attemptsMade + 1 >= (job.opts?.attempts ?? 1);
        await db.runTransaction(async tx => {
          await assert(tx);
          const current = (await tx.get(ref)).data();
          if (current && (!data.requestId || current.publication?.requestId === data.requestId)) tx.set(ref, { publication: { ...(!publicationCommitted && exhausted ? { status: "failed" } : {}), lastErrorCode: errorCode, updatedAt: FieldValue.serverTimestamp() } }, { merge: true });
        });
        if (terminalCodes.has(errorCode)) throw new UnrecoverableError(errorCode);
        throw error;
      }
    });
  });
}
