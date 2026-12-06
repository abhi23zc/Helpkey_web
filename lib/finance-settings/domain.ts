import { z } from "zod";
import { offeringCategories } from "@/lib/stay/contracts";
import { settlementChargesSchema, statutoryRulesSchema } from "./calculations";
import { taxRuleSchema } from "./taxes";

export const MAX_MONEY_PAISE = 1_000_000_000; // ₹1 crore
const money = z.number().int("Use rupees with no more than two decimal places.").min(0, "Money cannot be negative.").max(MAX_MONEY_PAISE, "Money cannot exceed ₹1 crore.");
const days = z.number().int("Enter a whole number of days.").min(0, "Days cannot be negative.").max(365, "Days cannot exceed 365.");
export const gstTreatments = ["registered", "unregistered", "exempt"] as const;
const gstTreatment = z.enum(gstTreatments);
export const sellerTaxIdentitySchema = z.object({
  legalName: z.string().trim().min(2).max(200),
  registration: gstTreatment,
  gstin: z.string().trim().toUpperCase(),
}).strict().refine(
  ({ registration, gstin }) => gstin === ""
    ? registration !== "registered"
    : registration !== "unregistered" && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(gstin),
  { path: ["gstin"], message: "Enter a valid GSTIN for a registered seller." },
);
export type SellerTaxIdentity = z.infer<typeof sellerTaxIdentitySchema>;
const gstRulesSchema = z.partialRecord(gstTreatment, taxRuleSchema).superRefine((rules, ctx) => {
  for (const treatment of gstTreatments) {
    const rule = rules[treatment];
    if (!rule) continue;
    const rooms = rule.categories.filter((category) => category.kind === "room");
    if (rule.registrationTreatment !== treatment || !rooms.length ||
      ["overnight", "hourly"].some((mode) => rooms.filter((category) => category.stayModes.some((stay) => stay === mode)).length > 1))
      ctx.addIssue({ code: "custom", path: [treatment], message: "Match the seller registration and provide one room rule per covered stay type." });
  }
});
export const fields = {
  globalGstEnabled: z.boolean(),
  globalGstRules: gstRulesSchema,
  commissionEnabled: z.boolean(),
  sellerTaxIdentity: sellerTaxIdentitySchema,
  hotelGstEnabled: z.boolean(),
  duesEnforcementEnabled: z.boolean(),
  paymentPolicyEnabled: z.boolean(),
  settlementChargesEnabled: z.boolean(),
  settlementCharges: settlementChargesSchema,
  statutoryRules: statutoryRulesSchema,
  taxTemplate: taxRuleSchema,
  commissionBasisPoints: z.number().int("Use no more than two decimal places.").min(0, "Commission must be between 0% and 100%.").max(10_000, "Commission must be between 0% and 100%."),
  commissionBasis: z.enum(["rooms", "rooms_and_extras"]),
  eligibleExtraCategories: z.array(z.enum(offeringCategories)).min(1, "Select at least one extra category.").max(offeringCategories.length).refine(v => new Set(v).size === v.length, "Select each category only once."),
  marketplaceCommission: z.boolean(),
  directCommission: z.boolean(),
  walkInCommission: z.boolean(),
  guestPaymentOptions: z.array(z.enum(["full_online", "partial_advance", "at_hotel"])).min(1, "Select at least one guest payment option.").max(3).refine(v => new Set(v).size === v.length, "Select each payment option only once."),
  advance: z.discriminatedUnion("type", [
    z.object({ type: z.literal("fixed"), amountPaise: money.min(1, "Fixed advance must be at least ₹0.01.") }).strict(),
    z.object({ type: z.literal("percentage"), basisPoints: z.number().int("Use no more than two decimal places.").min(100, "Advance percentage must be between 1% and 100%.").max(10_000, "Advance percentage must be between 1% and 100%.") }).strict(),
  ]),
  payoutDelayDays: days,
  payoutCycle: z.enum(["daily", "weekly"]),
  payoutWeekday: z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]),
  minimumPayoutPaise: money,
  duesLimit: z.discriminatedUnion("type", [
    z.object({ type: z.literal("unlimited") }).strict(),
    z.object({ type: z.literal("limited"), amountPaise: money }).strict(),
  ]),
  duesWarningPaise: money,
  duesGraceDays: days,
};
export const policySchema = z.object(fields).partial().strict();
export type Policy = z.infer<typeof policySchema>;
export type Field = keyof Policy;
/** Boolean terms can be unset, explicitly on, or explicitly off. */
export const booleanFields = new Set<Field>([
  "globalGstEnabled",
  "commissionEnabled",
  "hotelGstEnabled",
  "duesEnforcementEnabled",
  "paymentPolicyEnabled",
  "settlementChargesEnabled",
  "marketplaceCommission",
  "directCommission",
  "walkInCommission",
]);
/** Hotel overrides that can inherit a global value when unset. */
export const hotelInheritedBooleanFields = new Set<Field>([
  "commissionEnabled",
  "marketplaceCommission",
  "directCommission",
  "walkInCommission",
  "settlementChargesEnabled",
]);
/** Hotel-only switches that never inherit a global value. */
export const hotelStandaloneBooleanFields = new Set<Field>([
  "duesEnforcementEnabled",
  "paymentPolicyEnabled",
]);
export const isBooleanField = (key: Field) => booleanFields.has(key);
export type ApplicabilityMode = "switch" | "inherit" | null;
/**
 * Picks the safest control for an applicability term:
 * - inherited hotel terms need three states: use global / on / off
 * - standalone global and hotel terms can use a configured switch
 * - complex or custom boolean fields keep their dedicated editor
 */
