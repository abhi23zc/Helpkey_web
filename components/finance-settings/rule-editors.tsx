"use client";
import type { Policy } from "@/lib/finance-settings/domain";
import { calculateSettlementCharges, sources, type SettlementCharges } from "@/lib/finance-settings/calculations";

const field = "min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
const money = (n: number) => `₹${(n / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const names = { commissionTax: "Commission tax", gatewayFees: "Gateway fees", other: "Other adjustments" };
const bases = { commission: "Calculated commission", eligible_pre_tax: "Eligible booking charges before tax", online_collections: "Verified online collections" };
export function CommercialRuleEditor({ value, onChange }: { value: Policy["settlementCharges"]; onChange: (v: unknown) => void }) {
  const rules: SettlementCharges = value ?? Object.fromEntries(Object.keys(names).map(key => [key, {
    version: "", sources: [...sources], calculation: { type: "manual_review" }, refundTreatment: "manual_review",
  }])) as SettlementCharges;
  function update(key: keyof SettlementCharges, patch: Partial<SettlementCharges[typeof key]>) { onChange({ ...rules, [key]: { ...rules[key], ...patch } }); }
  return <div className="space-y-5">{(Object.keys(names) as (keyof SettlementCharges)[]).map(key => {
    const r = rules[key], c = r.calculation;
    let preview = "Needs your review";
    try { const previewRules = Object.fromEntries((Object.keys(names) as (keyof SettlementCharges)[]).map(name => [name, name === key ? { ...r, version: r.version || "preview" } : { version: "preview", sources: [...sources], calculation: { type: "not_applicable" }, refundTreatment: "retain" }])) as SettlementCharges;
      const result = calculateSettlementCharges(previewRules, { source: "marketplace", commission: 10000, eligible_pre_tax: 100000, online_collections: 100000, refundedOnlinePaise: 0 })[key]; preview = result.status === "amount" ? `${money(result.amountPaise!)} on a ₹1,000 booking, ₹100 commission and ₹1,000 online payment` : result.status === "not_applicable" ? "Does not apply" : result.reason; } catch { /* Incomplete drafts are validated on save. */ }
    return <fieldset className="space-y-3 rounded-xl border border-slate-200 p-4" key={key}><legend className="px-1 font-semibold">{names[key]}</legend>
      <label className="block text-sm">Rule version<input className={field} value={r.version} maxLength={100} onChange={e => update(key, { version: e.target.value })} /></label>
      <label className="block text-sm">Calculation<select aria-label="Calculation" className={field} value={c.type} onChange={e => {
        const type = e.target.value;
        update(key, { calculation: type === "fixed" ? { type, amountPaise: 0 } : type === "percentage" ? { type, basisPoints: 0, base: key === "commissionTax" ? "commission" : key === "gatewayFees" ? "online_collections" : "eligible_pre_tax" } : { type: type as "not_applicable" | "manual_review" } });
      }}><option value="not_applicable">Does not apply</option><option value="fixed">Fixed amount</option><option value="percentage">Percentage</option><option value="manual_review">Needs your review</option></select></label>
      {(c.type === "fixed" || c.type === "percentage") && <label className="block text-sm">{c.type === "fixed" ? "Amount (₹)" : "Rate (%)"}<input className={field} type="number" min={0} max={c.type === "fixed" ? 10000000 : 100} step="0.01" value={(c.type === "fixed" ? c.amountPaise : c.basisPoints) / 100} onChange={e => update(key, { calculation: c.type === "fixed" ? { ...c, amountPaise: Math.round(Number(e.target.value) * 100) } : { ...c, basisPoints: Math.round(Number(e.target.value) * 100) } })} /></label>}
      {c.type === "percentage" && <label className="block text-sm">Calculation base<select aria-label="Calculation base" className={field} value={c.base} onChange={e => update(key, { calculation: { ...c, base: e.target.value as keyof typeof bases } })}>{Object.entries(bases).filter(([base]) => key === "commissionTax" ? base === "commission" : key === "gatewayFees" ? base === "online_collections" : true).map(([base, label]) => <option key={base} value={base}>{label}</option>)}</select></label>}
      <fieldset><legend className="text-sm">Applies to</legend><div className="flex flex-wrap gap-4">{sources.map(source => <label className="flex min-h-11 items-center gap-2 text-sm" key={source}><input type="checkbox" checked={r.sources.includes(source)} onChange={e => update(key, { sources: e.target.checked ? [...r.sources, source] : r.sources.filter(s => s !== source) })} />{source === "direct" ? "Hotel-created" : source === "walk_in" ? "Walk-ins" : "Marketplace"}</label>)}</div></fieldset>
      <label className="block text-sm">Refund treatment<select aria-label="Refund treatment" className={field} value={r.refundTreatment} onChange={e => update(key, { refundTreatment: e.target.value as typeof r.refundTreatment })}><option value="retain">Retain saved charge</option>{key === "gatewayFees" && <option value="proportional">Reduce with verified online refunds</option>}<option value="manual_review">Needs your review</option></select></label>
      <p className="rounded-lg bg-slate-50 p-3 text-sm" aria-live="polite">Example: {preview}</p>
      {key === "gatewayFees" && <p className="text-xs text-slate-600">Recovered from hotel settlement. A fixed fee applies once when a verified online collection exists. Pay-at-hotel with no online collection: does not apply.</p>}
    </fieldset>;
  })}</div>;
}
export function StatutoryRuleEditor({ value, onChange }: { value: Policy["statutoryRules"]; onChange: (v: unknown) => void }) {
  const rules: NonNullable<Policy["statutoryRules"]> = value ?? {
    approvalReference: "", sources: { marketplace: { tcs: "manual_review", tds: "manual_review" }, direct: { tcs: "manual_review", tds: "manual_review" }, walk_in: { tcs: "manual_review", tds: "manual_review" } },
  };
  return <div className="space-y-4"><label className="block text-sm">Accountant approval reference<input className={field} maxLength={200} value={rules.approvalReference} onChange={e => onChange({ ...rules, approvalReference: e.target.value })} /></label>{sources.map(source => <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3" key={source}><legend className="px-1 text-sm font-semibold">{source === "marketplace" ? "Marketplace" : source === "direct" ? "Hotel-created" : "Walk-ins"}</legend>{(["tcs", "tds"] as const).map(key => <label className="block text-sm" key={key}>{key.toUpperCase()}<select className={field} value={rules.sources[source][key]} onChange={e => onChange({ ...rules, sources: { ...rules.sources, [source]: { ...rules.sources[source], [key]: e.target.value } } })}><option value="manual_review">Manually confirm for each booking</option><option value="not_applicable">Does not apply (accountant confirmed)</option></select></label>)}</fieldset>)}<p className="text-xs text-slate-600">Independent hotel rules. Global changes never update these decisions.</p></div>;
}
