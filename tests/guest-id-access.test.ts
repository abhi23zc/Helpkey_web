import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const values = new Map<string, Record<string, unknown>>();
  const read = vi.fn(async (path: string) => {
    const data = values.get(path);
    return { data: () => data, get: (field: string) => data?.[field] };
  });
  const admin = vi.fn(async (uid: string) => { if (uid !== "admin") throw Error("FORBIDDEN"); });
  const partner = vi.fn(async (uid: string, property: string) => {
    if (uid !== "reception" || property !== "hotel") throw Error("FORBIDDEN");
  });
  const privateRead = vi.fn(async () => Uint8Array.from([1, 2, 3]));
  const audit = vi.fn();
  return { values, read, admin, partner, privateRead, audit };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: { collection: (name: string) => ({
    doc: (id: string) => ({ get: () => mocks.read(`${name}/${id}`) }),
    add: mocks.audit,
  }) },
}));
vi.mock("@/lib/admin/data", () => ({ requireAdmin: mocks.admin }));
vi.mock("@/lib/partner/pms/access", () => ({ operationalAccess: mocks.partner }));
vi.mock("@/lib/r2", () => ({ getPrivateObject: mocks.privateRead }));

import { reservationGuestIds } from "@/lib/guest-ids/service";

const pairId = "be235625-8b4a-4f91-b20f-3506a905aa80";
const booking = { bookingStatus: "confirmed", propertyId: "hotel", adults: 1, leadGuest: { adultGuestNames: ["Test Adult"] } };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.values.clear();
  mocks.values.set("bookings/reservation", booking);
  mocks.values.set("bookingGuestIdentity/reservation", { adultPairs: [pairId] });
  mocks.values.set(`guestIdentityPairs/${pairId}`, { name: "Test Adult", status: "ready", shares: { reservation: 0 } });
});

describe("reservation guest ID images", () => {
  it("uses property reservation permission and audits the private image read", async () => {
    const result = await reservationGuestIds("reception", "reservation", "partner", "back", 0);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.partner).toHaveBeenCalledWith("reception", "hotel", "reservation.read");
    expect(mocks.privateRead).toHaveBeenCalledWith(`guest-identity/${pairId}/back.webp`);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ uid: "reception", bookingId: "reservation", index: 0, side: "back" }));
  });

  it("denies another property's staff and callers selecting the admin audience", async () => {
    await expect(reservationGuestIds("other-hotel", "reservation", "partner", "front", 0)).rejects.toThrow("FORBIDDEN");
    await expect(reservationGuestIds("reception", "reservation", "admin", "front", 0)).rejects.toThrow("FORBIDDEN");
    expect(mocks.privateRead).not.toHaveBeenCalled();
  });

  it("denies admins after checkout or verified revocation", async () => {
    mocks.values.set("bookings/reservation", { ...booking, bookingStatus: "checked_out" });
    await expect(reservationGuestIds("admin", "reservation", "admin", "front", 0)).rejects.toMatchObject({ status: 404 });
    mocks.values.set("bookings/reservation", booking);
    mocks.values.set(`guestIdentityPairs/${pairId}`, { name: "Test Adult", status: "deleting", shares: {} });
    await expect(reservationGuestIds("admin", "reservation", "admin", "front", 0)).rejects.toMatchObject({ status: 404 });
    expect(mocks.privateRead).not.toHaveBeenCalled();
  });
});
