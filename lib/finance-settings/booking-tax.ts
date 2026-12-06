import { z } from "zod";
import { calculateGuestPrice, type evaluateStay } from "../booking/domain";
import type { StayRequest, Offering } from "../stay/contracts";
import { calculateHotelTax, type TaxRule, type TaxLineInput } from "./taxes";
import type { Policy } from "./domain";

export const gstPriceTreatmentSchema = z.enum(["included", "extra"]);
export const taxClassificationSchema = z.object({
  categoryId: z.string().trim().min(1).max(100),
  priceTreatment: gstPriceTreatmentSchema,
}).strict();
export type Classification = z.infer<typeof taxClassificationSchema>;
export type TaxSnapshot = ReturnType<typeof calculateHotelTax>;
export function taxCalculationFacts(snapshot: TaxSnapshot): Omit<TaxSnapshot, "rule"> {
  const { calculationVersion, ruleVersion, supplyAt, rounding, lines, preTaxPaise, taxPaise, totalPaise } = snapshot;
  return { calculationVersion, ruleVersion, supplyAt, rounding, lines, preTaxPaise, taxPaise, totalPaise };
}
type Stay = ReturnType<typeof evaluateStay>;
type CatalogPrice = { gstPriceTreatment?: unknown; gstClassification?: unknown; basePricePaise?: number; bookingMode?: string; datePrices?: Record<string, { basePricePaise?: number }> };

export function roomGstPriceTreatment(rate: CatalogPrice) {
  const current = gstPriceTreatmentSchema.safeParse(rate.gstPriceTreatment);
  if (current.success) return current.data;
  const previous = taxClassificationSchema.safeParse(rate.gstClassification);
  return previous.success ? previous.data.priceTreatment : "extra";
}

function roomTaxCategory(rule: TaxRule, mode: "hourly" | "overnight") {
  const categories = rule.categories.filter(category => category.kind === "room" && category.stayModes.includes(mode));
  if (categories.length !== 1) throw Error("ROOM_GST_CATEGORY_REQUIRES_REVIEW");
  return categories[0];
}

export function approvedRule(policy: Policy, now = Date.now(), previous?: TaxRule | null) {
  if (!policy.hotelGstEnabled || !policy.taxTemplate) return null;
  return now >= Date.parse(policy.taxTemplate.effectiveFrom) ? policy.taxTemplate : previous ?? null;
}

export function taxClassification(value: unknown) {
  const parsed = taxClassificationSchema.safeParse(value);
  if (!parsed.success) throw Error("TAX_CLASSIFICATION_REQUIRES_REVIEW");
  return parsed.data;
}

export function priceRoomTax(stay: Stay, rate: CatalogPrice, rule: TaxRule | null, options: { supplyAt?: string; negotiatedPaise?: number; classification?: Classification; historicalRule?: boolean; legacyTaxBasisPoints?: number } = {}) {
  const payment = { paymentMode: stay.paymentMode, depositBasisPoints: stay.depositBasisPoints, customerFeePaise: stay.customerFeePaise };
  if (!rule) return {
    ...stay,
    ...calculateGuestPrice(options.negotiatedPaise ?? stay.subtotalPaise, { ...payment, taxBasisPoints: options.legacyTaxBasisPoints }),
    roomTaxSnapshot: null,
  };
  const historical = options.historicalRule ? taxClassificationSchema.safeParse(rate.gstClassification) : null;
  const classification = options.classification ?? (historical?.success && rule.categories.some(category =>
    category.id === historical.data.categoryId && category.kind === "room" && category.stayModes.includes(stay.bookingMode))
    ? { categoryId: historical.data.categoryId, priceTreatment: roomGstPriceTreatment(rate) }
    : { categoryId: roomTaxCategory(rule, stay.bookingMode).id, priceTreatment: roomGstPriceTreatment(rate) });
  const category = rule.categories.find(item => item.id === classification.categoryId);
  let prices = [options.negotiatedPaise ?? stay.subtotalPaise];
  if (stay.bookingMode === "overnight" && category?.pricingBasis === "unit") {
    if (options.negotiatedPaise !== undefined && stay.nights > 1) throw Error("TAX_CLASSIFICATION_REQUIRES_REVIEW");
    if (options.negotiatedPaise === undefined) prices = Array.from({ length: stay.nights }, (_, offset) => {
      const date = new Date(Date.parse(stay.checkIn) + offset * 86400000).toISOString().slice(0, 10);
      return rate.datePrices?.[date]?.basePricePaise ?? rate.basePricePaise ?? stay.unitPricePaise;
    });
  }
  const roomTaxSnapshot = calculateHotelTax(rule, prices.map((unitPricePaise, index) => ({
    ...classification, id: `room:${index}`, kind: "room", stayMode: stay.bookingMode, unitPricePaise, quantity: 1,
  })), options.supplyAt ?? stay.startAt);
  const price = calculateGuestPrice(roomTaxSnapshot.totalPaise, payment);
  const rates = new Set(roomTaxSnapshot.lines.map(item => item.band.basisPoints));
  return { ...stay, ...price, roomTaxSnapshot, subtotalPaise: roomTaxSnapshot.preTaxPaise, taxPaise: roomTaxSnapshot.taxPaise, taxBasisPoints: rates.size === 1 ? roomTaxSnapshot.lines[0].band.basisPoints : 0 };
}

