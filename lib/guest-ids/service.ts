import "server-only";

import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import sharp from "sharp";
import { ApiException } from "@/lib/api/errors";
import { adminDb } from "@/lib/firebase/admin";
import { guestIdName, guestIdReference, guestIdSideLimit, type GuestIdSelection } from "./contracts";
import { guestIdCollection, guestIdObject, guestIdSweepInterval, guestNameKey, guestIdShareRef, shareMayBeViewed } from "./lifecycle";

const pairs = () => adminDb.collection(guestIdCollection);
const unavailable = () => new ApiException("GUEST_ID_UNAVAILABLE", 422, "That guest ID is unavailable. Select it again, upload both images, or show ID at check-in.");

async function imageBytes(file: FormDataEntryValue | null, side: string) {
  if (!(file instanceof File) || file.size === 0 || file.size > guestIdSideLimit)
    throw new ApiException("INVALID_GUEST_ID_IMAGE", 422, `Upload a JPEG or PNG up to 5 MB for the ${side}.`);
  try {
    const source = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 24_000_000 });
    const metadata = await source.metadata();
    if (!["jpeg", "png"].includes(metadata.format ?? "") || (metadata.pages ?? 1) !== 1 ||
      (metadata.width ?? 0) < 100 || (metadata.height ?? 0) < 100) throw new Error("Invalid image");
    return await source.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 92 }).toBuffer();
  } catch {
    throw new ApiException("INVALID_GUEST_ID_IMAGE", 422, `The ${side} image could not be read. Choose a clear JPEG or PNG.`);
  }
}

export async function uploadGuestId(uid: string, form: FormData) {
  const name = guestIdName.parse(form.get("name"));
  const save = form.get("save") === "true";
  const replacement = form.get("replaceId");
  const replacementId = replacement === null ? null : guestIdReference.parse(replacement);
  if (form.get("authorized") !== "true" || (replacementId && !save))
    throw new ApiException("GUEST_ID_PERMISSION_REQUIRED", 422, "Confirm the adult gave permission to upload these images.");

  const [front, back] = await Promise.all([imageBytes(form.get("front"), "front"), imageBytes(form.get("back"), "back")]);
  const id = randomUUID();
  const ref = pairs().doc(id);
  const now = Date.now();
  await ref.create({ uid, name, saved: false, status: "uploading", nextSweepAt: now + guestIdSweepInterval, shares: {}, createdAt: FieldValue.serverTimestamp() });
  const { putPrivateObject } = await import("@/lib/r2");
  const uploads = await Promise.allSettled([
    putPrivateObject(guestIdObject(id, "front"), front, "image/webp"),
    putPrivateObject(guestIdObject(id, "back"), back, "image/webp"),
  ]);
  if (uploads.some(result => result.status === "rejected"))
    throw new ApiException("GUEST_ID_UPLOAD_FAILED", 503, "The images could not be saved. Try again or show ID at check-in.");

  await adminDb.runTransaction(async tx => {
    if ((await tx.get(ref)).get("status") !== "uploading") throw unavailable();
    if (replacementId) {
      const old = await tx.get(pairs().doc(replacementId));
      if (old.get("uid") !== uid || old.get("saved") !== true || old.get("status") !== "ready") throw unavailable();
      if (guestNameKey(old.get("name")) !== guestNameKey(name)) throw unavailable();
      tx.update(old.ref, { saved: false, nextSweepAt: now });
    }
    tx.update(ref, { status: "ready", saved: save, permissionAt: FieldValue.serverTimestamp(), nextSweepAt: save ? null : now + guestIdSweepInterval });
  });
  return { id, name };
}

