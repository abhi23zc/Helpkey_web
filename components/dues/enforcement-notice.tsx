import type { readDues } from "@/lib/dues/service";
type Enforcement = Awaited<ReturnType<typeof readDues>>["enforcement"];
const money = (n: number | null | undefined) => n == null ? "Not configured" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n / 100);
export function EnforcementNotice({ enforcement, totalOutstandingPaise }: { enforcement?: Enforcement; totalOutstandingPaise: number }) {
  if (!enforcement || enforcement.level === "inactive") return null;
  return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-slate-700" role="status">
    <p className="font-semibold">Total outstanding dues: {money(totalOutstandingPaise)}</p>
    <p className="mt-1">Dues counted toward limit: {money(enforcement.balance?.countedPaise ?? 0)} · Limit: {enforcement.limit?.type === "limited" ? money(enforcement.limit.amountPaise) : "No limit"} · Warning level: {money(enforcement.warningPaise)}</p>
    <p className="mt-1 font-semibold">{enforcement.level === "paused" ? "New marketplace bookings paused" : enforcement.level === "prepaid_only" ? "Fully prepaid marketplace bookings only during grace period" : enforcement.level === "warning" ? "Dues warning threshold reached" : "Within limit"}</p>
    <p className="mt-1">{enforcement.action ?? "Older bookings remain payable and are excluded from enforcement."} Unverified payment reports do not change access.</p>
  </div>;
}