export function applicabilityMode(key: Field, propertyId: string | null | undefined): ApplicabilityMode {
  if (!isBooleanField(key) || key === "globalGstEnabled" || key === "hotelGstEnabled") return null;
  if (!propertyId) return key === "duesEnforcementEnabled" || key === "paymentPolicyEnabled" ? null : "switch";
  if (hotelInheritedBooleanFields.has(key)) return "inherit";
  if (hotelStandaloneBooleanFields.has(key)) return "switch";
  return null;
}
export const commercialFields = {
  commission: ["commissionEnabled", "commissionBasisPoints", "commissionBasis", "eligibleExtraCategories", "marketplaceCommission", "directCommission", "walkInCommission"],
  taxes: ["globalGstEnabled", "globalGstRules", "hotelGstEnabled", "taxTemplate", "sellerTaxIdentity"],
  settlement: ["settlementChargesEnabled", "settlementCharges", "statutoryRules"],
} satisfies Record<string, Field[]>;
export type CommercialSection = keyof typeof commercialFields;
export const fieldNames = Object.keys(fields) as Field[];
export const saveSchema = z.object({
  changes: policySchema,
  remove: z.array(z.enum(fieldNames as [Field, ...Field[]])).max(fieldNames.length),
  expectedRevision: z.number().int().nonnegative(),
  expectedGlobalRevision: z.number().int().nonnegative(),
  requestId: z.uuid(),
  publishImmediately: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500),
}).strict().superRefine((v, ctx) => {
  if (v.remove.some(key => key in v.changes)) ctx.addIssue({ code: "custom", path: ["remove"], message: "A setting cannot be changed and removed together." });
});
export type SaveInput = z.infer<typeof saveSchema>;
export function applyChanges(previous: Policy, input: Pick<SaveInput, "changes" | "remove">): Policy {
  const next = { ...previous, ...input.changes };
  for (const key of input.remove) delete next[key];
  return policySchema.parse(next);
}
export type FinancePolicyContext = {
  approvedPartner: boolean;
  seller?: SellerTaxIdentity | null;
};
export function resolvePolicy(global: Policy, overrides: Policy = {}, context?: FinancePolicyContext) {
  const merged: Policy = { ...global, ...overrides };
  // Hotel activation and approved tax treatment never inherit from global defaults.
  for (const key of ["hotelGstEnabled", "duesEnforcementEnabled", "paymentPolicyEnabled", "settlementChargesEnabled", "statutoryRules", "taxTemplate"] as const) {
    delete merged[key];
    if (overrides[key] !== undefined) Object.assign(merged, { [key]: overrides[key] });
  }
  if (context?.approvedPartner) {
    if (overrides.settlementChargesEnabled === undefined && global.settlementChargesEnabled !== undefined)
      merged.settlementChargesEnabled = global.settlementChargesEnabled;
    if (overrides.statutoryRules === undefined && merged.settlementChargesEnabled && global.statutoryRules)
      merged.statutoryRules = global.statutoryRules;
  }
  const eligibleForGlobalGst = context?.approvedPartner === true && global.globalGstEnabled === true &&
    overrides.hotelGstEnabled === undefined;
  const treatment = context?.seller?.registration;
  const rule = eligibleForGlobalGst && treatment ? global.globalGstRules?.[treatment] : undefined;
  const followingGst = rule !== undefined;
  const gstReview = eligibleForGlobalGst && !rule
    ? treatment ? "Add a global rule for this seller registration." : "Verify the hotel's seller registration in Finance settings."
    : null;
  if (rule) {
    merged.hotelGstEnabled = true;
    merged.taxTemplate = { ...rule, unclassifiedAddOnsUntaxed: true };
  }
  const effective = { ...merged };
  delete effective.sellerTaxIdentity;
  delete effective.globalGstRules;
  delete effective.globalGstEnabled;
  const commissionOff = overrides.commissionEnabled === false ||
    (context && overrides.commissionEnabled === undefined && global.commissionEnabled !== undefined &&
      (!context.approvedPartner || !global.commissionEnabled));
  if (commissionOff) {
    effective.marketplaceCommission = false;
    effective.directCommission = false;
    effective.walkInCommission = false;
  }
  if (!merged.guestPaymentOptions?.includes("partial_advance")) delete effective.advance;
  if (merged.payoutCycle !== "weekly") delete effective.payoutWeekday;
  if (merged.commissionBasis !== "rooms_and_extras") delete effective.eligibleExtraCategories;
  return {
    effective,
    values: merged,
    provenance: Object.fromEntries(fieldNames.map(key => [key, followingGst && (key === "taxTemplate" || key === "hotelGstEnabled") ? "inherited" : key in overrides ? "overridden" : key in merged && key in global ? "inherited" : "unconfigured"])) as Record<Field, "overridden" | "inherited" | "unconfigured">,
    followingGst,
    gstReview,
  };
}
/** Validate the combined policy, while allowing independent terms to remain unset. */
export function policyErrors(policy: Policy): string[] {
  const errors: string[] = [];
  if (policy.globalGstEnabled && !Object.keys(policy.globalGstRules ?? {}).length) errors.push("Publish at least one seller GST rule before turning on global GST.");
  if (policy.commissionEnabled && policy.commissionBasisPoints === undefined) errors.push("Enter the commission percentage before turning on commission.");
  if (policy.hotelGstEnabled && !policy.taxTemplate) errors.push("Save an approved GST rule before activating hotel GST.");
  if (policy.duesEnforcementEnabled && (policy.duesLimit?.type !== "limited" || policy.duesGraceDays === undefined)) errors.push("Configure a finite dues limit and grace period before activating enforcement.");
  if (policy.settlementChargesEnabled && !policy.settlementCharges) errors.push("Configure the settlement charge rules before turning them on.");
  if (policy.paymentPolicyEnabled && !policy.guestPaymentOptions?.length) errors.push("Select permitted guest payment options before activation.");
  if (policy.guestPaymentOptions?.includes("partial_advance") && !policy.advance) errors.push("Partial advance requires a fixed amount or percentage advance.");
  if (policy.payoutCycle === "weekly" && !policy.payoutWeekday) errors.push("Select a payout weekday for the weekly cycle.");
  if (policy.commissionBasis === "rooms_and_extras" && !policy.eligibleExtraCategories?.length) errors.push("Select at least one eligible extra category.");
  if (policy.duesLimit?.type === "limited" && policy.duesWarningPaise !== undefined && policy.duesWarningPaise > policy.duesLimit.amountPaise) errors.push("Dues warning threshold cannot exceed the dues limit.");
  return errors;
}
/** Fixed advances cannot exceed the guest's outstanding amount. */
export function cappedFixedAdvance(amountPaise: number, outstandingPaise: number) {
  return Math.min(amountPaise, Math.max(0, outstandingPaise));
}
export function canonical(value: unknown): string {
  if (value === undefined) return JSON.stringify("__unset__");
  if (Array.isArray(value)) return JSON.stringify(value.map(v => JSON.parse(canonical(v))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  if (value && typeof value === "object") return JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, JSON.parse(canonical(v))])));
  return JSON.stringify(value);
}
export type Workspace = ReturnType<typeof resolvePolicy> & {
  timezone?: string;
  localUpdatedAt?: string;
  globalUpdatedAt?: string;
  commercialTerms?: Record<CommercialSection, { source: "hotel" | "global"; publishedAt?: string }>;
  taxIdentity?: SellerTaxIdentity;
  stored: Policy; global: Policy; revision: number; globalRevision: number; propertyId: string | null;
};
