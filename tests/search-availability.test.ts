import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
vi.mock("@/lib/firebase/admin", () => ({ adminDb: {} }));
import { minimumAvailablePrice, minimumAvailableOffer } from "@/lib/booking/search-availability";
import { allocateIntervals, evaluateStay } from "@/lib/booking/domain";

const input = { checkIn: "2026-02-01", checkOut: "2026-02-02", adults: 2, children: 0, infants: 0 };
const snapshot = (path: string, data?: Record<string, unknown>) => ({ id: path.split("/").at(-1), ref: { path }, exists: !!data, data: () => data, get: (key: string) => data?.[key] });
function fixture(interval = false) {
  const settings = { status: "active", approvalStatus: "approved", isBookable: true, timezone: "Asia/Kolkata", bookingModes: ["overnight", "hourly"], ...(interval ? { inventoryEngine: "interval_v1" } : {}) };
  const room = { propertyId: "hotel", status: "active", maxAdults: 2, totalInventory: 1 };
  const rates = [
    { propertyId: "hotel", status: "active", roomTypeId: "room", basePricePaise: 10000, taxBasisPoints: 1000, customerFeePaise: 500 },
    { propertyId: "hotel", status: "active", roomTypeId: "room", basePricePaise: 20000 },
  ];
  const records = new Map<string, Record<string, unknown>>([["roomTypes/room", room]]);
  const get = vi.fn(async () => ({ docs: rates.map((rate, i) => snapshot(`ratePlans/${i}`, rate)) }));
  const getAll = vi.fn(async (...refs: { path: string }[]) => refs.map(ref => snapshot(ref.path, records.get(ref.path))));
  const query = { where: () => query, limit: () => query, get };
  const collection = vi.fn((name: string) => {
    if (!["ratePlans", "roomTypes", "inventoryCalendars", "roomNightInventory", "cancellationPolicies", "hotelFinanceSettingsV1", "hotelDuesEnforcementV1"].includes(name)) throw new Error(`UNEXPECTED_READ:${name}`);
    return { ...query, doc: (id: string) => ({ path: `${name}/${id}`, get: async () => snapshot(`${name}/${id}`, records.get(`${name}/${id}`)) }) };
  });
  return { db: { collection, getAll } as unknown as Firestore, property: snapshot("properties/hotel", settings) as unknown as QueryDocumentSnapshot, records, room, rates, settings, get, getAll };
}

