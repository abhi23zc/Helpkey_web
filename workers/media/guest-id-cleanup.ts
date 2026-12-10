import { guestIdCollection, guestIdObject, guestIdShareRef, guestIdSweepInterval, shareMayRemain } from "../../lib/guest-ids/lifecycle";
import { db } from "./firebase";
import { deletePrivateObject } from "./r2";

export async function cleanupGuestIds() {
  const now = Date.now();
  const due = await db.collection(guestIdCollection).where("nextSweepAt", "<=", now).orderBy("nextSweepAt").limit(100).get();
  let deleted = 0;
  let failures = 0;
  for (const pair of due.docs) {
    try {
      const deletion = await db.runTransaction(async tx => {
        const current = (await tx.get(pair.ref)).data();
        if (!current || !Number.isFinite(current.nextSweepAt) || current.nextSweepAt > now) return null;
        if (current.status === "deleting") return current.privacyRequestId ?? true;
        const entries = Object.entries(current.shares ?? {}) as [string, number][];
        const active = await Promise.all(entries.map(async ([id, index]) => {
          const [booking, share] = await Promise.all([tx.get(db.collection("bookings").doc(id)), tx.get(guestIdShareRef(db, id))]);
          return share.get("adultPairs")?.[index] === pair.id && shareMayRemain(booking.data(), index, current.name)
            ? [id, index] as const : null;
        }));
        const shares = active.filter(entry => entry !== null);
        if (current.saved || shares.length) {
          tx.update(pair.ref, { shares: Object.fromEntries(shares), nextSweepAt: shares.length ? now + guestIdSweepInterval : null });
          return null;
        }
        tx.update(pair.ref, { status: "deleting", shares: {} });
        return true;
      });
      if (!deletion) continue;
      await Promise.all((["front", "back"] as const).map(side => deletePrivateObject(guestIdObject(pair.id, side))));
      if (typeof deletion === "string") {
        const batch = db.batch();
        batch.delete(pair.ref);
        batch.set(db.collection("privacyRequests").doc(deletion).collection("guestIdDeletions").doc(pair.id), { deletedAt: new Date() }, { merge: true });
        await batch.commit();
      } else {
        await pair.ref.delete();
      }
      deleted++;
    } catch {
      failures++;
      await pair.ref.update({ nextSweepAt: now + guestIdSweepInterval }).catch(() => {});
    }
  }
  return { scanned: due.size, deleted, failures };
}