export async function listSavedGuestIds(uid: string) {
  const docs = await pairs().where("uid", "==", uid).where("saved", "==", true).get();
  return docs.docs.map(doc => ({ id: doc.id, name: doc.get("name") as string })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function removeSavedGuestId(uid: string, id: string) {
  await adminDb.runTransaction(async tx => {
    const doc = await tx.get(pairs().doc(id));
    if (doc.get("uid") !== uid || doc.get("saved") !== true) throw unavailable();
    tx.update(doc.ref, { saved: false, nextSweepAt: Date.now() });
  });
}

export async function prepareGuestIdShares(tx: FirebaseFirestore.Transaction, uid: string, bookingId: string, names: string[], selections: GuestIdSelection[]) {
  const selected = selections.flatMap((selection, index) => selection ? [{ ...selection, index }] : []);
  if (selections.length !== names.length || new Set(selected.map(item => item.pairId)).size !== selected.length) throw unavailable();
  const docs = await Promise.all(selected.map(item => tx.get(pairs().doc(item.pairId))));
  const now = Date.now();
  for (const [position, item] of selected.entries()) {
    const data = docs[position].data();
    if (!data || data.uid !== uid || data.status !== "ready" || guestNameKey(data.name) !== guestNameKey(names[item.index])) throw unavailable();
    if (item.source === "saved" ? data.saved !== true :
      data.saved || data.consumed || !Number.isFinite(data.nextSweepAt) || data.nextSweepAt <= now) throw unavailable();
  }
  return () => {
    for (const [position, item] of selected.entries()) {
      const doc = docs[position];
      tx.update(doc.ref, {
        [`shares.${bookingId}`]: item.index,
        nextSweepAt: now + guestIdSweepInterval,
        ...(item.source === "upload" ? { consumed: true, saved: item.save === true } : {}),
      });
    }
    tx.create(guestIdShareRef(adminDb, bookingId), { adultPairs: selections.map(item => item?.pairId ?? null), authorizedAt: FieldValue.serverTimestamp() });
  };
}

export async function reservationGuestIds(uid: string, bookingId: string, audience: "partner" | "admin", side?: "front" | "back", index?: number) {
  const booking = (await adminDb.collection("bookings").doc(bookingId).get()).data();
  const missing = () => new ApiException("NOT_FOUND", 404, "The guest ID is unavailable.");
  if (!booking) throw missing();
  if (audience === "admin") {
    const { requireAdmin } = await import("@/lib/admin/data");
    await requireAdmin(uid);
  } else {
    const { operationalAccess } = await import("@/lib/partner/pms/access");
    await operationalAccess(uid, booking.propertyId, "reservation.read");
  }
  const shares = (await guestIdShareRef(adminDb, bookingId).get()).get("adultPairs") as (string | null)[] | undefined;
  if (!side) {
    const adults = await Promise.all((shares ?? []).map(async (id, slot) => {
      if (typeof id !== "string" || !guestIdReference.safeParse(id).success) return null;
      const pair = (await pairs().doc(id).get()).data();
      return pair?.status === "ready" && pair.shares?.[bookingId] === slot && shareMayBeViewed(booking, slot, pair.name)
        ? { index: slot, name: pair.name as string } : null;
    }));
    return Response.json({ adults: adults.filter(Boolean) });
  }
  if (index === undefined || !Number.isInteger(index) || index < 0 || index >= 12) throw missing();
  const id = shares?.[index];
  if (typeof id !== "string" || !guestIdReference.safeParse(id).success) throw missing();
  const pair = (await pairs().doc(id).get()).data();
  if (pair?.status !== "ready" || pair.shares?.[bookingId] !== index || !shareMayBeViewed(booking, index, pair.name)) throw missing();
  const { getPrivateObject } = await import("@/lib/r2");
  const bytes = await getPrivateObject(guestIdObject(id, side));
  await adminDb.collection("guestIdentityAccessEvents").add({ uid, bookingId, propertyId: booking.propertyId, index, audience, side, viewedAt: FieldValue.serverTimestamp() });
  return new Response(Buffer.from(bytes), { headers: {
    "Content-Type": "image/webp", "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin",
  } });
}
