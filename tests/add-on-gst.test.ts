import { describe, expect, it } from "vitest";
import { addOnRule, priceAddOnTax, validateOfferingTax } from "@/lib/finance-settings/booking-tax";
import type { TaxRule } from "@/lib/finance-settings/taxes";
import type { Offering, StayRequest } from "@/lib/stay/contracts";

const owner = { addOnGst: { enabled: true, basisPoints: 1800, priceTreatment: "extra" as const } };
const category = { id: "old", kind: "add_on" as const, stayModes: ["overnight" as const], pricingBasis: "unit" as const, bandPriceBasis: "configured_price" as const, bands: [{ fromPaise: 0, toPaiseExclusive: null, basisPoints: 500, components: [{ name: "GST", basisPoints: 500 }] }] };
const admin: TaxRule = { version: "admin", approvalReference: "approved", effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveUntil: null, registrationTreatment: "registered", supplyDetails: "Hotel tax", amendmentDateBasis: "original_supply", categories: [category] };
const request = { id: "extra", pricingUnit: "item", unitPricePaise: 10000, quantity: 1 } as StayRequest;

describe("add-on GST precedence", () => {
  it("uses an owner rate even without room GST and supports included prices", () => {
    const resolved = addOnRule(null, owner)!;
    expect(priceAddOnTax(request, resolved.rule, "hourly", "2026-12-01T00:00:00.000Z", resolved.classification).totalPaise).toBe(11800);
    const included = addOnRule(null, { addOnGst: { ...owner.addOnGst, priceTreatment: "included" } })!;
    expect(priceAddOnTax(request, included.rule, "overnight", "2026-12-01T00:00:00.000Z", included.classification).totalPaise).toBe(10000);
    expect(addOnRule(null, { addOnGst: { ...owner.addOnGst, enabled: false } })).toBeNull();
  });
  it("uses the first admin rule for all stay types and overrides the owner", () => {
    const resolved = addOnRule(admin, owner)!;
    expect(priceAddOnTax(request, resolved.rule, "hourly", "2026-12-01T00:00:00.000Z", resolved.classification).taxPaise).toBe(500);
    expect(priceAddOnTax(request, resolved.rule, "package", "2026-12-01T00:00:00.000Z", resolved.classification).taxPaise).toBe(500);
    const offering = { ...owner, status: "active", unitPricePaise: 10000, variants: [], bookingModes: ["hourly", "overnight"] } as unknown as Offering;
    expect(() => validateOfferingTax(admin, offering)).not.toThrow();
  });
});
