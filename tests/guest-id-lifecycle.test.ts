import { describe, expect, it, vi } from "vitest";
import { prepareEditedGuestShareRevocation, shareMayBeViewed, shareMayRemain } from "@/lib/guest-ids/lifecycle";

const booking = {
  bookingStatus: "confirmed",
  adults: 2,
  endAt: "2020-01-01T00:00:00.000Z",
  leadGuest: { adultGuestNames: ["First Adult", "Second Adult"] },
};

describe("reservation guest ID lifecycle", () => {
  it("allows viewing after scheduled checkout and closes at actual checkout", () => {
    expect(shareMayBeViewed(booking, 0, "First Adult")).toBe(true);
    expect(shareMayBeViewed({ ...booking, bookingStatus: "checked_in", actualCheckOutAt: new Date() }, 0, "First Adult")).toBe(false);
    for (const bookingStatus of ["checked_out", "cancelled", "no_show", "expired", "payment_failed"]) {
      expect(shareMayRemain({ ...booking, bookingStatus }, 0, "First Adult")).toBe(false);
    }
  });

  it("keeps pending payment shares without exposing the images", () => {
    const pending = { ...booking, bookingStatus: "pending_payment" };
    expect(shareMayRemain(pending, 0, "First Adult")).toBe(true);
    expect(shareMayBeViewed(pending, 0, "First Adult")).toBe(false);
  });

  it("requires the guest at the shared slot and permanently clears edited slots", async () => {
    expect(shareMayBeViewed(booking, 1, "First Adult")).toBe(false);
    const reference = {};
    const tx = { get: vi.fn().mockResolvedValue({ ref: reference, get: () => ["first", "second"] }), update: vi.fn() };
    const db = { collection: () => ({ doc: () => reference }) };
    const revoke = await prepareEditedGuestShareRevocation(db as unknown as FirebaseFirestore.Firestore, tx as unknown as FirebaseFirestore.Transaction, "booking", ["First Adult", "Second Adult"], ["New Adult", "Second Adult"]);
    expect(tx.update).not.toHaveBeenCalled();
    revoke?.();
    expect(tx.update).toHaveBeenCalledWith(reference, { adultPairs: [null, "second"] });
  });
});
