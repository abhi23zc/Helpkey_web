import { z } from "zod";

export const categories = [
  "commissionTax",
  "statutory",
  "tcs",
  "tds",
  "gatewayFees",
  "other",
] as const;
export const categoryLabels = {
  commissionTax: "Commission tax",
  statutory: "Historical statutory deduction",
  tcs: "TCS",
  tds: "TDS",
  gatewayFees: "Gateway fees",
  other: "Other adjustments",
};
const item = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unknown"), reason: z.string().trim().min(3).max(500).optional() }).strict(),
  z
    .object({
      status: z.literal("amount"),
      amountPaise: z.number().int().min(0).max(1_000_000_000),
      reason: z.string().trim().min(3).max(500),
      reference: z.string().trim().min(3).max(200).optional(),
    })
    .strict(),
  z
    .object({
      status: z.literal("not_applicable"),
      reason: z.string().trim().min(3).max(500),
      reference: z.string().trim().min(3).max(200).optional(),
    })
    .strict(),
]);
export const deductionsSchema = z
  .object({
    commissionTax: item,
    statutory: item,
    tcs: item.optional(),
    tds: item.optional(),
    gatewayFees: item,
    other: item,
  })
  .strict().superRefine((value, ctx) => {
    if ((value.tcs === undefined) !== (value.tds === undefined)) ctx.addIssue({ code: "custom", message: "Record both TCS and TDS separately." });
    if (value.tcs && value.statutory.status !== "not_applicable") ctx.addIssue({ code: "custom", path: ["statutory"], message: "Historical statutory deductions cannot also be recovered with separate TCS and TDS." });
    for (const key of ["tcs", "tds"] as const) {
      const entry = value[key];
      if (entry && entry.status !== "unknown" && !entry.reference) ctx.addIssue({ code: "custom", path: [key, "reference"], message: `Add a supporting reference for ${key.toUpperCase()}.` });
    }
  });
export function deductionCategories(items: { tcs?: unknown; tds?: unknown }) {
  return categories.filter(k => items.tcs !== undefined || items.tds !== undefined ? k !== "statutory" : k !== "tcs" && k !== "tds");
}
export function deductionItem(items: Deductions, key: typeof categories[number]): z.infer<typeof item> {
  return items[key] ?? (key === "tcs" || key === "tds" ? { status: "not_applicable", reason: "Not recorded separately in this historical assessment." } : { status: "unknown" });
}
export type Deductions = z.infer<typeof deductionsSchema>;
export type Assessment = {
  version: number;
  fingerprint: string;
  items: Deductions;
  actorId: string;
  assessedAt: string;
};
export const unknownDeductions = (): Deductions => ({
  commissionTax: { status: "unknown" },
  statutory: { status: "unknown" },
  gatewayFees: { status: "unknown" },
  other: { status: "unknown" },
});
export function deductionTotal(items: Deductions) {
  const parsed = deductionsSchema.parse(items);
  if ((parsed.tcs === undefined) !== (parsed.tds === undefined)) return null;
  if (parsed.tcs && parsed.statutory.status !== "not_applicable") return null;
  const applicable = deductionCategories(parsed);
  if (applicable.some((k) => deductionItem(parsed, k).status === "unknown")) return null;
  return applicable.reduce(
    (n, k) => n + (deductionItem(parsed, k).status === "amount" ? (deductionItem(parsed, k) as { amountPaise: number }).amountPaise : 0),
    0,
  );
}
