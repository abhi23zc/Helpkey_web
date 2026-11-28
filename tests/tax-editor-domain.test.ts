import { describe, expect, it } from "vitest";
import {
  nextTaxCategoryId,
  reviseTaxRule,
  taxDateInstant,
  taxLocalDate,
} from "@/components/finance-settings/tax-editor-domain";
import type { TaxRule } from "@/lib/finance-settings/taxes";
const rule: TaxRule = {
  version: "approved-existing",
  approvalReference: "Accountant reference",
  effectiveFrom: "2026-01-01T00:00:00Z",
  effectiveUntil: null,
  registrationTreatment: "registered",
  supplyDetails: "Existing approved details",
  amendmentDateBasis: "amended_supply",
  categories: [
    {
      id: "rooms",
      kind: "room",
      stayModes: ["hourly"],
      pricingBasis: "line_total",
      bandPriceBasis: "pre_tax",
      bands: [
        {
          fromPaise: 0,
          toPaiseExclusive: null,
          basisPoints: 1000,
          components: [{ name: "IGST", basisPoints: 1000 }],
        },
      ],
    },
  ],
};
describe("guided tax editor", () => {
  it("converts hotel-local dates to stored UTC without shifting the intended time", () => {
    expect(taxDateInstant("2026-11-28T09:30", "Asia/Kolkata")).toBe(
      "2026-11-28T04:00:00.000Z",
    );
    expect(taxLocalDate("2026-11-28T04:00:00.000Z", "Asia/Kolkata")).toBe(
      "2026-11-28T09:30",
    );
    expect(taxDateInstant("", "Asia/Kolkata")).toBe("");
    expect(taxLocalDate(null, "Asia/Kolkata")).toBe("");
  });
  it("rejects unavailable or ambiguous local times rather than assuming an offset", () => {
    expect(() =>
      taxDateInstant("2026-03-08T02:30", "America/New_York"),
    ).toThrow();
    expect(() =>
      taxDateInstant("2026-11-01T01:30", "America/New_York"),
    ).toThrow();
  });
  it("creates one new version per edited draft and preserves advanced settings and references", () => {
    const draft = reviseTaxRule(
      rule,
      { approvalReference: "New accountant reference" },
      rule.version,
    );
    expect(draft.version).not.toBe(rule.version);
    expect(draft.version).toMatch(/^gst-/);
    expect(draft.categories).toEqual(rule.categories);
    expect(draft.amendmentDateBasis).toBe("amended_supply");
    const changed = reviseTaxRule(
      draft,
      { supplyDetails: "Updated details" },
      rule.version,
    );
    expect(changed.version).toBe(draft.version);
    expect(rule.approvalReference).toBe("Accountant reference");
  });
  it("does not create an unsaved revision for an unchanged value", () => {
    expect(
      reviseTaxRule(
        rule,
        { approvalReference: rule.approvalReference },
        rule.version,
      ),
    ).toBe(rule);
  });
  it("generates unique category references without renaming existing catalog references", () => {
    expect(nextTaxCategoryId(rule, "room")).toBe("rooms_2");
    expect(nextTaxCategoryId(rule, "add_on")).toBe("add_ons");
    expect(rule.categories[0].id).toBe("rooms");
  });
});