export function priceAddOnTax(request: StayRequest, rule: TaxRule, stayMode: TaxLineInput["stayMode"], supplyAt: string, classification: unknown, amount?: number) {
  return calculateHotelTax(rule, [{
    ...taxClassification(classification), id: request.id, kind: "add_on",
    stayMode: request.pricingUnit === "package" ? "package" : stayMode,
    unitPricePaise: amount ?? request.unitPricePaise,
    quantity: amount === undefined ? request.billableQuantity ?? request.quantity : 1,
  }], supplyAt);
}

/** Resolve one admin rule for every add-on, or the owner's per-item setting. */
export function addOnRule(rule: TaxRule | null, offering?: Pick<Offering, "addOnGst" | "gstClassification">): { rule: TaxRule; classification: Classification } | null {
  const admin = rule?.categories.find(category => category.kind === "add_on");
  if (rule && admin) return {
    rule: { ...rule, categories: [{ ...admin, stayModes: ["overnight", "hourly", "package"] }] },
    classification: { categoryId: admin.id, priceTreatment: admin.priceTreatment ?? "extra" },
  };
  const own = offering?.addOnGst;
  if (!own?.enabled) return null;
  const category = { id: "owner_add_on", kind: "add_on" as const, stayModes: ["overnight", "hourly", "package"] as ("overnight" | "hourly" | "package")[], pricingBasis: "unit" as const, bandPriceBasis: "configured_price" as const, bands: [{ fromPaise: 0, toPaiseExclusive: null, basisPoints: own.basisPoints, components: [{ name: "GST", basisPoints: own.basisPoints }] }] };
  return { rule: { version: `owner-add-on-${own.basisPoints}-${own.priceTreatment}`, approvalReference: "Hotel owner GST setting", effectiveFrom: "1970-01-01T00:00:00.000Z", effectiveUntil: null, registrationTreatment: "registered", supplyDetails: "Hotel add-on GST", amendmentDateBasis: "original_supply", categories: [category] }, classification: { categoryId: category.id, priceTreatment: own.priceTreatment } };
}

export function priceBookingExtras(requests: StayRequest[], offerings: Offering[], rule: TaxRule | null, stay: Stay) {
  return requests.map(request => {
    const offering = offerings.find(item => item.id === request.offeringId);
    const resolved = addOnRule(rule, offering);
    const classification = resolved?.classification;
    if (request.settlement !== "included" || request.totalPaise === 0)
      return resolved ? { ...request, addOnTaxResolved: true, gstClassification: classification, addOnTaxRule: resolved.rule } : { ...request, addOnTaxResolved: true };
    if (!resolved) return { ...request, addOnTaxResolved: true };
    const snapshot = priceAddOnTax(request, resolved.rule, stay.bookingMode, request.inputs?.serviceAt ?? stay.startAt, classification);
    const taxSnapshot = taxCalculationFacts(snapshot);
    return { ...request, addOnTaxResolved: true, gstClassification: taxClassification(classification), addOnTaxRule: resolved.rule, taxSnapshot, preTaxPaise: snapshot.preTaxPaise, totalPaise: snapshot.totalPaise };
  });
}

export function validateCatalogTax(rule: TaxRule, classification: unknown, kind: TaxLineInput["kind"], modes: TaxLineInput["stayMode"][], prices: number[]) {
  const selected = taxClassification(classification);
  for (const stayMode of modes) {
    for (const unitPricePaise of prices) {
      calculateHotelTax(rule, [{ ...selected, id: "catalog", kind, stayMode, unitPricePaise, quantity: 1 }], rule.effectiveFrom);
    }
  }
}

export function validateOfferingTax(rule: TaxRule, offering: Offering | Omit<Offering, "id" | "propertyId" | "version">) {
  if (offering.status !== "active") return;
  const prices = [offering.unitPricePaise, ...offering.variants.map(v => v.unitPricePaise ?? 0)].filter(n => n > 0);
  const resolved = addOnRule(rule, offering);
  if (prices.length && resolved)
    validateCatalogTax(resolved.rule, resolved.classification, "add_on", offering.pricingUnit === "package" ? ["package"] : offering.bookingModes, prices);
}

export function validateRateTax(rule: TaxRule, rate: CatalogPrice & { durationPrices?: { pricePaise: number }[] }) {
  const mode = rate.bookingMode === "hourly" ? "hourly" : "overnight";
  const prices = mode === "hourly" ? rate.durationPrices?.map(p => p.pricePaise) ?? [] : [rate.basePricePaise ?? 0];
  if (!prices.length || prices.some(price => price <= 0)) throw Error("TAX_CLASSIFICATION_REQUIRES_REVIEW");
  validateCatalogTax(rule, { categoryId: roomTaxCategory(rule, mode).id, priceTreatment: roomGstPriceTreatment(rate) }, "room", [mode], prices);
}

// Rate options can be sold before and after a scheduled replacement takes effect.
export function validateRoomRatePolicy(policy: Policy, previous: TaxRule | null, rate: Parameters<typeof validateRateTax>[1], now = Date.now()) {
  if (!policy.hotelGstEnabled || !policy.taxTemplate) return;
  validateRateTax(policy.taxTemplate, rate);
  const active = approvedRule(policy, now, previous);
  if (active && active !== policy.taxTemplate && (!active.effectiveUntil || now < Date.parse(active.effectiveUntil))) {
    validateRateTax(active, rate);
  }
}
