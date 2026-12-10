import { cleanupGuestIds } from "./guest-id-cleanup";
import { safeJobId } from "../../lib/background/jobs";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "./firebase";
import { deletePrivateObject, deletePrivatePrefix, deletePublicObject, purgePublicUrls } from "./r2";

async function cleanup() {
  const expired = await db.collection("pendingUploads").where("expiresAt", "<=", Date.now()).limit(100).get();
  let objectsDeleted = 0, failures = 0;
  for (const upload of expired.docs) try { const key = upload.data().objectKey; if (typeof key === "string") { await deletePrivateObject(key); objectsDeleted++; } await upload.ref.delete(); } catch { failures++; }
  // Discarded drafts remain inaccessible while this durable job retries failures.
  // A final sweep after signed upload URLs expire removes late uploads and copies.
  const discarded = await db.collection("draftFileCleanupJobs").where("nextAttemptAt", "<=", Date.now()).limit(50).get();
  let discardedCleaned = 0, discardedFailures = 0;
  for (const job of discarded.docs) {
    try {
      const propertyId = job.id;
      if (!/^[A-Za-z0-9_-]+$/.test(propertyId)) throw new Error("INVALID_PROPERTY_ID");
      const property = await db.collection("properties").doc(propertyId).get();
      if (!property.exists || !property.get("deletedAt") || property.get("status") !== "archived") throw new Error("DRAFT_NOT_DISCARDED");
      for (const prefix of [`uploads/properties/${propertyId}/`, `uploads/kyc/${propertyId}/`, `originals/properties/${propertyId}/`, `documents/kyc/${propertyId}/`]) await deletePrivatePrefix(prefix);
      const [assets, documents] = await Promise.all([
        db.collection("mediaAssets").where("propertyId", "==", propertyId).get(),
        db.collection("verificationDocuments").where("propertyId", "==", propertyId).get(),
      ]);
      const publicKeys: string[] = [];
      for (const asset of assets.docs) {
        const data = asset.data();
        if (typeof data.r2ObjectKey === "string") await deletePrivateObject(data.r2ObjectKey);
        for (const variant of Object.values(data.publication?.variants ?? {})) {
          const objectKey = (variant as { objectKey?: unknown })?.objectKey;
          if (typeof objectKey === "string") { await deletePublicObject(objectKey); publicKeys.push(objectKey); }
        }
      }
      for (const document of documents.docs) if (typeof document.get("r2ObjectKey") === "string") await deletePrivateObject(document.get("r2ObjectKey"));
      await purgePublicUrls(publicKeys);
      if (Date.now() < job.get("finalSweepAt")) {
        await job.ref.update({ nextAttemptAt: job.get("finalSweepAt"), updatedAt: FieldValue.serverTimestamp(), lastError: null });
      } else {
        // Delete metadata only after the last successful sweep; batches avoid Firestore's write limit.
        const pending = await db.collection("pendingUploads").where("propertyId", "==", propertyId).get();
        const refs = [...assets.docs, ...documents.docs, ...pending.docs].map(item => item.ref);
        for (let offset = 0; offset < refs.length; offset += 400) { const batch = db.batch(); refs.slice(offset, offset + 400).forEach(ref => batch.delete(ref)); await batch.commit(); }
        await job.ref.delete();
        discardedCleaned++;
      }
    } catch (error) {
      discardedFailures++;
      console.error("discarded draft file cleanup failed", job.id, error);
      await job.ref.update({ nextAttemptAt: Date.now() + 60 * 60_000, lastError: "CLEANUP_FAILED", updatedAt: FieldValue.serverTimestamp() }).catch(() => {});
    }
  }
  // Aadhaar lab payloads are encrypted but still sensitive. Delete the object
  // first; keeping Firestore metadata on a failed deletion makes this retry-safe.
  const expiredAadhaar = await db.collection("aadhaarVerificationLab").where("expiresAt", "<=", Timestamp.now()).limit(100).get();
  let aadhaarDeleted = 0, aadhaarFailures = 0;
  for (const record of expiredAadhaar.docs) try { const key = record.data().payloadObjectKey; if (typeof key === "string") await deletePrivateObject(key); await record.ref.delete(); aadhaarDeleted++; } catch { aadhaarFailures++; }
  // Only legacy Firestore leases have leaseExpiresAt. BullMQ owns live job recovery.
  let recoveredLeases = 0;
  try {
    const leases = await db.collection("mediaPublicationJobs").where("status", "==", "processing").where("leaseExpiresAt", "<=", Timestamp.now()).limit(100).get();
    for (const lease of leases.docs) await db.runTransaction(async (tx) => { const current = await tx.get(lease.ref), data = current.data(); if (!data) return; tx.update(lease.ref, { status: "queued", leaseOwner: null, leaseExpiresAt: null, lastErrorCode: null, updatedAt: FieldValue.serverTimestamp() }); tx.set(db.collection("mediaPublicationOutbox").doc(lease.id), { operation: data.operation, assetType: data.assetType, assetId: data.assetId, sourceCollection: data.sourceCollection, sourceObjectKey: data.sourceObjectKey, sourceChecksum: data.sourceChecksum, jobId: lease.id, bullJobId: safeJobId(data.operation, data.assetId, data.sourceChecksum), status: "pending", recoverable: true, nextRecoveryAt: Timestamp.now(), dispatchedAt: null, dispatchAttempts: 0, lastDispatchError: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true }); });
    recoveredLeases = leases.size;
  } catch (error) {
    // This is legacy recovery only; a missing index must not restart the entire
    // cleanup container or prevent expired private-upload cleanup.
    console.error("legacy media lease recovery skipped", error);
  }
  const guestIds = await cleanupGuestIds();
  console.log(JSON.stringify({ guestIds, pendingUploadsDeleted: expired.size - failures, objectsDeleted, cleanupFailures: failures, discardedDraftsCleaned: discardedCleaned, discardedDraftCleanupFailures: discardedFailures, aadhaarLabDeleted: aadhaarDeleted, aadhaarLabFailures: aadhaarFailures, expiredLegacyLeasesRecovered: recoveredLeases }));
}
void cleanup().catch((error) => { console.error(error); process.exitCode = 1; });
