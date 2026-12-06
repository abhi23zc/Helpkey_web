import { z } from "zod";
import { roundedRatio } from "./calculations";

const money = z.number().int().min(0).max(1_000_000_000);
const band = z.object({
  fromPaise: money, toPaiseExclusive: money.nullable(),
  basisPoints: z.number().int().min(0).max(10_000),
  components: z.array(z.object({ name: z.string().trim().min(1).max(50), basisPoints: z.number().int().min(0).max(10_000) }).strict()).min(1, "Choose the approved tax split.").max(4),
}).strict().superRefine((v, ctx) => {
  if (v.toPaiseExclusive !== null && v.toPaiseExclusive <= v.fromPaise) ctx.addIssue({ code: "custom", message: "A band must end above its lower boundary." });
  if (v.components.reduce((n, c) => n + c.basisPoints, 0) !== v.basisPoints) ctx.addIssue({ code: "custom", message: "GST component rates must sum to the band rate." });
  if (new Set(v.components.map(c => c.name)).size !== v.components.length) ctx.addIssue({ code: "custom", message: "GST component names must be unique." });
});
export const taxCategorySchema = z.object({
  id: z.string().trim().min(1).max(100), kind: z.enum(["room", "add_on"]),
  stayModes: z.array(z.enum(["overnight", "hourly", "package"])).min(1),
  pricingBasis: z.enum(["unit", "line_total"]),
  bandPriceBasis: z.enum(["configured_price", "pre_tax"]),
  priceTreatment: z.enum(["included", "extra"]).optional(),
  bands: z.array(band).min(1).max(20),
}).strict().superRefine((v, ctx) => {
  const sorted = [...v.bands].sort((a, b) => a.fromPaise - b.fromPaise);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1].toPaiseExclusive === null || sorted[i].fromPaise < sorted[i - 1].toPaiseExclusive!)
      ctx.addIssue({ code: "custom", path: ["bands"], message: "Tax bands cannot overlap." });
  }
});
export const taxRuleSchema = z.object({
  version: z.string().trim().min(1).max(100),
  approvalReference: z.string().trim().min(3, "Enter an accountant approval reference of at least 3 characters.").max(200),
  effectiveFrom: z.iso.datetime(), effectiveUntil: z.iso.datetime().nullable(),
  registrationTreatment: z.enum(["registered", "unregistered", "exempt"]),
  supplyDetails: z.string().trim().min(3).max(500),
  amendmentDateBasis: z.enum(["original_supply", "amended_supply"]),
  categories: z.array(taxCategorySchema).min(1).max(100),
  unclassifiedAddOnsUntaxed: z.literal(true).optional(),
}).strict().superRefine((v, ctx) => {
  if (v.effectiveUntil && Date.parse(v.effectiveUntil) <= Date.parse(v.effectiveFrom)) ctx.addIssue({ code: "custom", message: "The effective end must follow the start." });
  if (new Set(v.categories.map(c => c.id)).size !== v.categories.length) ctx.addIssue({ code: "custom", message: "Tax category identifiers must be unique." });
  if (v.registrationTreatment !== "registered" && v.categories.some(c => c.bands.some(b => b.basisPoints !== 0))) ctx.addIssue({ code: "custom", message: "Unregistered or exempt treatment requires explicit zero-rate bands." });
});
export type TaxRule = z.infer<typeof taxRuleSchema>;
export type TaxLineInput = {
  id: string; kind: "room" | "add_on"; categoryId: string;
  stayMode: "overnight" | "hourly" | "package";
  unitPricePaise: number; quantity: number; priceTreatment: "included" | "extra";
};
/** Shared calculation for quotes, agreements and invoice inputs. No assumed legal rates. */
export function calculateHotelTax(raw: TaxRule, input: TaxLineInput[], supplyAt: string) {
  const rule = taxRuleSchema.parse(raw);
  if (!Number.isFinite(Date.parse(supplyAt)) || Date.parse(supplyAt) < Date.parse(rule.effectiveFrom) || (rule.effectiveUntil && Date.parse(supplyAt) >= Date.parse(rule.effectiveUntil))) throw Error("TAX_RULE_OUTSIDE_EFFECTIVE_DATES");
  if (!input.length || new Set(input.map(i => i.id)).size !== input.length) throw Error("INVALID_TAX_LINES");
  const lines = input.map(facts => {
    money.parse(facts.unitPricePaise);
    if (!Number.isSafeInteger(facts.quantity) || facts.quantity <= 0 || !["included", "extra"].includes(facts.priceTreatment)) throw Error("INVALID_TAX_LINES");
    const category = rule.categories.find(c => c.id === facts.categoryId && c.kind === facts.kind && c.stayModes.includes(facts.stayMode));
    if (!category) throw Error("TAX_CLASSIFICATION_REQUIRES_REVIEW");
    const configuredPaise = money.parse(facts.unitPricePaise * facts.quantity);
    const bandPrice = category.pricingBasis === "unit" ? facts.unitPricePaise : configuredPaise;
    const matches = category.bands.filter(b => {
      const amount = category.bandPriceBasis === "pre_tax" && facts.priceTreatment === "included" ? roundedRatio(bandPrice, 10_000, 10_000 + b.basisPoints) : bandPrice;
      return amount >= b.fromPaise && (b.toPaiseExclusive === null || amount < b.toPaiseExclusive);
    });
    if (matches.length !== 1) throw Error("TAX_BAND_REQUIRES_REVIEW");
    const selected = matches[0];
    const preTaxPaise = facts.priceTreatment === "included" ? roundedRatio(configuredPaise, 10_000, 10_000 + selected.basisPoints) : configuredPaise;
    const taxPaise = facts.priceTreatment === "included" ? configuredPaise - preTaxPaise : roundedRatio(preTaxPaise, selected.basisPoints);
    // Allocate the final component as the remainder so components always reconcile to paise.
    let allocated = 0;
    const components = selected.components.map((c, index) => {
      const amountPaise = index === selected.components.length - 1 ? taxPaise - allocated : Math.min(taxPaise - allocated, selected.basisPoints ? roundedRatio(taxPaise, c.basisPoints, selected.basisPoints) : 0);
      allocated += amountPaise;
      return { name: c.name, basisPoints: c.basisPoints, amountPaise };
    });
    return { facts: { ...facts }, band: selected, configuredPaise, preTaxPaise, taxPaise, totalPaise: preTaxPaise + taxPaise, components };
  });
  return {
    calculationVersion: 2 as const, ruleVersion: rule.version, rule, supplyAt,
    rounding: "half_up_paise_line_total" as const, lines,
    preTaxPaise: money.parse(lines.reduce((n, l) => n + l.preTaxPaise, 0)),
    taxPaise: money.parse(lines.reduce((n, l) => n + l.taxPaise, 0)),
    totalPaise: money.parse(lines.reduce((n, l) => n + l.totalPaise, 0)),
  };
}
