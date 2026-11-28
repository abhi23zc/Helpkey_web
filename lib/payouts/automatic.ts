import type { Policy } from "../finance-settings/domain";
import { calculateSettlementCharges, type ChargeFacts } from "../finance-settings/calculations";
import { unknownDeductions, type Deductions } from "./deductions";

/** Only saved agreement terms may determine deductions for a confirmed booking. */
export function automaticDeductions(policy: Policy, facts: ChargeFacts): Deductions | null {
  if (!policy.settlementChargesEnabled) return null;
  const items = unknownDeductions();
  items.statutory = { status: "not_applicable", reason: "TCS and TDS recorded separately." };
  items.tcs = { status: "unknown" };
  items.tds = { status: "unknown" };
  if (policy.settlementCharges) {
    const results = calculateSettlementCharges(policy.settlementCharges, facts);
    for (const key of ["commissionTax", "gatewayFees", "other"] as const) {
      const r = results[key];
      items[key] = r.status === "unknown" ? { status: "unknown", reason: `${r.reason} Rule ${r.ruleVersion}.` } : r.status === "amount" ?
        { status: "amount", amountPaise: r.amountPaise!, reason: `${r.reason} Rule ${r.ruleVersion}.`, reference: `Rule ${r.ruleVersion}` } :
        { status: "not_applicable", reason: `${r.reason} Rule ${r.ruleVersion}.`, reference: `Rule ${r.ruleVersion}` };
    }
  }
  const statutory = policy.statutoryRules;
  if (statutory) for (const key of ["tcs", "tds"] as const) {
    if (statutory.sources[facts.source][key] === "not_applicable") items[key] = {
      status: "not_applicable", reason: "Does not apply: accountant-confirmed hotel and booking source rule.", reference: statutory.approvalReference,
    };
  }
  return items;
}

export function deductionsForEvidence(
  agreement: import("../booking-finance/domain").Agreement | null,
  commission: number | null,
  effects: Pick<import("../accounting/domain").Effect, "type" | "lines">[],
  supplementalPreTax: number | null,
) {
  if (!agreement?.terms.effective.settlementChargesEnabled || agreement.source === "unknown") return null;
  const active = agreement.activeAccommodationAgreement ?? agreement;
  const charges = active.charges.filter(c => c.kind === "room" || c.kind === "extra");
  const eligiblePreTax = supplementalPreTax !== null && charges.length && charges.every(c => c.owner === "hotel" && c.preTaxPaise !== null)
    ? charges.reduce((total, charge) => total + charge.preTaxPaise!, supplementalPreTax)
    : null;
  const online = (type: string) => effects.filter(e => e.type === type).flatMap(e => e.lines)
    .filter(l => l.account === "pending_online").reduce((total, l) => total + l.creditPaise - l.debitPaise, 0);
  return automaticDeductions(agreement.terms.effective, {
    source: agreement.source,
    commission,
    eligible_pre_tax: eligiblePreTax,
    online_collections: online("capture"),
    refundedOnlinePaise: -online("online_refund"),
  });
}
