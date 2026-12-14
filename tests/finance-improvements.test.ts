import { describe, expect, it } from "vitest";
import { applyGuestPaymentPolicy, paymentPlanError } from "@/lib/finance-settings/payments";
import { resolvePolicy, policyErrors, type Policy } from "@/lib/finance-settings/domain";
import { calculateSettlementCharges, roundedRatio, settlementChargesSchema, type SettlementCharges } from "@/lib/finance-settings/calculations";
import { calculateHotelTax, taxRuleSchema, type TaxRule } from "@/lib/finance-settings/taxes";
import { priceRoomTax, validateRateTax, validateRoomRatePolicy } from "@/lib/finance-settings/booking-tax";
import { evaluateStay } from "@/lib/booking/domain";
import { countsTowardLimit, duesRestriction } from "@/lib/dues/enforcement-domain";
import { automaticDeductions } from "@/lib/payouts/automatic";
import { deductionTotal } from "@/lib/payouts/deductions";
import { accountantCsv } from "@/lib/payouts/statement";
import type { Payout } from "@/lib/payouts/service";
import { payoutLines } from "@/lib/payouts/domain";
import { assessmentFromDraft, deductionDraft } from "@/lib/payouts/assessment-input";

const rule = (calculation: SettlementCharges["other"]["calculation"]): SettlementCharges["other"] => ({ version: "test-v1", sources: ["marketplace", "direct", "walk_in"], calculation, refundTreatment: "retain" });
const charges: SettlementCharges = {
  commissionTax: rule({ type: "percentage", basisPoints: 1800, base: "commission" }),
  gatewayFees: rule({ type: "fixed", amountPaise: 250 }),
  other: rule({ type: "not_applicable" }),
};
const facts = { source: "marketplace" as const, commission: 10000, eligible_pre_tax: 100000, online_collections: 100000, refundedOnlinePaise: 0 };
const policy: Policy = { paymentPolicyEnabled: true, guestPaymentOptions: ["full_online", "partial_advance"], advance: { type: "fixed", amountPaise: 50000 } };
const price = { totalPaise: 30000, payableNowPaise: 7500, balanceDuePaise: 22500, paymentMode: "deposit" };
export const taxRule: TaxRule = {
  version: "approved-v1", approvalReference: "Accountant test reference", effectiveFrom: "2026-01-01T00:00:00Z", effectiveUntil: null,
  registrationTreatment: "registered", supplyDetails: "Accountant-approved test supply classification", amendmentDateBasis: "original_supply",
  categories: [{ id: "room", kind: "room", stayModes: ["overnight"], pricingBasis: "unit", bandPriceBasis: "configured_price", bands: [
    { fromPaise: 0, toPaiseExclusive: 100000, basisPoints: 500, components: [{ name: "CGST", basisPoints: 250 }, { name: "SGST", basisPoints: 250 }] },
    { fromPaise: 100000, toPaiseExclusive: null, basisPoints: 1000, components: [{ name: "CGST", basisPoints: 500 }, { name: "SGST", basisPoints: 500 }] },
  ] }],
};
const line = { id: "room", kind: "room" as const, categoryId: "room", stayMode: "overnight" as const, unitPricePaise: 100000, quantity: 1, priceTreatment: "extra" as const };