describe("live search availability", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-01T00:00Z")); });
  afterEach(() => vi.useRealTimers());
  it("keeps quoting with existing prices without a matching global GST rule, then applies a verified match", async () => {
    const f = fixture();
    Reflect.set(f.settings, "ownerId", "partner");
    f.records.set("hotelFinanceSettingsV1/global", { settings: {
      globalGstEnabled: true,
      globalGstRules: { registered: {
        version: "gst-search", approvalReference: "Approved fixture", registrationTreatment: "registered",
        effectiveFrom: "2025-01-01T00:00:00.000Z", effectiveUntil: null,
        supplyDetails: "Room GST", amendmentDateBasis: "original_supply",
        categories: [{ id: "rooms", kind: "room", stayModes: ["overnight"], pricingBasis: "unit",
          bandPriceBasis: "configured_price", bands: [{ fromPaise: 0, toPaiseExclusive: null,
            basisPoints: 500, components: [{ name: "GST", basisPoints: 500 }] }] }],
      } },
    } });
    f.records.set("hotelFinanceSettingsV1/hotel_hotel", { settings: {
      sellerTaxIdentity: { legalName: "Example Hotel", registration: "unregistered", gstin: "" },
    } });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toMatchObject({ taxPaise: 0, totalPaise: 10500 });
    f.records.set("hotelFinanceSettingsV1/hotel_hotel", { settings: {
      sellerTaxIdentity: { legalName: "Example Hotel", registration: "registered", gstin: "27ABCDE1234F1Z5" },
    } });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toMatchObject({ taxPaise: 500, totalPaise: 11000 });
  });
  it("ignores legacy room tax, includes the booking fee and reads shared room/inventory once per request", async () => {
    const f = fixture();
    expect(await minimumAvailableOffer(f.db, f.property, input)).toMatchObject({ taxPaise: 0, customerFeePaise: 500, totalPaise: 10500 });
    expect(f.getAll.mock.calls.map(args => args.map(ref => ref.path))).toEqual([["roomTypes/room"], ["hotelFinanceSettingsV1/global", "hotelFinanceSettingsV1/hotel_hotel", "hotelDuesEnforcementV1/hotel"], ["roomNightInventory/hotel_room_2026-02-01"]]);
    f.records.set("roomNightInventory/hotel_room_2026-02-01", { reserved: 1 });
    expect(await minimumAvailablePrice(f.db, f.property, input)).toBeNull();
  });
  it("uses hotel advances in search and omits forbidden payment modes", async () => {
    const f = fixture();
    Object.assign(f.rates[0], { paymentMode: "deposit", depositBasisPoints: 2500 });
    f.records.set("hotelFinanceSettingsV1/hotel_hotel", { settings: { paymentPolicyEnabled: true, guestPaymentOptions: ["partial_advance"], advance: { type: "fixed", amountPaise: 10000 } } });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toMatchObject({ ratePlanId: "0", payableNowPaise: 10000, balanceDuePaise: 500 });
    f.records.set("hotelFinanceSettingsV1/hotel_hotel", { settings: { paymentPolicyEnabled: true, guestPaymentOptions: ["at_hotel"] } });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toBeNull();
  });
  it("omits deferred marketplace offers at the dues limit and prepaid offers after grace", async () => {
    const f = fixture();
    Object.assign(f.rates[0], { paymentMode: "pay_at_property" });
    f.records.set("hotelFinanceSettingsV1/hotel_hotel", { settings: { duesEnforcementEnabled: true, duesLimit: { type: "limited", amountPaise: 10000 }, duesGraceDays: 2 } });
    f.records.set("hotelDuesEnforcementV1/hotel", { activatedAt: "2025-01-01T00:00:00Z", countedPaise: 10000, limitReachedAt: "2025-12-31T00:00:00Z" });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toMatchObject({ ratePlanId: "1" });
    vi.setSystemTime(new Date("2026-01-02T00:00:00Z"));
    expect(await minimumAvailableOffer(f.db, f.property, input)).toBeNull();
  });
  it("keeps a capped full advance available as prepaid during dues grace", async () => {
    const f = fixture();
    Object.assign(f.rates[0], { paymentMode: "deposit" });
    f.records.set("hotelFinanceSettingsV1/hotel_hotel", { settings: { paymentPolicyEnabled: true, guestPaymentOptions: ["partial_advance"], advance: { type: "fixed", amountPaise: 50000 }, duesEnforcementEnabled: true, duesLimit: { type: "limited", amountPaise: 10000 }, duesGraceDays: 2 } });
    f.records.set("hotelDuesEnforcementV1/hotel", { activatedAt: "2025-01-01T00:00:00Z", countedPaise: 10000, limitReachedAt: "2025-12-31T00:00:00Z" });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toMatchObject({ ratePlanId: "0", payableNowPaise: 10500, balanceDuePaise: 0 });
  });
  it("checks every night and excludes inactive, foreign and over-capacity rooms", async () => {
    const f = fixture();
    f.records.set("roomNightInventory/hotel_room_2026-02-02", { reserved: 1 });
    expect(await minimumAvailablePrice(f.db, f.property, { ...input, checkOut: "2026-02-03" })).toBeNull();
    expect(await minimumAvailablePrice(f.db, f.property, { ...input, adults: 3 })).toBeNull();
    f.room.propertyId = "other";
    expect(await minimumAvailablePrice(f.db, f.property, input)).toBeNull();
    f.room.propertyId = "hotel"; f.room.status = "inactive";
    expect(await minimumAvailablePrice(f.db, f.property, input)).toBeNull();
  });
  it("honors interval reservations, blocks, stop-sell and cleaning buffers", async () => {
    const f = fixture(true);
    expect(await minimumAvailablePrice(f.db, f.property, input)).toBe(10500);
    const stay = evaluateStay(input, f.settings, f.room, f.rates[0]);
    const last = allocateIntervals(stay.startAt, stay.inventoryEndAt, stay.timezone).at(-1)!;
    const path = `inventoryCalendars/hotel_room_${last.date}`;
    for (const data of [{ reserved: { [last.intervals.at(-1)!]: 1 } }, { blocked: { [last.intervals.at(-1)!]: 1 } }, { stopSell: true }]) {
      f.records.set(path, data);
      expect(await minimumAvailablePrice(f.db, f.property, input)).toBeNull();
    }
  });
  it("evaluates exact hourly durations and requires the interval engine", async () => {
    const f = fixture(true);
    const hourly = { ...input, bookingMode: "hourly" as const, arrivalTime: "10:00", durationMinutes: 120 };
    Object.assign(f.rates[0], { bookingMode: "hourly", pricingModel: "duration", durationPrices: [{ hours: 2, pricePaise: 30000 }] });
    expect(await minimumAvailablePrice(f.db, f.property, hourly)).toBe(30500);
    expect(await minimumAvailablePrice(f.db, f.property, { ...hourly, durationMinutes: 180 })).toBeNull();
    f.settings.inventoryEngine = undefined;
    expect(await minimumAvailablePrice(f.db, f.property, hourly)).toBeNull();
  });
  it("returns the selected room and its own policy, breakfast, beds, amenities and total", async () => {
    const f = fixture();
    Object.assign(f.room, { name: "Twin room", bedConfigurations: [{ bedType: "single", count: 2 }], amenityIds: ["wifi"] });
    Object.assign(f.rates[0], { cancellationPolicyId: "paid", breakfastIncluded: false });
    Object.assign(f.rates[1], { cancellationPolicyId: "free", breakfastIncluded: true });
    f.records.set("cancellationPolicies/paid", { propertyId: "hotel", status: "active", refundableUntilHours: 24, cancellationFeePercent: 50 });
    f.records.set("cancellationPolicies/free", { propertyId: "hotel", status: "active", refundableUntilHours: 24, cancellationFeePercent: 0 });
    const standard = await minimumAvailableOffer(f.db, f.property, input);
    expect(standard).toMatchObject({ ratePlanId: "0", roomName: "Twin room", beds: [{ bedType: "single", count: 2 }], totalPaise: 10500, breakfastIncluded: false, cancellation: { freeCancellation: false } });
    const flexible = await minimumAvailableOffer(f.db, f.property, input, { freeCancellation: true, amenities: ["wifi"], codesById: new Map() });
    expect(flexible).toMatchObject({ ratePlanId: "1", totalPaise: 20000, breakfastIncluded: true, amenityCodes: ["wifi"], cancellation: { freeCancellation: true } });
    expect(await minimumAvailableOffer(f.db, f.property, input, { amenities: ["swimming_pool"] })).toBeNull();
  });
  it("does not sell a rate with a missing or foreign referenced cancellation policy", async () => {
    const f = fixture();
    f.rates.splice(1);
    Object.assign(f.rates[0], { cancellationPolicyId: "policy" });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toBeNull();
    f.records.set("cancellationPolicies/policy", { propertyId: "other", status: "active", refundableUntilHours: 0, cancellationFeePercent: 0 });
    expect(await minimumAvailableOffer(f.db, f.property, input)).toBeNull();
  });
  it("omits malformed rates while keeping usable alternatives", async () => {
    const f = fixture();
    Object.assign(f.rates[0], { basePricePaise: -100 });
    expect((await minimumAvailableOffer(f.db, f.property, input))?.totalPaise).toBe(20000);
  });
  it("propagates infrastructure errors instead of reporting sold out", async () => {
    const f = fixture();
    f.getAll.mockRejectedValueOnce(new Error("UNAVAILABLE"));
    await expect(minimumAvailablePrice(f.db, f.property, input)).rejects.toThrow("UNAVAILABLE");
  });

it("does not combine amenities from different room types to qualify an offer", async () => {
  const f = fixture();
  Object.assign(f.room, { amenityIds: ["wifi"] });
  f.rates[1].roomTypeId = "deluxe";
  f.records.set("roomTypes/deluxe", { ...f.room, amenityIds: ["bathtub"] });
  const bathtub = await minimumAvailableOffer(f.db, f.property, input, { amenities: ["bathtub"] });
  expect(bathtub?.roomTypeId).toBe("deluxe");
  expect(await minimumAvailableOffer(f.db, f.property, input, { amenities: ["wifi", "bathtub"] })).toBeNull();
});

});
