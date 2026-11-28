import { categories, deductionItem, categoryLabels, type Deductions } from "./deductions";
export type DeductionDraft = Record<
  (typeof categories)[number],
  {
    choice: "unknown" | "amount" | "zero" | "not_applicable";
    amount: string;
    reason: string;
    reference?: string;
  }
>;
export function deductionDraft(items: Deductions): DeductionDraft {
  return Object.fromEntries(
    categories.map((k) => {
      const item = deductionItem(items, k);
      return [
        k,
        {
          choice:
            item.status === "amount"
              ? item.amountPaise === 0
                ? "zero"
                : "amount"
              : item.status,
          amount:
            item.status === "amount" && item.amountPaise > 0
              ? String(item.amountPaise / 100)
              : "",
          reference: item.status === "unknown" ? "" : item.reference ?? "",
          reason: item.status === "unknown" ? "" : item.reason,
        },
      ];
    }),
  ) as DeductionDraft;
}
export function parseDeductionAmount(raw: string) {
  const value = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(value))
    throw Error(
      "Enter a valid rupee amount with up to two decimal places. Blank amounts are not zero.",
    );
  const [whole, fraction = ""] = value.split(".");
  const paise = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  if (paise > BigInt(1_000_000_000))
    throw Error("A deduction cannot exceed ₹1 crore.");
  return Number(paise);
}
export function draftDeductionTotal(draft: DeductionDraft): number | null {
  try {
    if (categories.some((k) => draft[k].choice === "unknown")) return null;
    return categories.reduce(
      (n, k) =>
        n +
        (draft[k].choice === "amount"
          ? parseDeductionAmount(draft[k].amount)
          : 0),
      0,
    );
  } catch {
    return null;
  }
}
export function assessmentFromDraft(
  draft: DeductionDraft,
  grossPaise: number,
  duesRecovery = false,
): Deductions {
  const separate = draft.tcs.choice !== "not_applicable" || draft.tcs.reason !== "Not recorded separately in this historical assessment.";
  const keys = separate ? categories.filter(k => k !== "statutory") : categories.filter(k => k !== "tcs" && k !== "tds");
  const items = Object.fromEntries(
    keys.map((k) => {
      const item = draft[k],
        reason = item.reason.trim();
      if (item.choice === "unknown")
        throw Error(`Review ${categoryLabels[k].toLowerCase()} before saving.`);
      if (reason.length < 3 || reason.length > 500)
        throw Error(
          `Add a reason of 3–500 characters for ${categoryLabels[k].toLowerCase()}.`,
        );
      if ((k === "tcs" || k === "tds") && !item.reference?.trim()) throw Error(`Add a supporting reference for ${categoryLabels[k]}.`);
      const reference = item.reference?.trim() ? { reference: item.reference.trim() } : {};
      return [
        k,
        item.choice === "not_applicable"
          ? { status: "not_applicable", reason, ...reference }
          : {
              ...reference,
              status: "amount",
              amountPaise:
                item.choice === "zero" ? 0 : parseDeductionAmount(item.amount),
              reason,
            },
      ];
    }),
  ) as Deductions;
  if (separate) items.statutory = { status: "not_applicable", reason: "TCS and TDS recorded separately." };
  const total = draftDeductionTotal(draft)!;
  if (!duesRecovery && total >= grossPaise)
    throw Error("Deductions must leave a positive hotel payment.");
  return items;
}