describe("explicit finance activation and hotel independence", () => {
  it("inherits commercial defaults but never hotel activation or tax treatment", () => {
    const result = resolvePolicy({ ...policy, settlementCharges: charges, taxTemplate: taxRule, duesEnforcementEnabled: true });
    expect(result.effective.settlementCharges).toEqual(charges);
    expect(result.effective.paymentPolicyEnabled).toBeUndefined();
    expect(result.effective.duesEnforcementEnabled).toBeUndefined();
    expect(result.effective.taxTemplate).toBeUndefined();
    expect(resolvePolicy({ settlementCharges: charges }, { settlementCharges: { ...charges, other: rule({ type: "fixed", amountPaise: 10 }) } }).effective.settlementCharges?.other.calculation).toEqual({ type: "fixed", amountPaise: 10 });
  });
  it("requires complete activation dependencies", () => {
    expect(policyErrors({ paymentPolicyEnabled: true })).not.toEqual([]);
    expect(policyErrors({ settlementChargesEnabled: true })).not.toEqual([]);
    expect(policyErrors({ duesEnforcementEnabled: true })).not.toEqual([]);
  });
  it("copies hotel tax templates by value without inheriting later changes", () => {
    const copied = structuredClone(taxRule);
    const updated = { ...taxRule, version: "approved-v2" };
    expect(resolvePolicy({ taxTemplate: updated }, { taxTemplate: copied }).effective.taxTemplate?.version).toBe("approved-v1");
  });
});
describe("hotel guest payment policy", () => {
  it("uses the configured advance even if payment restrictions are inactive, and preserves legacy amounts when none is configured", () => {
    expect(applyGuestPaymentPolicy({ ...price, totalPaise: 120000 }, { ...policy, paymentPolicyEnabled: false, advance: { type: "percentage", basisPoints: 2500 } })).toMatchObject({ payableNowPaise: 30000, balanceDuePaise: 90000 });
    expect(applyGuestPaymentPolicy(price, { ...policy, paymentPolicyEnabled: false, advance: undefined })).toBe(price);
  });
  it("caps fixed advances and calculates percentages on the complete amount owed", () => {
    expect(applyGuestPaymentPolicy(price, policy).payableNowPaise).toBe(30000);
    expect(applyGuestPaymentPolicy({ ...price, totalPaise: 120001 }, { ...policy, advance: { type: "percentage", basisPoints: 2500 } })).toMatchObject({ payableNowPaise: 30000, balanceDuePaise: 90001 });
  });
  it("cannot broaden hotel-permitted options through a rate plan", () => {
    expect(paymentPlanError(policy, "pay_at_property")).toContain("forbidden");
    expect(() => applyGuestPaymentPolicy({ ...price, paymentMode: "pay_at_property" }, policy)).toThrow("HOTEL_PAYMENT_OPTION_NOT_AVAILABLE");
    expect(() => applyGuestPaymentPolicy(price, { ...policy, advance: undefined })).toThrow();
  });
  it("retains full-online and pay-at-hotel amounts", () => {
    expect(applyGuestPaymentPolicy({ ...price, paymentMode: "full" }, policy).payableNowPaise).toBe(price.totalPaise);
    expect(applyGuestPaymentPolicy({ ...price, paymentMode: "pay_at_property" }, { ...policy, guestPaymentOptions: ["at_hotel"] }).payableNowPaise).toBe(0);
  });
});
describe("configured settlement charges", () => {
  it("does not recover a fixed commission tax without a verified positive commission", () => {
    const fixed = { ...charges, commissionTax: rule({ type: "fixed", amountPaise: 500 }) };
    for (const source of ["marketplace", "direct", "walk_in"] as const) {
      expect(calculateSettlementCharges(fixed, { ...facts, source, commission: 0 }).commissionTax.status).toBe("not_applicable");
    }
    expect(calculateSettlementCharges(fixed, { ...facts, commission: null }).commissionTax.status).toBe("unknown");
    expect(calculateSettlementCharges(fixed, facts).commissionTax).toMatchObject({ status: "amount", amountPaise: 500 });
  });
  it("uses commission as the commission tax base and a fixed gateway fee once", () => {
    expect(calculateSettlementCharges(charges, facts)).toMatchObject({ commissionTax: { amountPaise: 1800, basePaise: 10000 }, gatewayFees: { amountPaise: 250 }, other: { status: "not_applicable" } });
  });
  it("does not charge gateway fees without online collections", () => expect(calculateSettlementCharges(charges, { ...facts, online_collections: 0 }).gatewayFees.status).toBe("not_applicable"));
  it("requires review for missing bases and manual rules", () => {
    expect(calculateSettlementCharges(charges, { ...facts, commission: null }).commissionTax.status).toBe("unknown");
    expect(calculateSettlementCharges({ ...charges, other: rule({ type: "manual_review" }) }, facts).other.status).toBe("unknown");
  });
  it("restricts sources and rejects arbitrary formulas and mismatched bases", () => {
    expect(calculateSettlementCharges({ ...charges, other: { ...rule({ type: "fixed", amountPaise: 100 }), sources: ["direct"] } }, facts).other.status).toBe("not_applicable");
    expect(settlementChargesSchema.safeParse({ ...charges, commissionTax: rule({ type: "percentage", basisPoints: 100, base: "online_collections" }) }).success).toBe(false);
    expect(settlementChargesSchema.safeParse({ ...charges, gatewayFees: rule({ type: "percentage", basisPoints: 100, base: "commission" }) }).success).toBe(false);
    expect(settlementChargesSchema.safeParse({ ...charges, other: { ...charges.other, formula: "booking * 2" } }).success).toBe(false);
  });
  it("uses verified online amounts for percentage fees and saved refund treatment", () => {
    const rules = { ...charges, gatewayFees: { ...rule({ type: "percentage", basisPoints: 200, base: "online_collections" }), refundTreatment: "proportional" as const } };
    expect(calculateSettlementCharges(rules, { ...facts, refundedOnlinePaise: 25000 }).gatewayFees.amountPaise).toBe(1500);
    expect(calculateSettlementCharges(charges, { ...facts, refundedOnlinePaise: 25000 }).gatewayFees.amountPaise).toBe(250);
    expect(calculateSettlementCharges({ ...charges, gatewayFees: { ...charges.gatewayFees, refundTreatment: "manual_review" } }, { ...facts, refundedOnlinePaise: 1 }).gatewayFees.status).toBe("unknown");
  });
  it("exports separate statutory columns without treating an unresolved amount as zero", () => {
    const items = automaticDeductions({ settlementChargesEnabled: true, settlementCharges: charges }, facts)!;
    items.tcs = { status: "amount", amountPaise: 123, reason: "=SUM(1,2)", reference: "Accountant ref" };
    const payout = { reference: "Payout", status: "Prepared", bookings: [{ reference: "Booking", grossPaise: 100000, deductionsPaise: 2173, finalPaise: 97827, assessment: { actorId: "admin", assessedAt: "2026-11-24T00:00:00Z", items } }] } as unknown as Payout;
    const csv = accountantCsv(payout);
    expect(csv).toContain('"TCS INR"');
    expect(csv).toContain('"TDS INR"');
    expect(csv).toContain('"1.23"');
    expect(csv).toContain("'=SUM(1,2)");
    expect(csv).toContain('"unknown",""');
    expect(csv).toContain('"admin"');
  });
  it("requires separate TCS and TDS decisions and posts separate ledger components", () => {
    const statutoryRules: NonNullable<Policy["statutoryRules"]> = { approvalReference: "Approved test", sources: { marketplace: { tcs: "manual_review", tds: "not_applicable" }, direct: { tcs: "not_applicable", tds: "not_applicable" }, walk_in: { tcs: "not_applicable", tds: "not_applicable" } } };
    const items = automaticDeductions({ settlementChargesEnabled: true, settlementCharges: charges, statutoryRules }, facts)!;
    expect(deductionTotal(items)).toBeNull();
    items.tcs = { status: "amount", amountPaise: 300, reason: "Confirmed by accountant", reference: "Accountant ref" };
    expect(deductionTotal(items)).toBe(2350);
    expect(payoutLines(100000, items).find(l => l.account === "deduction_tcs")?.creditPaise).toBe(300);
    expect(payoutLines(100000, items).some(l => l.account === "deduction_statutory")).toBe(false);
    expect(assessmentFromDraft(deductionDraft(items), 100000)).toEqual(items);
    expect(() => payoutLines(2350, items)).toThrow("INVALID_PAYOUT_AMOUNT");
    expect(automaticDeductions({}, facts)).toBeNull();
  });
});
describe("approved hotel GST calculations (fixture rates, no legal defaults)", () => {
  it.each([[99999, 500], [100000, 1000], [100001, 1000]])("uses explicit boundaries at %i paise", (amount, rate) => {
    expect(calculateHotelTax(taxRule, [{ ...line, unitPricePaise: amount }], "2026-02-01T00:00:00Z").lines[0].band.basisPoints).toBe(rate);
  });
  it("distinguishes tax included and tax extra and retains input facts", () => {
    const included = calculateHotelTax(taxRule, [{ ...line, priceTreatment: "included", unitPricePaise: 110000, quantity: 2 }], "2026-02-01T00:00:00Z");
    expect(included).toMatchObject({ calculationVersion: 2, ruleVersion: "approved-v1", preTaxPaise: 200000, taxPaise: 20000, totalPaise: 220000 });
    expect(included.lines[0].facts.quantity).toBe(2);
    expect(calculateHotelTax(taxRule, [line], "2026-02-01T00:00:00Z").totalPaise).toBe(110000);
  });
  it("reconciles component rounding to paise and avoids multiplying unit-rounded tax", () => {
    const result = calculateHotelTax(taxRule, [{ ...line, unitPricePaise: 101, quantity: 3 }], "2026-02-01T00:00:00Z");
    expect(result.taxPaise).toBe(15);
    expect(result.lines[0].components.reduce((n, c) => n + c.amountPaise, 0)).toBe(15);
    expect(roundedRatio(1, 5000)).toBe(1);
  });
  it("does not invent nightly equivalents for hourly stays, packages or unknown add-ons", () => {
    for (const input of [{ ...line, stayMode: "hourly" as const }, { ...line, stayMode: "package" as const }, { ...line, kind: "add_on" as const }]) expect(() => calculateHotelTax(taxRule, [input], "2026-02-01T00:00:00Z")).toThrow("TAX_CLASSIFICATION_REQUIRES_REVIEW");
  });
  it("checks effective dates and rejects overlapping or inconsistent approved bands", () => {
    expect(() => calculateHotelTax(taxRule, [line], "2025-12-31T23:59:59Z")).toThrow("TAX_RULE_OUTSIDE_EFFECTIVE_DATES");
    expect(() => calculateHotelTax({ ...taxRule, effectiveUntil: "2026-02-01T00:00:00Z" }, [line], "2026-02-01T00:00:00Z")).toThrow();
    expect(taxRuleSchema.safeParse({ ...taxRule, registrationTreatment: "unregistered" }).success).toBe(false);
    expect(taxRuleSchema.safeParse({ ...taxRule, categories: [{ ...taxRule.categories[0], bands: [taxRule.categories[0].bands[0], taxRule.categories[0].bands[0]] }] }).success).toBe(false);
  });
});
describe("hotel dues activation, warnings and grace", () => {
  const settings: Policy = { duesEnforcementEnabled: true, duesLimit: { type: "limited", amountPaise: 10000 }, duesWarningPaise: 8000, duesGraceDays: 2 };
  const balance = { activatedAt: "2026-01-01T00:00:00Z", countedPaise: 10000, limitReachedAt: "2026-02-01T00:00:00Z" };
  it("excludes missing, older and activation-boundary confirmation dates", () => {
    for (const confirmed of [null, "invalid", "2025-12-31T00:00:00Z", balance.activatedAt]) expect(countsTowardLimit(confirmed, balance.activatedAt)).toBe(false);
    expect(countsTowardLimit("2026-01-01T00:00:00.001Z", balance.activatedAt)).toBe(true);
  });
  it("warns below the limit and allows only prepaid bookings in grace", () => {
    expect(duesRestriction(settings, { ...balance, countedPaise: 8000 }).level).toBe("warning");
    expect(duesRestriction(settings, balance, new Date("2026-02-02T00:00:00Z"))).toMatchObject({ level: "prepaid_only", allowDeferred: false, allowPrepaid: true });
  });
  it("pauses at grace expiry and restores below the limit", () => {
    expect(duesRestriction(settings, balance, new Date("2026-02-03T00:00:00Z")).level).toBe("paused");
    expect(duesRestriction(settings, { ...balance, countedPaise: 9999 }, new Date("2026-02-04T00:00:00Z")).allowDeferred).toBe(true);
    expect(duesRestriction({ ...settings, duesEnforcementEnabled: false }, balance).level).toBe("inactive");
  });
});

