import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountingFixture } from "./helpers/accounting";
import { prepareEnforcementUpdate, enforceMarketplaceDues, enforcementCollection } from "@/lib/dues/enforcement";
import { processAccounting } from "@/lib/accounting/posting";
import type { Policy } from "@/lib/finance-settings/domain";

const safe = /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? "");
describe.skipIf(!safe)("authoritative hotel dues enforcement", { timeout: 30000 }, () => {
  let db: typeof import("@/lib/firebase/admin").adminDb;
  let settings: typeof import("@/lib/finance-settings/service");
  let dues: typeof import("@/lib/dues/service");
  const prefix = `enforcement-${crypto.randomUUID()}`, admin = `${prefix}-admin`;
  const hotels: string[] = [], bookings: string[] = [];
  const activatedAt = "2026-11-23T00:00:00.000Z";
  const confirmedAt = "2026-11-24T00:00:00.000Z";
  const policy: Policy = { duesEnforcementEnabled: true, duesLimit: { type: "limited", amountPaise: 10000 }, duesWarningPaise: 5000, duesGraceDays: 7 };
  beforeAll(async () => {
    process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-helpkey-finance-enforcement";
    process.env.HOTEL_ACCOUNTING_START_AT = "2026-01-01T00:00:00Z";
    process.env.BACKGROUND_MODE = "legacy";
    delete process.env.REDIS_URL;
    db = (await import("@/lib/firebase/admin")).adminDb;
    settings = await import("@/lib/finance-settings/service");
    dues = await import("@/lib/dues/service");
    await db.collection("users").doc(admin).set({ roles: ["admin"], accountStatus: "active", isActive: true });
  });
  afterAll(async () => {
    for (const h of hotels) {
      for (const name of [enforcementCollection, "properties"]) await db.recursiveDelete(db.collection(name).doc(h));
      await db.recursiveDelete(db.collection("hotelFinanceSettingsV1").doc(`hotel_${h}`));
      for (const name of ["hotelPayoutRequestsV1", "hotelDuesPaymentsV1", "hotelDuesConfirmationsV1", "hotelDuesCorrectionsV1", "hotelDuesRequestsV1", "hotelDuesReferencesV1", "hotelAccountingJournalV1", "propertyPayments"]) {
        const docs = await db.collection(name).where("propertyId", "==", h).get();
        for (const d of docs.docs) await db.recursiveDelete(d.ref);
      }
    }
    for (const id of bookings) for (const name of ["bookings", "bookingFinanceAgreementsV1", "hotelAccountingStateV1", "hotelPayoutAssessmentsV1"]) await db.recursiveDelete(db.collection(name).doc(id));
    await db.collection("users").doc(admin).delete();
  });
  async function hotel(active = true) {
    const h = `${prefix}-${hotels.length}`; hotels.push(h);
    await db.collection("properties").doc(h).set({ name: h, ownerId: "owner", timezone: "Asia/Kolkata" });
    await db.collection("hotelFinanceSettingsV1").doc(`hotel_${h}`).set({ scope: "hotel", propertyId: h, revision: 1, settings: active ? policy : {} });
    if (active) await db.collection(enforcementCollection).doc(h).set({ activatedAt, countedPaise: 0, limitReachedAt: null });
    return h;
  }
  async function update(h: string, id: string, amount: number, confirmation: string | null = confirmedAt) {
    return db.runTransaction(async tx => {
      const apply = await prepareEnforcementUpdate(db, tx, h, [{ bookingId: id, confirmedAt: confirmation, duesPaise: amount }]);
      apply();
    });
  }
  async function save(h: string, changes: Policy, requestId = crypto.randomUUID()) {
    const current = await settings.readFinance(admin, h);
    return settings.saveFinance(admin, h, { changes, remove: [], expectedRevision: current.revision, expectedGlobalRevision: current.globalRevision, reason: "Local rollout verification", requestId });
  }
  it("records activation once and retains it through disable and re-enable", async () => {
    const h = await hotel(false);
    await save(h, policy);
    const first = (await db.collection(enforcementCollection).doc(h).get()).data()!;
    expect(first.countedPaise).toBe(0);
    expect(Date.parse(first.activatedAt)).toBeGreaterThan(0);
    await save(h, { duesEnforcementEnabled: false });
    await save(h, { duesEnforcementEnabled: true });
    expect((await db.collection(enforcementCollection).doc(h).get()).get("activatedAt")).toBe(first.activatedAt);
  });
  it("keeps approved tax versions immutable and requires a new version for changes", async () => {
    const h = await hotel(false);
    const rule = { version: "approved-v1", approvalReference: "Local accountant reference", effectiveFrom: "2026-01-01T00:00:00Z", effectiveUntil: null, registrationTreatment: "unregistered" as const, supplyDetails: "Approved test supply", amendmentDateBasis: "original_supply" as const,
      categories: [{ id: "room", kind: "room" as const, stayModes: ["overnight" as const], pricingBasis: "unit" as const, bandPriceBasis: "configured_price" as const, bands: [{ fromPaise: 0, toPaiseExclusive: null, basisPoints: 0, components: [{ name: "GST", basisPoints: 0 }] }] }] };
    await save(h, { taxTemplate: rule });
    await expect(save(h, { hotelGstEnabled: true })).rejects.toMatchObject({ code: "GST_IDENTITY_REQUIRED" });
    await db.collection("properties").doc(h).collection("invoiceConfiguration").doc("current").set({ settings: { accountantConfirmed: true, registration: "unregistered" } });
    const rateRef = db.collection("ratePlans").doc(`${h}-tax-rate`);
    try {
      await rateRef.set({ propertyId: h, status: "active", basePricePaise: 50000, bookingMode: "hourly" });
      await expect(save(h, { hotelGstEnabled: true })).rejects.toMatchObject({ code: "GST_CATALOG_REVIEW_REQUIRED" });
      await rateRef.update({ bookingMode: "overnight", gstPriceTreatment: "included" });
      await save(h, { hotelGstEnabled: true });
      expect((await settings.readFinance(admin, h)).effective.hotelGstEnabled).toBe(true);
      const future = { ...rule, version: "scheduled-v3", effectiveFrom: new Date(Date.now() + 86400000).toISOString() };
      await save(h, { taxTemplate: future });
      const stored = await db.collection("hotelFinanceSettingsV1").doc(`hotel_${h}`).get();
      expect(stored.get("gstPreviousRule.version")).toBe(rule.version);
      const { approvedRule } = await import("@/lib/finance-settings/booking-tax");
      const workspace = await settings.readFinance(admin, h);
      expect(approvedRule(workspace.effective, Date.now(), stored.get("gstPreviousRule"))?.version).toBe(rule.version);
      expect(approvedRule(workspace.effective, Date.parse(future.effectiveFrom), stored.get("gstPreviousRule"))?.version).toBe(future.version);

    } finally {
      await rateRef.delete();
    }
    await expect(save(h, { taxTemplate: { ...rule, supplyDetails: "Changed approved details" } })).rejects.toMatchObject({ code: "TAX_VERSION_IMMUTABLE" });
    await save(h, { taxTemplate: { ...rule, version: "approved-v2", supplyDetails: "Changed approved details" } });
    const versions = await db.collection("hotelFinanceSettingsV1").doc(`hotel_${h}`).collection("taxVersions").get();
    expect(versions.size).toBe(3);
    expect(versions.docs.find(v => v.id === "approved-v1")?.get("rule.supplyDetails")).toBe("Approved test supply");
  });
  it("does not allow activation globally or without complete settlement rules", async () => {
    const h = await hotel(false);
    await expect(settings.saveFinance(admin, null, { changes: { paymentPolicyEnabled: true }, remove: [], expectedRevision: 0, expectedGlobalRevision: 0, requestId: crypto.randomUUID(), reason: "Invalid global activation" })).rejects.toMatchObject({ code: "HOTEL_CONFIGURATION_REQUIRED" });
    await expect(save(h, { settlementChargesEnabled: true })).rejects.toMatchObject({ code: "INVALID_FINANCE_POLICY" });
  });
  it("cannot remove an active hotel's GST rule by falling back to the global template", async () => {
    const h = await hotel(false);
    const rule = { version: "hotel-independent", approvalReference: "Accountant reference", effectiveFrom: "2020-01-01T00:00:00Z", effectiveUntil: null, registrationTreatment: "unregistered" as const, supplyDetails: "Test hotel supply", amendmentDateBasis: "original_supply" as const,
      categories: [{ id: "room", kind: "room" as const, stayModes: ["overnight" as const], pricingBasis: "unit" as const, bandPriceBasis: "configured_price" as const, bands: [{ fromPaise: 0, toPaiseExclusive: null, basisPoints: 0, components: [{ name: "GST", basisPoints: 0 }] }] }] };
    const globalRef = db.collection("hotelFinanceSettingsV1").doc("global");
    const previous = (await globalRef.get()).data();
    try {
      await globalRef.set({ revision: 1, settings: { taxTemplate: rule } });
      await db.collection("properties").doc(h).collection("invoiceConfiguration").doc("current").set({ settings: { accountantConfirmed: true, registration: "unregistered" } });
      await save(h, { hotelGstEnabled: true, taxTemplate: rule });
      const current = await settings.readFinance(admin, h);
      await expect(settings.saveFinance(admin, h, {
        changes: {}, remove: ["taxTemplate"], expectedRevision: current.revision, expectedGlobalRevision: current.globalRevision,
        requestId: crypto.randomUUID(), reason: "Remove hotel rule while GST is active",
      })).rejects.toMatchObject({ code: "INVALID_FINANCE_POLICY" });
      expect((await settings.readFinance(admin, h)).effective.taxTemplate?.version).toBe(rule.version);
    } finally {
      if (previous) await globalRef.set(previous); else await db.recursiveDelete(globalRef);
    }
  });
  it("does not rewrite hotel dues balances when unrelated global settings change", async () => {
    const h = await hotel();
    const ref = db.collection(enforcementCollection).doc(h);
    const before = await ref.get();
    const globalRef = db.collection("hotelFinanceSettingsV1").doc("global");
    const previous = (await globalRef.get()).data();
    try {
      const current = await settings.readFinance(admin, null);
      await settings.saveFinance(admin, null, {
        changes: { commissionBasisPoints: 1200 }, remove: [], expectedRevision: current.revision, expectedGlobalRevision: current.globalRevision,
        requestId: crypto.randomUUID(), reason: "Change commission without touching dues",
      });
      expect((await ref.get()).updateTime?.isEqual(before.updateTime!)).toBe(true);
    } finally {
      if (previous) await globalRef.set(previous); else await db.recursiveDelete(globalRef);
    }
  });
  it("records manual TCS for a dues-only booking and counts the charge once after accounting retries", async () => {
    const payouts = await import("@/lib/payouts/service");
    const h = await hotel(), bookingId = `${h}-statutory`;
    bookings.push(bookingId);
    const f = accountingFixture(0, 210000, true, 1000, bookingId, h);
    Object.assign(f.b, { actualCheckOutAt: confirmedAt, financeConfirmedAt: confirmedAt });
    const statutory = { tcs: "manual_review", tds: "not_applicable" } as const;
    const noCharge = { version: "charges-v1", sources: ["marketplace"] as const, calculation: { type: "not_applicable" } as const, refundTreatment: "retain" as const };
    Object.assign(f.agreement.terms.effective, {
      settlementChargesEnabled: true,
      settlementCharges: { commissionTax: noCharge, gatewayFees: noCharge, other: noCharge },
      statutoryRules: { approvalReference: "Accountant approved", sources: { marketplace: statutory, direct: statutory, walk_in: statutory } },
    });
    const ref = db.collection("bookingFinanceAgreementsV1").doc(bookingId);
    await Promise.all([
      db.collection("bookings").doc(bookingId).set(f.b),
      ref.set(f.agreement),
      ref.collection("proofs").doc("checkout").set(f.proof!),
      db.collection("propertyPayments").doc(f.sources.property[0].id).set(f.sources.property[0]),
    ]);
    await processAccounting(db, bookingId);
    const position = (await payouts.readPayouts(admin, h, false)).positions.find(row => row.bookingId === bookingId)!;
    expect(position).toMatchObject({ duesRecovery: true, eligible: false, deductionsPaise: null, assessmentBlockers: [] });
    const items = { ...position.automaticItems!, tcs: { status: "amount" as const, amountPaise: 500, reason: "Verified accountant record", reference: "TCS-reference" } };
    await payouts.payoutCommand(admin, h, { action: "assess", bookingId, expectedVersion: 0, requestId: crypto.randomUUID(), items });
    await processAccounting(db, bookingId);
    await processAccounting(db, bookingId);
    const persisted = await db.collection(enforcementCollection).doc(h).get();
    expect(persisted.get("countedPaise")).toBe(20500);
    const duesView = await dues.readDues(admin, h);
    expect(duesView.outstanding.find(row => row.bookingId === bookingId)?.duesPaise).toBe(20500);
  });
  it("excludes older bookings and serializes concurrent accounting updates without losing amounts", async () => {
    const h = await hotel();
    await Promise.all([update(h, "new-a", 7000), update(h, "new-b", 4000), update(h, "old", 900000, activatedAt)]);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(11000);
    await update(h, "new-a", 7000); // Accounting retry is an absolute booking position, not another increment.
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(11000);
    await expect(db.runTransaction(tx => enforceMarketplaceDues(db, tx, h, "deposit", policy))).rejects.toThrow("HOTEL_DUES_PAYMENT_RESTRICTED");
    await expect(db.runTransaction(tx => enforceMarketplaceDues(db, tx, h, "full", policy))).resolves.toBeUndefined();
    await update(h, "new-a", 1000);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("limitReachedAt")).toBeNull();
    await expect(db.runTransaction(tx => enforceMarketplaceDues(db, tx, h, "deposit", policy))).resolves.toBeUndefined();
  });
  it("maintains counted dues with real journal posting, verified allocation and receipt reversal", async () => {
    const h = await hotel(), id = `${h}-booking`; bookings.push(id);
    const f = accountingFixture(0, 210000, true, 1000, id, h);
    f.b.financeConfirmedAt = confirmedAt;
    f.b.actualCheckOutAt = confirmedAt;
    const root = db.collection("bookingFinanceAgreementsV1").doc(id);
    await db.collection("bookings").doc(id).set(f.b);
    await root.set(f.agreement);
    await root.collection("proofs").doc("checkout").set(f.proof!);
    await db.collection("propertyPayments").doc(f.sources.property[0].id).set(f.sources.property[0]);
    await processAccounting(db, id);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(20000);
    await processAccounting(db, id);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(20000);
    await root.collection("proofs").doc("checkout").delete();
    await processAccounting(db, id);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(20000);
    await root.collection("proofs").doc("checkout").set(f.proof!);
    await processAccounting(db, id);
    const preview = await dues.duesCommand(admin, h, { action: "preview_payment", requestId: crypto.randomUUID(), payment: { bookingIds: [id], amountRupees: "150", paymentDate: "2026-11-24", method: "upi", transactionReference: crypto.randomUUID(), notes: "Verified local test", replacesId: null } });
    if (!("confirmation" in preview)) throw Error("Expected preview");
    // A preview has no effect on access.
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(20000);
    const receipt = await dues.duesCommand(admin, h, { action: "record_payment", requestId: crypto.randomUUID(), confirmationId: preview.confirmation.id });
    if (!("paymentId" in receipt)) throw Error("Expected receipt");
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(5000);
    const correction = await dues.duesCommand(admin, h, { action: "preview_correction", requestId: crypto.randomUUID(), paymentId: receipt.paymentId, reason: "Wrong receipt local test" });
    if (!("confirmation" in correction)) throw Error("Expected correction");
    await dues.duesCommand(admin, h, { action: "correct_payment", requestId: crypto.randomUUID(), confirmationId: correction.confirmation.id });
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(20000);
  });
  it("serializes simultaneous verified payments and corrections against the same balance", async () => {
    const h = await hotel();
    await update(h, "a", 9000); await update(h, "b", 8000);
    await Promise.all([update(h, "a", 5000), update(h, "b", 2000)]);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(7000);
    await Promise.all([update(h, "a", 9000), update(h, "b", 8000)]);
    expect((await db.collection(enforcementCollection).doc(h).get()).get("countedPaise")).toBe(17000);
  });
});
