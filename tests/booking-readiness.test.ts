import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: { collection: (name: string) => ({ where: () => name }) } }));
import { bookingReadiness } from "@/lib/partner/booking-readiness";

const property = { name: "Hotel", address: { city: "Jaipur", line1: "Main street" }, timezone: "Asia/Kolkata", checkInTime: "14:00", checkOutTime: "11:00", publicEmail: "guest@example.com", coverMediaId: "exterior" };
const records: Record<string, Record<string, unknown>[]> = {
  roomTypes: [{ id: "room1", name: "Room", status: "active", totalInventory: 2 }],
  ratePlans: [{ id: "rate", roomTypeId: "room1", status: "active", basePricePaise: 10000, cancellationPolicyId: "policy" }],
  cancellationPolicies: [{ id: "policy", status: "active" }],
  mediaAssets: ["exterior", "room", "bathroom", "reception", "facilities", "additional"].map(category => ({ id: category, kind: "property_image", category, moderationStatus: "approved", ...(["room", "bathroom"].includes(category) ? { roomTypeId: "room1" } : {}) })),
};
function transaction(data: typeof records) {
  return { get: async (collection: string) => ({ docs: (data[collection] ?? []).map(({ id, ...record }) => ({ id, data: () => record })) }) } as unknown as FirebaseFirestore.Transaction;
}
describe("booking readiness", () => {
  it("returns stable destinations and distinguishes pending photo review", async () => {
    const pending = { ...records, mediaAssets: records.mediaAssets.map(photo => photo.id === "room" ? { ...photo, moderationStatus: "pending" } : photo) };
    const result = await bookingReadiness("hotel", property, transaction(pending));
    expect(result.ready).toBe(false);
    expect(result.checks.find(check => check.id === "photo:room1_room")).toMatchObject({ complete: false, reviewStatus: "pending", href: "/partner/listing", permission: "listing.manage" });
    expect(result.checks.find(check => check.id === "capacity")).toMatchObject({ complete: true, href: "/partner/rooms", permission: "rooms.manage" });
  });
  it("requires capacity, an active policy and rate, approved assigned room photos and guest contact", async () => {
    expect((await bookingReadiness("hotel", property, transaction(records))).ready).toBe(true);
    for (const data of [
      { ...records, roomTypes: [] },
      { ...records, cancellationPolicies: [] },
      { ...records, mediaAssets: records.mediaAssets.map(photo => photo.id === "room" ? { ...photo, roomTypeId: null } : photo) },
      { ...records, ratePlans: [] },
    ]) expect((await bookingReadiness("hotel", property, transaction(data))).ready).toBe(false);
    expect((await bookingReadiness("hotel", { ...property, publicEmail: null }, transaction(records))).ready).toBe(false);
  });
});