describe("saved GST and configured settlement recovery", () => {
  it("selects the approved room category and carries forward only legacy price treatment", () => {
    const rate = {
      basePricePaise: 110000,
      taxBasisPoints: 5000,
      gstClassification: { categoryId: "obsolete", priceTreatment: "included" },
    };
    const stay = evaluateStay({ checkIn: "2026-02-01", checkOut: "2026-02-02", adults: 1, children: 0, infants: 0 }, {}, {}, rate, Date.parse("2026-01-01"));
    const included = priceRoomTax(stay, rate, taxRule);
    expect(included).toMatchObject({ subtotalPaise: 100000, taxPaise: 10000, totalPaise: 110000 });
    expect(included.roomTaxSnapshot?.lines[0].facts.categoryId).toBe("room");
    expect(priceRoomTax(stay, { ...rate, gstPriceTreatment: "extra" }, taxRule)).toMatchObject({ subtotalPaise: 110000, taxPaise: 11000, totalPaise: 121000 });
    expect(priceRoomTax(stay, rate, null)).toMatchObject({ subtotalPaise: 110000, taxPaise: 0, totalPaise: 110000 });
    expect(priceRoomTax(stay, rate, null, { legacyTaxBasisPoints: 500 })).toMatchObject({ taxPaise: 5500 });
  });
  it("validates both active and scheduled room rules while a replacement is pending", () => {
    const ambiguous = { ...taxRule, categories: [...taxRule.categories, { ...taxRule.categories[0], id: "duplicate" }] };
    const scheduled = { ...taxRule, effectiveFrom: "2026-03-01T00:00:00Z" };
    const rate = { basePricePaise: 110000 };
    expect(() => validateRateTax(ambiguous, rate)).toThrow("ROOM_GST_CATEGORY_REQUIRES_REVIEW");
    expect(() => validateRateTax(taxRule, { bookingMode: "hourly", durationPrices: [{ pricePaise: 110000 }] })).toThrow("ROOM_GST_CATEGORY_REQUIRES_REVIEW");
    expect(() => validateRoomRatePolicy({ hotelGstEnabled: true, taxTemplate: scheduled }, ambiguous, rate, Date.parse("2026-02-01"))).toThrow("ROOM_GST_CATEGORY_REQUIRES_REVIEW");
    expect(() => validateRoomRatePolicy({ hotelGstEnabled: true, taxTemplate: scheduled }, ambiguous, rate, Date.parse("2026-03-01"))).not.toThrow();
  });
  it("prices each night against its own band and reuses the saved component amounts for invoices", async () => {
    const { documentSources } = await import("@/lib/partner/invoices/domain");
    const rate = {
      basePricePaise: 99000,
      datePrices: { "2026-02-02": { basePricePaise: 100000 } },
      gstClassification: { categoryId: "room", priceTreatment: "extra" },
    };
    const stay = evaluateStay({ checkIn: "2026-02-01", checkOut: "2026-02-03", adults: 1, children: 0, infants: 0 }, {}, {}, rate, Date.parse("2026-01-01"));
    const priced = priceRoomTax(stay, rate, taxRule);
    expect(priced).toMatchObject({ subtotalPaise: 199000, taxPaise: 14950, totalPaise: 213950 });
    expect(documentSources(priced, [])).toMatchObject([
      { id: "booking:gst:1", amountPaise: 103950, savedTax: { cgstPaise: 2475, sgstPaise: 2475 } },
      { id: "booking:gst:2", amountPaise: 110000, savedTax: { cgstPaise: 5000, sgstPaise: 5000 } },
    ]);
  });
  it("recognizes configured charges only on the dues path and requires a current statutory review", async () => {
    const { accountingFixture } = await import("./helpers/accounting");
    const { assess } = await import("@/lib/accounting/domain");
    const fixture = accountingFixture(0, 210000);
    const source = { tcs: "manual_review", tds: "not_applicable" } as const;
    Object.assign(fixture.agreement.terms.effective, {
      settlementChargesEnabled: true, settlementCharges: charges,
      statutoryRules: { approvalReference: "Tax approval", sources: { marketplace: source, direct: source, walk_in: source } },
    });
    const pending = assess("booking", fixture.b, fixture.agreement, fixture.proof, fixture.sources);
    expect(pending.unresolvedDuesDeductions).toBe(true);
    expect(pending.recognition.find(l => l.account === "hotel_dues")?.debitPaise).toBe(20000);
    const assessment = {
      version: 1, fingerprint: pending.duesRecovery!.fingerprint, actorId: "reviewer", assessedAt: "2026-11-24T00:00:00Z",
      items: { ...pending.duesRecovery!.automaticItems, tcs: { status: "amount" as const, amountPaise: 500, reason: "Verified document", reference: "Support-123" } },
    };
    const ready = assess("booking", fixture.b, fixture.agreement, fixture.proof, fixture.sources, undefined, assessment);
    expect(ready.unresolvedDuesDeductions).toBe(false);
    expect(ready.recognition.find(l => l.account === "hotel_dues")?.debitPaise).toBe(24100);
    expect(ready.recognition.find(l => l.account === "deduction_tcs")?.creditPaise).toBe(500);
    expect(assess("booking", fixture.b, fixture.agreement, fixture.proof, fixture.sources, undefined, { ...assessment, fingerprint: "stale" }).unresolvedDuesDeductions).toBe(true);
    const prepaid = accountingFixture(210000, 0);
    prepaid.agreement.terms.effective = fixture.agreement.terms.effective;
    const payout = assess("booking", prepaid.b, prepaid.agreement, prepaid.proof, prepaid.sources);
    expect(payout.duesRecovery).toBeNull();
    expect(payout.recognition.some(l => l.account.startsWith("deduction_"))).toBe(false);
  });
});
