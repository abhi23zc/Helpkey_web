import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FieldValue, Timestamp } from "firebase-admin/firestore";

const providerFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/providers/http", () => ({ providerFetch }));

// Never run these against a production database. The host must be explicitly supplied.
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)("booking transactions (Firestore emulator)", () => {
  let db: typeof import("@/lib/firebase/admin").adminDb;
  let bookings: typeof import("@/lib/bookings");
  const properties: string[] = [];
  beforeAll(async () => {
    process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-helpkey-bookings";
    process.env.RAZORPAY_KEY_ID = "test_key";
    process.env.RAZORPAY_KEY_SECRET = "test_secret";
    db = (await import("@/lib/firebase/admin")).adminDb;
    for (const actor of ["partner", "owner"]) await db.collection("users").doc(actor).set({ roles: ["partner"], accountStatus: "active", isActive: true });
    bookings = await import("@/lib/bookings");
  }, 30000);
  afterAll(async () => { await db?.terminate(); });
  afterEach(async () => {
    providerFetch.mockReset();
    for (const propertyId of properties.splice(0)) {
      const rows = await db.collection("bookings").where("propertyId", "==", propertyId).get();
      for (const row of rows.docs) {
        await db.recursiveDelete(db.collection("bookingFinanceAgreementsV1").doc(row.id));
        for (const collection of ["events"]) { const events = await row.ref.collection(collection).get(); for (const event of events.docs) await event.ref.delete(); }
        for (const collection of ["refunds", "paymentAttempts", "propertyPayments", "bookingPaymentOrdersV1"]) { const related = await db.collection(collection).where("bookingId", "==", row.id).get(); for (const doc of related.docs) await doc.ref.delete(); }
        await row.ref.delete();
      }
      for (const collection of ["roomTypes", "ratePlans", "cancellationPolicies", "inventoryCalendars", "inventoryHolds", "bookingNotificationOutbox", "roomNightInventory", "propertyMemberships", "inventoryBlocks"]) {
        const rows = await db.collection(collection).where("propertyId", "==", propertyId).get();
        for (const row of rows.docs) await row.ref.delete();
      }
      const projections = await db.collection("projectionOutbox").where("entityId", "==", propertyId).get();
      for (const doc of projections.docs) await doc.ref.delete();
      await db.recursiveDelete(db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`));
      await db.recursiveDelete(db.collection("hotelDuesEnforcementV1").doc(propertyId));
      await db.collection("properties").doc(propertyId).delete();
    }
  }, 30000);
  async function fixture(online = false) {
    const propertyId = `test_${crypto.randomUUID()}`;
    properties.push(propertyId);
    const roomTypeId = `${propertyId}_room`, ratePlanId = `${propertyId}_rate`;
    const checkIn = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    await db.collection("properties").doc(propertyId).set({ slug: propertyId, name: "Test", status: "active", approvalStatus: "approved", isBookable: true, currency: "INR", timezone: "Asia/Kolkata", bookingModes: ["overnight", "hourly"], inventoryEngine: "interval_v1" });
    await db.collection("roomTypes").doc(roomTypeId).set({ propertyId, status: "active", name: "Test room", totalInventory: 1, maxAdults: 2, maxChildren: 0 });
    await db.collection("ratePlans").doc(ratePlanId).set({ propertyId, roomTypeId, status: "active", bookingMode: "hourly", pricingModel: "duration", durationPrices: [{ hours: 2, pricePaise: 30000 }, { hours: 3, pricePaise: 120000 }], paymentMode: online ? "full" : "pay_at_property" });
    const input = { propertySlug: propertyId, roomTypeId, ratePlanId, checkIn, arrivalTime: "10:00", durationMinutes: 180, bookingMode: "hourly" as const, adults: 1, children: 0, infants: 0, paymentMethod: online ? "online" : "pay_at_property", leadEmail: "guest@example.com", leadPhone: "+919876543210", adultGuestNames: ["Test Guest"] };
    return { propertyId, input };
  }
  it("enforces hotel payment options on direct booking calls and refreshes changed advances", async () => {
    const { propertyId, input } = await fixture(true);
    const config = db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`);
    await db.collection("ratePlans").doc(input.ratePlanId).update({ paymentMode: "deposit", depositBasisPoints: 2500 });
    await config.set({ revision: 1, settings: { paymentPolicyEnabled: true, guestPaymentOptions: ["partial_advance"], advance: { type: "fixed", amountPaise: 10000 } } });
    const quote = await bookings.quote(input);
    expect(quote.payableNowPaise).toBe(10000);
    await config.update({ revision: 2, "settings.advance.amountPaise": 20000 });
    await expect(bookings.createBooking("guest", { ...input, quoteFingerprint: quote.fingerprint }, "changed-advance")).rejects.toThrow("QUOTE_CHANGED");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_hotel_advance" }));
    const created = await bookings.createBooking("guest", input, "hotel-advance");
    expect(created.razorpay?.amount).toBe(20000);
    await config.update({ revision: 3, "settings.guestPaymentOptions": ["full_online"] });
    await expect(bookings.createBooking("guest", { ...input, arrivalTime: "15:00" }, "forbidden-deposit")).rejects.toThrow("HOTEL_PAYMENT_OPTION_NOT_AVAILABLE");
    // Existing payment recovery retains the saved amount even after policy changes.
    expect((await db.collection("bookings").doc(created.bookingId).get()).get("payableNowPaise")).toBe(20000);
  });
  it("uses the configured hotel advance for new bookings while payment restrictions are inactive", async () => {
    const { propertyId, input } = await fixture(true);
    await db.collection("ratePlans").doc(input.ratePlanId).update({ paymentMode: "deposit", depositBasisPoints: 3000 });
    await db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).set({ revision: 1, settings: { paymentPolicyEnabled: false, guestPaymentOptions: ["partial_advance"], advance: { type: "percentage", basisPoints: 2500 } } });
    const quote = await bookings.quote(input);
    expect(quote.payableNowPaise).toBe(30000);
    expect(quote.paymentPolicySnapshot?.advance).toEqual({ type: "percentage", basisPoints: 2500 });
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_inactive_hotel_advance" }));
    const created = await bookings.createBooking("guest", input, "inactive-hotel-advance");
    expect(created.razorpay?.amount).toBe(30000);
    const saved = (await db.collection("bookings").doc(created.bookingId).get()).data();
    expect(saved?.payableNowPaise).toBe(30000);
    expect(saved?.paymentPolicySnapshot?.advance).toEqual({ type: "percentage", basisPoints: 2500 });
  });
  it("cannot bypass authoritative dues limits by creating a deferred booking directly", async () => {
    const { propertyId, input } = await fixture();
    await db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).set({ revision: 1, settings: { duesEnforcementEnabled: true, duesLimit: { type: "limited", amountPaise: 10000 }, duesGraceDays: 7 } });
    const balance = db.collection("hotelDuesEnforcementV1").doc(propertyId);
    await balance.set({ activatedAt: "2026-01-01T00:00:00Z", countedPaise: 10000, limitReachedAt: new Date().toISOString() });
    await expect(bookings.createBooking("guest", input, "dues-blocked")).rejects.toThrow("HOTEL_DUES_PAYMENT_RESTRICTED");
    await balance.update({ countedPaise: 9999, limitReachedAt: null });
    const created = await bookings.createBooking("guest", input, "dues-restored");
    expect(created.requiresPayment).toBe(false);
    expect((await db.collection("bookings").doc(created.bookingId).get()).get("financeConfirmedAt")).toBeTruthy();
  });
  it("allows an advance capped at the full amount as fully prepaid during dues grace", async () => {
    const { propertyId, input } = await fixture(true);
    await db.collection("ratePlans").doc(input.ratePlanId).update({ paymentMode: "deposit" });
    await db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).set({ revision: 1, settings: {
      paymentPolicyEnabled: true, guestPaymentOptions: ["partial_advance"], advance: { type: "fixed", amountPaise: 500000 },
      duesEnforcementEnabled: true, duesLimit: { type: "limited", amountPaise: 10000 }, duesGraceDays: 7,
    } });
    await db.collection("hotelDuesEnforcementV1").doc(propertyId).set({ activatedAt: "2026-01-01T00:00:00Z", countedPaise: 10000, limitReachedAt: new Date().toISOString() });
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_capped_full" }));
    const created = await bookings.createBooking("guest", input, "capped-full-prepaid");
    expect(created.razorpay?.amount).toBe(120000);
  });
  it("allocates an advance smaller than booked add-ons without recording more than was collected", async () => {
    const { propertyId, input } = await fixture(true);
    const extra = db.collection("properties").doc(propertyId).collection("stayCustomizations").doc("extra");
    await extra.set({ propertyId, version: 1, name: "Stay add-on", description: "A paid add-on", kind: "service", travelerCategories: [], roomTypeIds: [], bookingModes: ["hourly"], unitPricePaise: 20000, maxQuantity: 1, advanceNoticeMinutes: 0, confirmation: "immediate", variants: [], status: "active" });
    try {
      await db.collection("ratePlans").doc(input.ratePlanId).update({ paymentMode: "deposit" });
      await db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).set({ revision: 1, settings: {
        paymentPolicyEnabled: true, guestPaymentOptions: ["partial_advance"], advance: { type: "fixed", amountPaise: 10000 },
      } });
      providerFetch.mockResolvedValueOnce(Response.json({ id: "order_small_advance" }));
      const result = await bookings.createBooking("guest", { ...input, customizationSelections: [{ offeringId: "extra", variantId: null, quantity: 1 }] }, "small-advance");
      expect(result.razorpay?.amount).toBe(10000);
      providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_small_advance", order_id: "order_small_advance", amount: 10000, currency: "INR", status: "captured", captured: true }));
      await bookings.confirmPaidBooking(result.bookingId, { actorId: "system", orderId: "order_small_advance", paymentId: "pay_small_advance", source: "reconciliation" });
      const receipts = await db.collection("paymentAttempts").where("bookingId", "==", result.bookingId).get();
      expect(receipts.docs.map(doc => doc.data())).toEqual([expect.objectContaining({ amountPaise: 10000, serviceAmountPaise: 10000 })]);
    } finally {
      await extra.delete();
    }
  });
  it("uses the approved GST version in an hourly booking and rejects an expired reviewed quote", async () => {
    const { propertyId, input } = await fixture();
    const rate = db.collection("ratePlans").doc(input.ratePlanId);
    await rate.update({ gstClassification: { categoryId: "old-category", priceTreatment: "included" }, taxBasisPoints: 2500 });
    await db.collection("propertyMemberships").doc(`${propertyId}_partner`).set({ propertyId, userId: "partner", role: "owner", status: "active" });
    const settings = db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`);
    await settings.set({ revision: 1, settings: { hotelGstEnabled: true, taxTemplate: {
      version: "approved-hourly", approvalReference: "Accountant sandbox approval", effectiveFrom: "2020-01-01T00:00:00Z", effectiveUntil: null,
      registrationTreatment: "registered", supplyDetails: "Hotel test supply", amendmentDateBasis: "original_supply",
      categories: [{ id: "hour", kind: "room", stayModes: ["hourly"], pricingBasis: "unit", bandPriceBasis: "configured_price", bands: [
        { fromPaise: 0, toPaiseExclusive: null, basisPoints: 2000, components: [{ name: "IGST", basisPoints: 2000 }] },
      ] }],
    } } });
    const quote = await bookings.quote(input);
    expect(quote).toMatchObject({ totalPaise: 120000, subtotalPaise: 100000, taxPaise: 20000, roomTaxSnapshot: { ruleVersion: "approved-hourly" } });
    const pms = await bookings.quoteManualReservation("partner", { ...input, propertyId, guestName: "Test Guest" });
    expect(pms).toMatchObject({ totalPaise: quote.totalPaise, taxPaise: quote.taxPaise });
    await expect(bookings.createBooking("guest", { ...input, quoteFingerprint: quote.fingerprint, quoteExpiresAt: "2020-01-01T00:00:00Z" }, "expired-gst-quote")).rejects.toThrow("QUOTE_CHANGED");
    const result = await bookings.createBooking("guest", { ...input, quoteFingerprint: quote.fingerprint, quoteExpiresAt: quote.expiresAt }, "gst-quote");
    const saved = await db.collection("bookings").doc(result.bookingId).get();
    expect(saved.get("roomTaxSnapshot.rule.version")).toBe("approved-hourly");
    expect(saved.get("totalPaise")).toBe(120000);
    expect(result.quote).toMatchObject({ roomTaxSnapshot: { ruleVersion: "approved-hourly" } });
    expect(result.quote).not.toHaveProperty("roomTaxSnapshot.rule");
  });
  it.each([
    { treatment: "extra", subtotalPaise: 110000, taxPaise: 11000, totalPaise: 121000 },
    { treatment: "included", subtotalPaise: 100000, taxPaise: 10000, totalPaise: 110000 },
  ])("reconciles overnight guest, PMS, and invoice amounts with tax $treatment", async ({ treatment, ...expected }) => {
    const { propertyId, input } = await fixture();
    const checkOut = new Date(Date.parse(input.checkIn) + 86400000).toISOString().slice(0, 10);
    const overnight = { ...input, bookingMode: "overnight" as const, checkOut, arrivalTime: undefined, durationMinutes: undefined };
    await db.collection("propertyMemberships").doc(`${propertyId}_partner`).set({ propertyId, userId: "partner", role: "owner", status: "active" });
    await db.collection("ratePlans").doc(input.ratePlanId).update({
      bookingMode: "overnight", pricingModel: "nightly", basePricePaise: 110000, gstPriceTreatment: treatment, taxBasisPoints: 2500,
    });
    await db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).set({ settings: { hotelGstEnabled: true, taxTemplate: {
      version: "approved-overnight", approvalReference: "Sandbox approval", effectiveFrom: "2020-01-01T00:00:00Z", effectiveUntil: null,
      registrationTreatment: "registered", supplyDetails: "Hotel test supply", amendmentDateBasis: "original_supply",
      categories: [{ id: "nights", kind: "room", stayModes: ["overnight"], pricingBasis: "unit", bandPriceBasis: "configured_price", bands: [
        { fromPaise: 0, toPaiseExclusive: null, basisPoints: 1000, components: [{ name: "IGST", basisPoints: 1000 }] },
      ] }],
    } } });
    expect(await bookings.quote(overnight)).toMatchObject(expected);
    expect(await bookings.quoteManualReservation("partner", { ...overnight, propertyId, guestName: "Test Guest" })).toMatchObject(expected);
    const created = await bookings.createBooking("guest", overnight, "overnight-gst");
    const saved = (await db.collection("bookings").doc(created.bookingId).get()).data()!;
    expect(saved).toMatchObject(expected);
    const { documentSources } = await import("@/lib/partner/invoices/domain");
    expect(documentSources(saved, [])).toMatchObject([{ amountPaise: expected.totalPaise, savedTax: { igstPaise: expected.taxPaise } }]);
  }, 30000);
  it.each(["full", "deposit", "pay_at_property"])("retains reviewed hourly amount, fingerprint and payment split for %s", async paymentMode => {
    const { input } = await fixture(paymentMode !== "pay_at_property");
    await db.collection("ratePlans").doc(input.ratePlanId).update({ paymentMode, depositBasisPoints: 2500, taxBasisPoints: 1200, customerFeePaise: 99 });
    const quoted = await bookings.quote(input);
    expect(quoted.nights).toBe(0);
    expect(quoted).toMatchObject({ taxPaise: 0, totalPaise: 120099 });
    const online = paymentMode !== "pay_at_property";
    const reviewed = { ...input, expectedTotalPaise: quoted.totalPaise, quoteFingerprint: quoted.fingerprint };
    if (online) providerFetch.mockResolvedValueOnce(Response.json({ id: `order_${paymentMode}` }));
    const created = await bookings.createBooking("guest", reviewed, `reviewed-${paymentMode}`);
    expect(created.requiresPayment).toBe(online);
    expect((await bookings.createBooking("guest", reviewed, `reviewed-${paymentMode}`)).bookingId).toBe(created.bookingId);
    if (online) {
      expect(created.razorpay?.amount).toBe(quoted.payableNowPaise);
      providerFetch.mockResolvedValueOnce(Response.json({ id: `pay_${paymentMode}`, order_id: `order_${paymentMode}`, amount: quoted.payableNowPaise, currency: "INR", status: "captured", captured: true }));
      await bookings.confirmPaidBooking(created.bookingId, { actorId: "system", orderId: `order_${paymentMode}`, paymentId: `pay_${paymentMode}`, source: "reconciliation" });
    }
    const saved = (await db.collection("bookings").doc(created.bookingId).get()).data()!;
    expect(saved.bookingMode).toBe("hourly"); expect(saved.durationMinutes).toBe(180); expect(saved.nights).toBe(0);
    expect(saved.totalPaise).toBe(quoted.totalPaise); expect(saved.paidPaise).toBe(online ? quoted.payableNowPaise : 0);
    expect(saved.startAt).toBe(quoted.startAt); expect(saved.endAt).toBe(quoted.endAt);
  }, 30000);
  it("requires a new review when hourly price or terms change and respects cleaning buffers", async () => {
    const { input } = await fixture();
    const quoted = await bookings.quote(input);
    await db.collection("ratePlans").doc(input.ratePlanId).update({ customerFeePaise: 1000 });
    await expect(bookings.createBooking("guest", { ...input, expectedTotalPaise: quoted.totalPaise, quoteFingerprint: quoted.fingerprint }, "stale-hourly")).rejects.toThrow("QUOTE_CHANGED");
    await bookings.createBooking("guest", input, "morning");
    await expect(bookings.createBooking("guest", { ...input, arrivalTime: "13:15" }, "cleaning-conflict")).rejects.toThrow("SOLD_OUT_FOR_DATES");
    await expect(bookings.createBooking("guest", { ...input, arrivalTime: "13:30" }, "after-cleaning")).resolves.toMatchObject({ requiresPayment: false });
  }, 30000);
  it("permits exactly one concurrent reservation of the final room", async () => {
    const { input, propertyId } = await fixture();
    const results = await Promise.allSettled([bookings.createBooking("guest", input, "one"), bookings.createBooking("guest", input, "two")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const calendars = await db.collection("inventoryCalendars").where("propertyId", "==", propertyId).get();
    expect(calendars.docs.every((doc) => Object.values(doc.data().reserved).every((value) => value === 1))).toBe(true);
  }, 30000);
  it("preserves a pending payment's agreed price after its old source rate is archived", async () => {
    const { input, propertyId } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_original" }));
    const created = await bookings.createBooking("guest", input, "original");
    // Emulate a hold made before rollout, with a fractional-hour legacy snapshot.
    await db.collection("bookings").doc(created.bookingId).update({ pricingModel: "per_hour", durationMinutes: 135 });
    await db.collection("ratePlans").doc(input.ratePlanId).update({ pricingModel: "per_hour", hourlyPricePaise: 99999 });
    const before = (await db.collection("bookings").doc(created.bookingId).get()).data()!;
    const command = (...args: string[]) => promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/archive-legacy-hourly-rates.ts", "--property", propertyId, ...args], { env: process.env, timeout: 20000 });
    expect(JSON.parse((await command()).stdout).affectedRates).toHaveLength(1);
    expect((await db.collection("ratePlans").doc(input.ratePlanId).get()).get("status")).toBe("active");
    await command("--apply");
    expect(JSON.parse((await command()).stdout).affectedRates).toEqual([]);
    await command("--apply");
    expect((await db.collection("bookings").doc(created.bookingId).get()).data()).toEqual(before);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_original", order_id: "order_original", amount: 120000, currency: "INR", status: "captured", captured: true }));
    await expect(bookings.confirmPaidBooking(created.bookingId, { actorId: "guest", orderId: "order_original", paymentId: "pay_original", source: "customer_verify" })).resolves.toBe(true);
    expect((await db.collection("bookings").doc(created.bookingId).get()).get("totalPaise")).toBe(120000);
    await expect(bookings.createBooking("guest", input, "new-after-archive")).rejects.toThrow("RATE_NOT_AVAILABLE");
  }, 60000);
  it("rejects legacy offers and unpriced durations without allocating inventory", async () => {
    const { input, propertyId } = await fixture();
    await expect(bookings.createBooking("guest", { ...input, durationMinutes: 240 }, "unpriced")).rejects.toThrow("DURATION_NOT_PRICED");
    await db.collection("ratePlans").doc(input.ratePlanId).update({ pricingModel: "package", durationMinutes: 180, basePricePaise: 50000 });
    await expect(bookings.createBooking("guest", input, "legacy")).rejects.toThrow("RATE_NOT_AVAILABLE");
    expect((await db.collection("inventoryHolds").where("propertyId", "==", propertyId).get()).empty).toBe(true);
  }, 30000);
  it("starts new properties with shared inventory and preserves an existing draft's engine", async () => {
    const uid = `test_partner_${crypto.randomUUID()}`;
    await db.collection("users").doc(uid).set({ roles: ["partner"], accountStatus: "active", isActive: true });
    try {
      const { startPropertyDraft, beginOnboarding } = await import("@/lib/partner/service");
      const draft = await startPropertyDraft(uid, "New hourly-ready hotel");
      properties.push(draft.propertyId);
      expect((await db.collection("properties").doc(draft.propertyId).get()).get("inventoryEngine")).toBe("interval_v1");
      await db.collection("properties").doc(draft.propertyId).update({ inventoryEngine: FieldValue.delete() });
      const address = { line1: "123 Test Road", city: "Test City", state: "Test State", postalCode: "123456", countryCode: "IN" };
      const input = { businessName: "Test Business", businessEmail: "test@example.com", businessPhone: "+919876543210", businessAddress: address, property: { name: "Legacy draft", propertyType: "hotel", roomCount: 1, address, latitude: 12, longitude: 77, googlePlaceId: "test_place", timezone: "Asia/Kolkata" } };
      await beginOnboarding(uid, input);
      expect((await db.collection("properties").doc(draft.propertyId).get()).get("inventoryEngine")).toBeUndefined();
      const fresh = await beginOnboarding(uid, { ...input, createNew: true });
      properties.push(fresh.propertyId);
      expect((await db.collection("properties").doc(fresh.propertyId).get()).get("inventoryEngine")).toBe("interval_v1");
    } finally {
      await db.collection("users").doc(uid).delete();
      await db.collection("partnerProfiles").doc(uid).delete();
    }
  }, 30000);
  it("replays the same identity, conflicts on changed input, and releases once", async () => {
    const { input, propertyId } = await fixture();
    const first = await bookings.createBooking("guest", input, "same");
    expect((await bookings.createBooking("guest", input, "same")).bookingId).toBe(first.bookingId);
    await expect(bookings.createBooking("guest", { ...input, durationMinutes: 120 }, "same")).rejects.toThrow("IDEMPOTENCY_CONFLICT");
    await Promise.all([bookings.cancelBookingForUser("guest", first.bookingId), bookings.cancelBookingForUser("guest", first.bookingId)]);
    const calendars = await db.collection("inventoryCalendars").where("propertyId", "==", propertyId).get();
    expect(calendars.docs.every((doc) => Object.values(doc.data().reserved).every((value) => value === 0))).toBe(true);
  }, 30000);
  it("snapshots tiers and requires reconfirmation when a payment changes the cancellation refund", async () => {
    const { input, propertyId } = await fixture(true);
    const policy = db.collection("cancellationPolicies").doc();
    await policy.set({ propertyId, status: "active", version: 2, name: "Test tiers", boundariesHours: [24], charges: [{ type: "fixed", value: 25000 }, { type: "percent", value: 100 }] });
    await db.collection("ratePlans").doc(input.ratePlanId).update({ cancellationPolicyId: policy.id });
    const quote = await bookings.quote(input);
    expect(quote.cancellationPolicy).toMatchObject({ version: 2, boundariesHours: [24] });
    await expect(bookings.createBooking("guest", { ...input, quoteFingerprint: quote.fingerprint }, "legacy-mobile", { legacyMobile: true }))
      .rejects.toMatchObject({ code: "TIERED_POLICY_WEB_REQUIRED" });
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_cancel_tiers" }));
    const booking = await bookings.createBooking("guest", { ...input, quoteFingerprint: quote.fingerprint }, "cancel-tiers");
    const old = await bookings.previewBookingCancellation("guest", booking.bookingId);
    expect(old).toMatchObject({ chargePaise: 25000, onlineRefundPaise: 0 });
    await expect(bookings.cancelBookingForUser("guest", booking.bookingId)).rejects.toThrow("CANCELLATION_PREVIEW_CHANGED");
    await policy.update({ charges: [{ type: "percent", value: 100 }, { type: "percent", value: 100 }] });
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_cancel_tiers", order_id: "order_cancel_tiers", amount: 120000, currency: "INR", status: "captured", captured: true }));
    await bookings.confirmPaidBooking(booking.bookingId, { actorId: "guest", orderId: "order_cancel_tiers", paymentId: "pay_cancel_tiers", source: "reconciliation" });
    await expect(bookings.cancelBookingForUser("guest", booking.bookingId, old.token, true))
      .rejects.toMatchObject({ message: "CANCELLATION_PREVIEW_CHANGED", preview: { chargePaise: 25000, onlineRefundPaise: 95000 } });
    const latest = await bookings.previewBookingCancellation("guest", booking.bookingId);
    await Promise.all([
      bookings.cancelBookingForUser("guest", booking.bookingId, latest.token, true),
      bookings.cancelBookingForUser("guest", booking.bookingId, latest.token, true),
    ]);
    const refunds = await db.collection("refunds").where("bookingId", "==", booking.bookingId).get();
    expect(refunds.docs.map(refund => refund.get("amountPaise"))).toEqual([95000]);
    expect((await db.collection("bookings").doc(booking.bookingId).get()).data())
      .toMatchObject({ bookingStatus: "cancelled", balanceDuePaise: 0, refundDuePaise: 95000 });
  }, 30000);
  it("rejects unowned, authorized-only and mismatched payments", async () => {
    const { input } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_test" }));
    const booking = await bookings.createBooking("guest", input, "payment");
    const confirm = { actorId: "guest", orderId: "order_test", paymentId: "pay_test", source: "customer_verify" };
    await expect(bookings.confirmPaidBooking(booking.bookingId, { ...confirm, actorId: "intruder" })).rejects.toThrow("BOOKING_NOT_FOUND");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_test", order_id: "order_test", status: "authorized", captured: false }));
    await expect(bookings.confirmPaidBooking(booking.bookingId, confirm)).rejects.toThrow("PAYMENT_NOT_CAPTURED");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_test", order_id: "order_test", status: "captured", captured: true, amount: 1, currency: "USD" }));
    await expect(bookings.confirmPaidBooking(booking.bookingId, confirm)).rejects.toThrow("PAYMENT_MISMATCH");
  }, 30000);
  it.each([true, false])("refunds a capture after expiry without reviving inventory (already released: %s)", async (released) => {
    const { input } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_late" }));
    const booking = await bookings.createBooking("guest", input, "late");
    await db.collection("bookings").doc(booking.bookingId).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
    if (released) await bookings.releaseBookingHold(booking.bookingId, "system", "expired", "PAYMENT_HOLD_EXPIRED");
    const payment = { id: "pay_late", order_id: "order_late", amount: 120000, currency: "INR", status: "captured", captured: true };
    providerFetch.mockImplementation(async () => Response.json(payment));
    const confirm = { actorId: "system", orderId: "order_late", paymentId: "pay_late", source: "reconciliation" };
    await Promise.all([bookings.confirmPaidBooking(booking.bookingId, confirm), bookings.confirmPaidBooking(booking.bookingId, confirm)]);
    const data = (await db.collection("bookings").doc(booking.bookingId).get()).data()!;
    expect(data.bookingStatus).toBe("expired");
    expect(data.inventoryReleased).toBe(true);
    expect(data.paidPaise).toBe(120000);
    expect((await db.collection("refunds").where("bookingId", "==", booking.bookingId).get()).size).toBe(1);
  }, 30000);
  it("shares capacity between hourly and overnight reservations", async () => {
    const { input, propertyId } = await fixture();
    const nightRate = `${propertyId}_night`;
    await db.collection("ratePlans").doc(nightRate).set({ propertyId, roomTypeId: input.roomTypeId, status: "active", bookingMode: "overnight", pricingModel: "nightly", basePricePaise: 200000, paymentMode: "pay_at_property" });
    const checkOut = new Date(Date.parse(`${input.checkIn}T00:00Z`) + 86400000).toISOString().slice(0, 10);
    const night = { ...input, bookingMode: "overnight", ratePlanId: nightRate, checkOut };
    await bookings.createBooking("guest", night, "night");
    await expect(bookings.createBooking("guest", night, "second-night")).rejects.toThrow("SOLD_OUT_FOR_DATES");
    await expect(bookings.createBooking("guest", { ...input, arrivalTime: "15:00" }, "overlap")).rejects.toThrow("SOLD_OUT_FOR_DATES");
    await expect(bookings.createBooking("guest", input, "morning-before-night")).resolves.toMatchObject({ requiresPayment: false });
  }, 30000);
  it("confirms a quoted hourly stay that crosses midnight and releases its exact allocation", async () => {
    const { input, propertyId } = await fixture();
    await db.collection("ratePlans").doc(input.ratePlanId).update({ pricingModel: "duration", durationPrices: [{ hours: 3, pricePaise: 50000 }], basePricePaise: 50000, allowMidnightCrossing: true, operatingWindow: { start: "22:00", end: "06:00" } });
    const stay = { ...input, bookingMode: "hourly" as const, arrivalTime: "23:00", durationMinutes: 180 };
    const quoted = await bookings.quote(stay);
    expect(quoted.nights).toBe(0);
    expect(quoted.departureTime).toBe("02:00");
    const created = await bookings.createBooking("guest", { ...stay, expectedTotalPaise: quoted.totalPaise }, "midnight");
    expect((await db.collection("bookings").doc(created.bookingId).get()).data()?.bookingStatus).toBe("confirmed");
    await bookings.cancelBookingForUser("guest", created.bookingId);
    const calendars = await db.collection("inventoryCalendars").where("propertyId", "==", propertyId).get();
    expect(calendars.size).toBe(2);
    expect(calendars.docs.every((doc) => Object.values(doc.data().reserved).every((value) => value === 0))).toBe(true);
  }, 30000);
  it("retries refunds with the same provider key and applies completion once", async () => {
    const { input } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_refund" }));
    const booking = await bookings.createBooking("guest", input, "refund");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_refund", order_id: "order_refund", amount: 120000, currency: "INR", status: "captured", captured: true }));
    await bookings.confirmPaidBooking(booking.bookingId, { actorId: "system", orderId: "order_refund", paymentId: "pay_refund", source: "reconciliation" });
    const refundId = `${booking.bookingId}_test_refund`;
    await db.collection("refunds").doc(refundId).set({ bookingId: booking.bookingId, paymentId: "pay_refund", amountPaise: 60000, status: "pending", updatedAt: Timestamp.now() });
    await db.collection("bookings").doc(booking.bookingId).update({ refundDuePaise: 60000 });
    const { processRefund } = await import("@/lib/booking/processing");
    providerFetch.mockRejectedValueOnce(new Error("NETWORK_INTERRUPTED"));
    await expect(processRefund(refundId)).rejects.toThrow("NETWORK_INTERRUPTED");
    const firstRequest = providerFetch.mock.calls.at(-1)!;
    providerFetch.mockResolvedValueOnce(Response.json({ id: "rfnd_test", payment_id: "pay_refund", amount: 60000, currency: "INR", status: "processed" }));
    await processRefund(refundId);
    expect(providerFetch.mock.calls.at(-1)![2].headers["X-Refund-Idempotency"]).toBe(firstRequest[2].headers["X-Refund-Idempotency"]);
    const calls = providerFetch.mock.calls.length;
    await processRefund(refundId);
    expect(providerFetch.mock.calls).toHaveLength(calls);
    expect((await db.collection("bookings").doc(booking.bookingId).get()).data()!.refundedPaise).toBe(60000);
    const racedId = `${booking.bookingId}_refund_race`;
    const raced = db.collection("refunds").doc(racedId);
    await raced.set({ bookingId: booking.bookingId, paymentId: "pay_refund", amountPaise: 10000, status: "pending", updatedAt: Timestamp.now() });
    providerFetch.mockImplementationOnce(async () => {
      // Another worker finishes while this worker's HTTP request eventually fails.
      await raced.update({ status: "processed" });
      await db.collection("bookings").doc(booking.bookingId).update({ refundedPaise: 70000 });
      throw new Error("LATE_NETWORK_FAILURE");
    });
    await expect(processRefund(racedId)).rejects.toThrow("LATE_NETWORK_FAILURE");
    expect((await raced.get()).data()!.status).toBe("processed");
    await processRefund(racedId);
    expect((await db.collection("bookings").doc(booking.bookingId).get()).data()!.refundedPaise).toBe(70000);
  }, 30000);

  it("rejects maintenance conflicts and cross-property writes, then releases blocks once", async () => {
    const { input, propertyId } = await fixture();
    await db.collection("propertyMemberships").doc(`${propertyId}_partner`).set({ propertyId, userId: "partner", role: "owner", status: "active" });
    const { createCapacityBlock, releaseCapacityBlock } = await import("@/lib/booking/blocks");
    const { resolveLocal } = await import("@/lib/booking/domain");
    const start = resolveLocal(input.checkIn, "10:00", "Asia/Kolkata");
    const block = { roomTypeId: input.roomTypeId, startAt: new Date(start).toISOString(), endAt: new Date(start + 3600000).toISOString(), quantity: 1, reason: "Maintenance" };
    await expect(createCapacityBlock("intruder", propertyId, block)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const held = await createCapacityBlock("partner", propertyId, block);
    await expect(bookings.createBooking("guest", input, "blocked")).rejects.toThrow("SOLD_OUT_FOR_DATES");
    await Promise.all([releaseCapacityBlock("partner", propertyId, held.blockId), releaseCapacityBlock("partner", propertyId, held.blockId)]);
    await bookings.createBooking("guest", input, "after-block");
    await expect(createCapacityBlock("partner", propertyId, block)).rejects.toThrow("CAPACITY_BELOW_COMMITMENTS");
  }, 30000);
  it("dry-runs legacy conversion, blocks unresolved manual rooms and reconciles an atomic cutover", async () => {
    const { input, propertyId } = await fixture();
    await db.collection("properties").doc(propertyId).update({ inventoryEngine: FieldValue.delete(), isBookable: false });
    const bookingRef = db.collection("bookings").doc();
    const checkOut = new Date(Date.parse(`${input.checkIn}T00:00Z`) + 86400000).toISOString().slice(0, 10);
    await bookingRef.set({ propertyId, checkIn: input.checkIn, checkOut, bookingStatus: "confirmed", roomType: { id: "manual", name: "Old free text" }, legacyNote: "Preserve this history" });
    const pendingRef = db.collection("bookings").doc();
    await pendingRef.set({ propertyId, checkIn: input.checkIn, checkOut, bookingStatus: "pending_payment", paymentMethod: "online", expiresAt: Timestamp.fromMillis(Date.now() + 600000), roomType: { id: input.roomTypeId, name: "Test room" } });
    await db.collection("roomTypes").doc(input.roomTypeId).update({ totalInventory: 2 });
    const directory = await mkdtemp(join(tmpdir(), "helpkey-cutover-"));
    try {
      const execute = promisify(execFile);
      const command = (script: string, flags: string[] = []) => execute(process.execPath, ["node_modules/tsx/dist/cli.mjs", `scripts/${script}.ts`, "--property", propertyId, ...flags], { env: process.env, timeout: 20000 });
      const dry = JSON.parse((await command("booking-inventory-cutover")).stdout);
      expect(dry.safe).toBe(false);
      expect(dry.unresolved).toContain(bookingRef.id);
      expect((await bookingRef.get()).data()!.roomType.id).toBe("manual");
      const mapping = join(directory, "mapping.json");
      await writeFile(mapping, JSON.stringify({ [bookingRef.id]: input.roomTypeId }));
      const applied = JSON.parse((await command("booking-inventory-cutover", ["--mapping", mapping, "--apply"])).stdout);
      expect(applied.safe).toBe(true);
      expect((await bookingRef.get()).data()!.legacyNote).toBe("Preserve this history");
      expect((await pendingRef.get()).get("paymentReconciliationPending")).toBe(true);
      expect((await pendingRef.get()).get("nextReconcileAt")).toBeInstanceOf(Timestamp);
      const reconciled = JSON.parse((await command("booking-inventory-reconcile")).stdout);
      expect(reconciled.drift).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }, 60000);

  it("recovers interrupted order creation without creating another booking or order", async () => {
    const { input, propertyId } = await fixture(true);
    providerFetch.mockRejectedValueOnce(new Error("NETWORK_INTERRUPTED"));
    await expect(bookings.createBooking("guest", input, "order-crash")).rejects.toThrow("NETWORK_INTERRUPTED");
    await expect(bookings.createBooking("guest", input, "order-crash")).rejects.toThrow("PAYMENT_ORDER_RECONCILIATION_REQUIRED");
    expect(providerFetch).toHaveBeenCalledTimes(1);
    const rows = await db.collection("bookings").where("propertyId", "==", propertyId).get();
    expect(rows.size).toBe(1);
    const row = rows.docs[0];
    providerFetch.mockResolvedValueOnce(Response.json({ items: [{ id: "order_recovered", receipt: row.data().confirmationCode, notes: { bookingId: row.id }, amount: 120000, currency: "INR" }] }));
    providerFetch.mockResolvedValueOnce(Response.json({ items: [] }));
    const { reconcileBookingPayment } = await import("@/lib/booking/processing");
    await reconcileBookingPayment(row.id);
    const replay = await bookings.createBooking("guest", input, "order-crash");
    expect(replay.bookingId).toBe(row.id);
    expect(replay.razorpay?.orderId).toBe("order_recovered");
    expect(providerFetch.mock.calls.filter((call) => call[2]?.method === "POST")).toHaveLength(1);
  }, 30000);
  it("reserves manual bookings with audited negotiated prices and server-calculated tax", async () => {
    const { input, propertyId } = await fixture();
    await db.collection("propertyMemberships").doc(`${propertyId}_partner`).set({ propertyId, userId: "partner", role: "owner", status: "active" });
    await db.collection("ratePlans").doc(input.ratePlanId).update({ taxBasisPoints: 2500 });
    await db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).set({ settings: { hotelGstEnabled: true, taxTemplate: {
      version: "approved-manual-hourly", approvalReference: "Sandbox approval", effectiveFrom: "2020-01-01T00:00:00Z", effectiveUntil: null,
      registrationTreatment: "registered", supplyDetails: "Hotel test supply", amendmentDateBasis: "original_supply",
      categories: [{ id: "hourly", kind: "room", stayModes: ["hourly"], pricingBasis: "unit", bandPriceBasis: "configured_price", bands: [
        { fromPaise: 0, toPaiseExclusive: null, basisPoints: 1800, components: [{ name: "IGST", basisPoints: 1800 }] },
      ] }],
    } } });
    // Cash collection always requires an open cashier shift.
    const shifts = await import("@/lib/partner/closing/shifts");
    await shifts.commandShift("partner", propertyId, { action: "open", openingPaise: 500 }, "manual-shift");
    const manual = { ...input, propertyId, guestName: "Manual Guest", negotiatedSubtotalPaise: 80000, negotiatedPriceReason: "Agreed corporate price", paymentMethod: "paid" };
    await expect(bookings.createManualReservation("intruder", manual, "manual")).rejects.toThrow("FORBIDDEN");
    const created = await bookings.createManualReservation("partner", manual, "manual");
    expect((await bookings.createManualReservation("partner", manual, "manual")).id).toBe(created.id);
    const data = (await db.collection("bookings").doc(created.id).get()).data()!;
    expect(data.totalPaise).toBe(94400);
    expect(data.taxPaise).toBe(14400);
    expect(data.paidPaise).toBe(94400);
    expect(data.negotiatedPriceReason).toBe("Agreed corporate price");
    await expect(bookings.createBooking("guest", input, "manual-overlap")).rejects.toThrow("SOLD_OUT_FOR_DATES");
  }, 30000);

  it("reconciles pending refunds by provider ID and accepts provider responses without redundant currency", async () => {
    const { input } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_pending_refund" }));
    const booking = await bookings.createBooking("guest", input, "pending-refund");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_pending_refund", order_id: "order_pending_refund", amount: 120000, currency: "INR", status: "captured", captured: true }));
    await bookings.confirmPaidBooking(booking.bookingId, { actorId: "system", orderId: "order_pending_refund", paymentId: "pay_pending_refund", source: "reconciliation" });
    const refund = db.collection("refunds").doc(`${booking.bookingId}_pending`);
    await refund.set({ bookingId: booking.bookingId, paymentId: "pay_pending_refund", amountPaise: 60000, status: "pending" });
    await db.collection("bookings").doc(booking.bookingId).update({ refundDuePaise: 60000 });
    const { processRefund } = await import("@/lib/booking/processing");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "rfnd_pending", payment_id: "pay_pending_refund", amount: 60000, status: "pending" }));
    await processRefund(refund.id);
    expect((await refund.get()).get("providerRefundId")).toBe("rfnd_pending");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "rfnd_pending", payment_id: "pay_pending_refund", amount: 60000, status: "processed" }));
    await Promise.all([processRefund(refund.id), processRefund(refund.id)]);
    expect(providerFetch.mock.calls.at(-1)![1]).toContain("refunds/rfnd_pending");
    expect((await db.collection("bookings").doc(booking.bookingId).get()).get("refundedPaise")).toBe(60000);
  }, 30000);

  it("does not let a replaced refund lease owner apply stale provider results", async () => {
    const { input } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_lease" }));
    const booking = await bookings.createBooking("guest", input, "lease-refund");
    providerFetch.mockResolvedValueOnce(Response.json({ id: "pay_lease", order_id: "order_lease", amount: 120000, currency: "INR", status: "captured", captured: true }));
    await bookings.confirmPaidBooking(booking.bookingId, { actorId: "system", orderId: "order_lease", paymentId: "pay_lease", source: "reconciliation" });
    const refund = db.collection("refunds").doc(`${booking.bookingId}_lease`);
    await refund.set({ bookingId: booking.bookingId, paymentId: "pay_lease", amountPaise: 60000, status: "pending" });
    await db.collection("bookings").doc(booking.bookingId).update({ refundDuePaise: 60000 });
    providerFetch.mockImplementationOnce(async () => {
      await refund.update({ leaseOwner: "replacement", leaseExpiresAt: Timestamp.fromMillis(Date.now() + 90000) });
      return Response.json({ id: "rfnd_lease", payment_id: "pay_lease", amount: 60000, status: "processed" });
    });
    await (await import("@/lib/booking/processing")).processRefund(refund.id);
    expect((await db.collection("bookings").doc(booking.bookingId).get()).get("refundedPaise") ?? 0).toBe(0);
    expect((await refund.get()).get("leaseOwner")).toBe("replacement");
  }, 30000);

  it("replays booking notifications without replacing an already read recipient record", async () => {
    const { propertyId } = await fixture();
    const ref = db.collection("bookingNotificationOutbox").doc(`${propertyId}_notification`);
    await ref.set({ propertyId, bookingId: "test", guestId: "guest", bookingStatus: "confirmed", status: "pending", nextAttemptAt: Timestamp.now() });
    await db.collection("propertyMemberships").doc(`${propertyId}_owner`).set({ propertyId, userId: "owner", role: "owner", status: "active" });
    const notification = db.collection("notifications").doc(`${ref.id}_guest`);
    await notification.set({ userId: "guest", status: "read", readAt: Timestamp.now() });
    const { processBookingNotifications } = await import("@/lib/booking/notifications");
    await processBookingNotifications();
    expect((await ref.get()).get("status")).toBe("completed");
    expect((await notification.get()).get("status")).toBe("read");
    expect((await db.collection("notifications").doc(`${ref.id}_owner`).get()).exists).toBe(true);
    await notification.delete(); await db.collection("notifications").doc(`${ref.id}_owner`).delete();
  }, 30000);

  it("handles duplicate and reordered signed payment webhooks without releasing a paid room", async () => {
    const { input } = await fixture(true);
    providerFetch.mockResolvedValueOnce(Response.json({ id: "order_webhook" }));
    const booking = await bookings.createBooking("guest", input, "webhook");
    const paymentId = `pay_${crypto.randomUUID()}`;
    process.env.RAZORPAY_WEBHOOK_SECRET = "local_webhook_secret";
    const { createHmac } = await import("node:crypto");
    const { POST } = await import("@/app/api/webhooks/razorpay/route");
    const request = (event: string) => {
      const body = JSON.stringify({ event, payload: { payment: { entity: { id: paymentId, order_id: "order_webhook", notes: { bookingId: booking.bookingId } } } } });
      return new Request("http://localhost/api/webhooks/razorpay", { method: "POST", body, headers: { "x-razorpay-signature": createHmac("sha256", "local_webhook_secret").update(body).digest("hex") } });
    };
    try {
      expect((await POST(request("payment.failed"), undefined)).status).toBe(200);
      expect((await db.collection("bookings").doc(booking.bookingId).get()).get("inventoryReleased")).toBe(false);
      providerFetch.mockResolvedValue(Response.json({ id: paymentId, order_id: "order_webhook", amount: 120000, currency: "INR", status: "captured", captured: true }));
      const responses = await Promise.all([POST(request("payment.captured"), undefined), POST(request("payment.captured"), undefined)]);
      expect(responses.map(response => response.status)).toContain(200);
      expect(responses.every(response => [200, 409].includes(response.status))).toBe(true);
      expect((await POST(request("payment.captured"), undefined)).status).toBe(200);
      expect((await POST(request("payment.failed"), undefined)).status).toBe(200);
      const final = (await db.collection("bookings").doc(booking.bookingId).get()).data()!;
      expect(final.bookingStatus).toBe("confirmed"); expect(final.inventoryReleased).toBe(false); expect(final.paidPaise).toBe(120000);
      expect((await db.collection("paymentAttempts").where("bookingId", "==", booking.bookingId).get()).size).toBe(1);
    } finally { delete process.env.RAZORPAY_WEBHOOK_SECRET; }
  }, 30000);

  it("atomically closes an uncreated submission and refuses arbitrarily delayed creation", async () => {
    const { input, propertyId } = await fixture();
    const { recoverSubmission, submissionBookingId } = await import("@/lib/booking/recovery");
    const key = `closed-${propertyId}`;
    expect(await recoverSubmission("guest", key)).toEqual({ state: "closed_without_booking" });
    await expect(bookings.createBooking("guest", input, key)).rejects.toThrow("SUBMISSION_CLOSED");
    expect((await db.collection("inventoryHolds").where("propertyId", "==", propertyId).get()).empty).toBe(true);
    await db.collection("bookingSubmissionClosures").doc(submissionBookingId("guest", key)).delete();
  }, 30000);
  it("creation racing closure either replays the existing booking or closes before allocating", async () => {
    const { input, propertyId } = await fixture();
    const { recoverSubmission, submissionBookingId } = await import("@/lib/booking/recovery");
    const key = `race-${propertyId}`;
    const [creation, recovery] = await Promise.allSettled([bookings.createBooking("guest", input, key), recoverSubmission("guest", key)]);
    expect(recovery.status).toBe("fulfilled");
    if (creation.status === "fulfilled") {
      expect(recovery.status === "fulfilled" && recovery.value).toMatchObject({ state: "booking_exists", bookingId: creation.value.bookingId });
      expect(await recoverSubmission("guest", key)).toMatchObject({ bookingId: creation.value.bookingId });
    } else {
      expect(String(creation.reason)).toContain("SUBMISSION_CLOSED");
      expect(recovery.status === "fulfilled" && recovery.value.state).toBe("closed_without_booking");
      expect((await db.collection("inventoryHolds").where("propertyId", "==", propertyId).get()).empty).toBe(true);
    }
    await db.collection("bookingSubmissionClosures").doc(submissionBookingId("guest", key)).delete();
  }, 30000);
  it("resolves an existing reservation after restart without guest information or another order", async () => {
    const { input, propertyId } = await fixture();
    const { recoverSubmission } = await import("@/lib/booking/recovery");
    const created = await bookings.createBooking("guest", input, `restart-${propertyId}`);
    expect(await recoverSubmission("guest", `restart-${propertyId}`)).toEqual({ state: "booking_exists", bookingId: created.bookingId, confirmationCode: created.confirmationCode });
    expect(await recoverSubmission("other-account", `restart-${propertyId}`)).toEqual({ state: "closed_without_booking" });
  }, 30000);
  async function recoveryFixture() {
    const f = await fixture(true);
    const orderId = `order_${f.propertyId}`;
    providerFetch.mockResolvedValueOnce(Response.json({ id: orderId }));
    const created = await bookings.createBooking("guest", f.input, `recovery-${f.propertyId}`);
    let payments: { id: string; order_id: string; status: string; amount: number; currency: string; captured?: boolean }[] = [];
    let unavailable = false;
    providerFetch.mockImplementation(async (_provider: string, url: string) => {
      if (unavailable) throw new Error("provider unavailable");
      if (url.includes(`/orders/${orderId}/payments`)) return Response.json({ count: payments.length, items: payments });
      const payment = payments.find(p => url.endsWith(`/payments/${p.id}`));
      if (payment) return Response.json(payment);
      throw new Error(`Unexpected provider request ${url}`);
    });
    return { ...f, ...created, orderId, payments: (next: typeof payments) => { payments = next; }, unavailable: () => { unavailable = true; } };
  }
  it("claims one active attempt concurrently and never treats empty provider results as permission to repay", async () => {
    const f = await recoveryFixture();
    const { claimCheckoutAttempt, reconcilePaymentForGuest } = await import("@/lib/booking/recovery");
    const claims = await Promise.allSettled([claimCheckoutAttempt("guest", f.bookingId), claimCheckoutAttempt("guest", f.bookingId)]);
    expect(claims.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const attempt = claims.find(r => r.status === "fulfilled")! as PromiseFulfilledResult<Awaited<ReturnType<typeof claimCheckoutAttempt>>>;
    expect(attempt.value.razorpay.orderId).toBe(f.orderId);
    expect(await reconcilePaymentForGuest("guest", f.bookingId, { attemptId: attempt.value.razorpay.attemptId, nativeResult: "cancelled" })).toMatchObject({ paymentEligible: false, reconciliationState: "awaiting_verification", paymentAction: "check_status", reasonCode: "PAYMENT_ATTEMPT_UNRESOLVED", nextCheckAfterMs: 5000 });
    await expect(claimCheckoutAttempt("guest", f.bookingId)).rejects.toThrow("PAYMENT_ATTEMPT_ACTIVE");
    f.payments([{ id: `failed_${f.propertyId}`, order_id: f.orderId, status: "failed", amount: 120000, currency: "INR" }]);
    expect(await reconcilePaymentForGuest("guest", f.bookingId, { attemptId: attempt.value.razorpay.attemptId, nativeResult: "cancelled" })).toMatchObject({ paymentEligible: true, paymentAction: "pay", reasonCode: "PAYMENT_ELIGIBLE", nextCheckAfterMs: 5000 });
    expect((await claimCheckoutAttempt("guest", f.bookingId)).razorpay.orderId).toBe(f.orderId);
    // A previous failed payment cannot release the new unresolved attempt.
    const latest = (await db.collection("bookings").doc(f.bookingId).get()).data()!.checkoutAttempt.id;
    expect(await reconcilePaymentForGuest("guest", f.bookingId, { attemptId: latest, nativeResult: "cancelled" })).toMatchObject({ paymentEligible: false });
  }, 30000);
  it("blocks authorized, unknown provider state, expired holds and cross-account inspection", async () => {
    const f = await recoveryFixture();
    const { reconcilePaymentForGuest, claimCheckoutAttempt } = await import("@/lib/booking/recovery");
    f.payments([{ id: `auth_${f.propertyId}`, order_id: f.orderId, status: "authorized", amount: 120000, currency: "INR" }]);
    expect(await reconcilePaymentForGuest("guest", f.bookingId)).toMatchObject({ paymentEligible: false, paymentAction: "check_status", reasonCode: "PAYMENT_PROCESSING", nextCheckAfterMs: 5000 });
    await expect(claimCheckoutAttempt("guest", f.bookingId)).rejects.toThrow("PAYMENT_ATTEMPT_ACTIVE");
    await expect(reconcilePaymentForGuest("other", f.bookingId)).rejects.toThrow("BOOKING_NOT_FOUND");
    f.payments([]);
    await db.collection("bookings").doc(f.bookingId).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
    expect(await reconcilePaymentForGuest("guest", f.bookingId)).toMatchObject({ paymentEligible: false, paymentAction: "none", reasonCode: "BOOKING_CLOSED", nextCheckAfterMs: 0 });
    f.unavailable();
    expect(await reconcilePaymentForGuest("guest", f.bookingId)).toMatchObject({ paymentEligible: false, reconciliationState: "awaiting_verification" });
  }, 30000);
  it("asks guests to check again when the payment provider is unavailable", async () => {
    const f = await recoveryFixture();
    const { reconcilePaymentForGuest } = await import("@/lib/booking/recovery");
    f.unavailable();
    expect(await reconcilePaymentForGuest("guest", f.bookingId)).toMatchObject({ paymentEligible: false, paymentAction: "check_status", reasonCode: "PROVIDER_UNAVAILABLE", nextCheckAfterMs: 5000 });
  }, 30000);
  it("reconciles late captures through the existing inventory release and refund-pending path", async () => {
    const f = await recoveryFixture();
    const { reconcilePaymentForGuest } = await import("@/lib/booking/recovery");
    await db.collection("bookings").doc(f.bookingId).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1) });
    f.payments([{ id: `late_${f.propertyId}`, order_id: f.orderId, status: "captured", captured: true, amount: 120000, currency: "INR" }]);
    expect(await reconcilePaymentForGuest("guest", f.bookingId)).toMatchObject({ bookingStatus: "expired", paymentStatus: "refund_pending", reconciliationState: "settled", paymentEligible: false, paymentAction: "none", reasonCode: "PAYMENT_SETTLED", nextCheckAfterMs: 0 });
    expect((await db.collection("refunds").where("bookingId", "==", f.bookingId).get()).size).toBe(1);
    await reconcilePaymentForGuest("guest", f.bookingId);
    expect((await db.collection("refunds").where("bookingId", "==", f.bookingId).get()).size).toBe(1);
  }, 30000);

  it("binds signed customer callbacks to the claimed attempt while legacy proof remains compatible", async () => {
    const f = await recoveryFixture();
    const { claimCheckoutAttempt } = await import("@/lib/booking/recovery");
    const claimed = await claimCheckoutAttempt("guest", f.bookingId);
    const paymentId = `bound_${f.propertyId}`;
    f.payments([{ id: paymentId, order_id: f.orderId, status: "captured", captured: true, amount: 120000, currency: "INR" }]);
    const { createHmac, randomUUID } = await import("node:crypto");
    const proof = { razorpay_order_id: f.orderId, razorpay_payment_id: paymentId, razorpay_signature: createHmac("sha256", "test_secret").update(`${f.orderId}|${paymentId}`).digest("hex") };
    await expect(bookings.verifyBookingPayment("guest", f.bookingId, { ...proof, checkoutAttemptId: randomUUID() })).rejects.toThrow("PAYMENT_ATTEMPT_ACTIVE");
    expect((await db.collection("bookings").doc(f.bookingId).get()).get("bookingStatus")).toBe("pending_payment");
    await bookings.verifyBookingPayment("guest", f.bookingId, { ...proof, checkoutAttemptId: claimed.razorpay.attemptId });
    expect((await db.collection("bookings").doc(f.bookingId).get()).get("bookingStatus")).toBe("confirmed");
    await expect(bookings.verifyBookingPayment("guest", f.bookingId, proof)).resolves.toBeUndefined();
  }, 30000);
  it("evaluates hold boundaries against an explicit deterministic server clock", async () => {
    const { paymentEligibility } = await import("@/lib/booking/recovery");
    const data = { bookingStatus: "pending_payment", paymentStatus: "pending", razorpayOrderId: "order", expiresAt: Timestamp.fromMillis(2000) };
    expect(paymentEligibility(data, 1000, true)).toBe(true);
    expect(paymentEligibility(data, 1999, true)).toBe(true);
    expect(paymentEligibility(data, 2000, true)).toBe(false);
    expect(paymentEligibility(data, 2001, true)).toBe(false);
    expect(paymentEligibility(data, 1000, false)).toBe(false);
    expect(paymentEligibility({ ...data, checkoutAttempt: { id: "unresolved" } }, 1000, true)).toBe(false);
  });

});
