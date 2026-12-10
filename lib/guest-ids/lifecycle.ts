export const guestIdCollection = "guestIdentityPairs";
export const guestIdSweepInterval = 60 * 60 * 1000;

export function guestIdObject(pairId: string, side: "front" | "back") {
  return `guest-identity/${pairId}/${side}.webp`;
}

export function guestIdShareRef(db: FirebaseFirestore.Firestore, bookingId: string) {
  return db.collection("bookingGuestIdentity").doc(bookingId);
}

export function guestNameKey(name: string) {
  return name.trim().replace(/\s+/g, " ").normalize("NFC").toLowerCase();
}

export function shareMayRemain(
  booking: FirebaseFirestore.DocumentData | undefined,
  index: number,
  name: string,
) {
  if (!booking || booking.actualCheckOutAt ||
    !["pending_payment", "confirmed", "checked_in"].includes(booking.bookingStatus)) return false;
  const adult = booking.leadGuest?.adultGuestNames?.[index];
  return typeof adult === "string" && guestNameKey(adult) === guestNameKey(name)
    && index < booking.adults;
}

export function shareMayBeViewed(booking: FirebaseFirestore.DocumentData, index: number, name: string) {
  return booking.bookingStatus !== "pending_payment" && shareMayRemain(booking, index, name);
}

export async function prepareEditedGuestShareRevocation(
  db: FirebaseFirestore.Firestore, tx: FirebaseFirestore.Transaction, bookingId: string,
  previous: string[], next: string[],
) {
  const changes = previous.map((name, index) => guestNameKey(name) !== guestNameKey(next[index] ?? ""));
  if (!changes.some(Boolean)) return;
  const snapshot = await tx.get(guestIdShareRef(db, bookingId));
  const shares: (string | null)[] | undefined = snapshot.get("adultPairs");
  if (shares?.some((id, index) => id && changes[index])) {
    return () => tx.update(snapshot.ref, { adultPairs: shares.map((id, index) => changes[index] ? null : id) });
  }
}
