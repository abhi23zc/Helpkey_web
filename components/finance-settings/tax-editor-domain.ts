import { localParts, resolveLocal } from "@/lib/booking/domain";
import { canonical } from "@/lib/finance-settings/domain";
import type { TaxRule } from "@/lib/finance-settings/taxes";

export function taxVersion() {
  return `gst-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
}
export function reviseTaxRule(
  rule: TaxRule,
  patch: Partial<TaxRule>,
  savedVersion?: string,
): TaxRule {
  const next = { ...rule, ...patch };
  if (canonical(next) === canonical(rule)) return rule;
  return {
    ...next,
    version:
      !rule.version || rule.version === savedVersion
        ? taxVersion()
        : rule.version,
  };
}
export function taxLocalDate(value: string | null, timezone: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  const local = localParts(Date.parse(value), timezone);
  return `${local.date}T${local.time}`;
}
export function taxDateInstant(value: string, timezone: string) {
  if (!value) return "";
  const [date, time] = value.split("T");
  return new Date(resolveLocal(date, time, timezone)).toISOString();
}
export function nextTaxCategoryId(rule: TaxRule, kind: "room" | "add_on") {
  const base = kind === "room" ? "rooms" : "add_ons";
  let id = base,
    suffix = 2;
  while (rule.categories.some((category) => category.id === id))
    id = `${base}_${suffix++}`;
  return id;
}
