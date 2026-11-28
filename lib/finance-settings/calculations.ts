import { z } from "zod";

export const sources = ["marketplace", "direct", "walk_in"] as const;
const paise = z.number().int().min(0).max(1_000_000_000);
const basisPoints = z.number().int().min(0).max(10_000);
const reference = z.string().trim().min(3).max(200);
export const calculationBases = ["commission", "eligible_pre_tax", "online_collections"] as const;
export const chargeRuleSchema = z.object({
  version: z.string().trim().min(1).max(100),
  sources: z.array(z.enum(sources)).min(1).refine(v => new Set(v).size === v.length),
  calculation: z.discriminatedUnion("type", [
    z.object({ type: z.literal("not_applicable") }).strict(),
    z.object({ type: z.literal("manual_review") }).strict(),
    z.object({ type: z.literal("fixed"), amountPaise: paise }).strict(),
    z.object({ type: z.literal("percentage"), basisPoints, base: z.enum(calculationBases) }).strict(),
  ]),
  refundTreatment: z.enum(["retain", "proportional", "manual_review"]),
}).strict();
export const settlementChargesSchema = z.object({
  commissionTax: chargeRuleSchema,
  gatewayFees: chargeRuleSchema,
  other: chargeRuleSchema,
}).strict().superRefine((v, ctx) => {
  if (v.commissionTax.calculation.type === "percentage" && v.commissionTax.calculation.base !== "commission")
    ctx.addIssue({ code: "custom", path: ["commissionTax"], message: "Commission tax must use calculated commission." });
  for (const key of ["commissionTax", "other"] as const) if (v[key].refundTreatment === "proportional") ctx.addIssue({ code: "custom", path: [key, "refundTreatment"], message: "Proportional online refund recovery is supported only for gateway fees." });
  if (v.gatewayFees.calculation.type === "percentage" && v.gatewayFees.calculation.base !== "online_collections")
    ctx.addIssue({ code: "custom", path: ["gatewayFees"], message: "Gateway fees must use online collections." });
});
export type SettlementCharges = z.infer<typeof settlementChargesSchema>;
const statutorySourceSchema = z.object({
  tcs: z.enum(["not_applicable", "manual_review"]),
  tds: z.enum(["not_applicable", "manual_review"]),
}).strict();
export const statutoryRulesSchema = z.object({
  approvalReference: reference,
  sources: z.object({ marketplace: statutorySourceSchema, direct: statutorySourceSchema, walk_in: statutorySourceSchema }).strict(),
}).strict();

/** Integer paise, half-up rounding. Never round a floating point currency amount. */
export function roundedRatio(amount: number, numerator: number, denominator = 10_000) {
  for (const value of [amount, numerator, denominator]) if (!Number.isSafeInteger(value) || value < 0) throw Error("INVALID_MONEY");
  if (!denominator) throw Error("INVALID_MONEY");
  const result = (BigInt(amount) * BigInt(numerator) * BigInt(2) + BigInt(denominator)) / (BigInt(2) * BigInt(denominator));
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("INVALID_MONEY");
  return Number(result);
}
export type ChargeFacts = {
  source: typeof sources[number]; commission: number | null; eligible_pre_tax: number | null;
  online_collections: number | null; refundedOnlinePaise: number;
};
export type ChargeResult = {
  status: "amount" | "not_applicable" | "unknown"; amountPaise?: number;
  reason: string; ruleVersion: string; basePaise: number | null;
};
export function calculateSettlementCharges(raw: SettlementCharges, facts: ChargeFacts) {
  const rules = settlementChargesSchema.parse(raw);
  return Object.fromEntries(Object.entries(rules).map(([key, rule]) => {
    const c = rule.calculation;
    const result: ChargeResult = { status: "unknown", reason: "Needs your review", ruleVersion: rule.version, basePaise: null };
    const na = (reason: string) => Object.assign(result, { status: "not_applicable", reason });
    if (!rule.sources.includes(facts.source) || c.type === "not_applicable") na("Does not apply to this booking source.");
    else if (c.type === "manual_review") result.reason = "The saved rule requires manual review.";
    else if (key === "commissionTax" && (facts.commission === null || !Number.isSafeInteger(facts.commission) || facts.commission < 0)) result.reason = "Calculated commission is missing or invalid.";
    else if (key === "commissionTax" && facts.commission === 0) na("No Helpkey commission applies to this booking.");
    else if (!Number.isSafeInteger(facts.refundedOnlinePaise) || facts.refundedOnlinePaise < 0) result.reason = "Verified refund evidence is missing or invalid.";
    else if (key === "gatewayFees" && (facts.online_collections === null || !Number.isSafeInteger(facts.online_collections) || facts.online_collections < 0)) result.reason = "Verified online collections are missing.";
    else if (key === "gatewayFees" && facts.online_collections === 0) na("No qualifying online collection.");
    else if (facts.refundedOnlinePaise > 0 && rule.refundTreatment === "manual_review") result.reason = "The saved refund treatment requires review.";
    else {
      const base = c.type === "percentage" ? facts[c.base] : null;
      result.basePaise = base;
      if (c.type === "percentage" && (base === null || !Number.isSafeInteger(base) || base < 0)) result.reason = "The named calculation base is missing or invalid.";
      else {
        let amount = c.type === "fixed" ? c.amountPaise : roundedRatio(base!, c.basisPoints);
        if (facts.refundedOnlinePaise > 0 && rule.refundTreatment === "proportional") {
          if (key !== "gatewayFees" || !facts.online_collections || facts.refundedOnlinePaise > facts.online_collections) {
            result.reason = "Refund allocation requires review.";
            return [key, result];
          }
          amount = roundedRatio(amount, facts.online_collections - facts.refundedOnlinePaise, facts.online_collections);
        }
        if (amount > 1_000_000_000) {
          result.reason = "The calculated charge exceeds the supported assessment limit.";
          return [key, result];
        }
        Object.assign(result, { status: "amount", amountPaise: amount,
          reason: c.type === "fixed" ? "Calculated automatically: fixed amount once per booking." : `Calculated automatically: ${c.basisPoints / 100}% of ${c.base} (${base} paise).` });
      }
    }
    return [key, result];
  })) as Record<keyof SettlementCharges, ChargeResult>;
}
