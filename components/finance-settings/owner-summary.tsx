import { ArrowDownRight, CreditCard, Percent, ShieldCheck, Wallet } from "lucide-react";
import type { Workspace } from "@/lib/finance-settings/domain";
import { displayValue } from "./fields";

const paymentLabels = {
  full_online: "Online in full",
  partial_advance: "Partial advance",
  at_hotel: "Pay at hotel",
};

export function OwnerFinanceSummary({ data }: { data: Workspace }) {
  const terms = data.effective;
  const rate = terms.commissionBasisPoints;
  const marketplaceApplies = terms.commissionEnabled !== false && terms.marketplaceCommission === true;
  const commission = terms.commissionEnabled === false || terms.marketplaceCommission === false
    ? "Does not apply"
    : marketplaceApplies && rate !== undefined
      ? displayValue("commissionBasisPoints", rate)
      : "Not configured";
  const commissionDetail = marketplaceApplies
    ? displayValue("commissionBasis", terms.commissionBasis)
    : commission === "Not configured" && rate !== undefined
      ? `${displayValue("commissionBasisPoints", rate)} saved · Marketplace applicability not set`
      : null;
  const paymentOptions = terms.guestPaymentOptions ?? [];
  const advance = paymentOptions.includes("partial_advance");
  const taxRule = terms.hotelGstEnabled ? terms.taxTemplate : undefined;
  const taxSummary = data.followingGst ? "Helpkey GST rule"
    : taxRule ? "Hotel-specific rule"
      : data.stored.hotelGstEnabled === false ? "Booking GST off"
        : "Current tax setup";
  const payoutDay = terms.payoutCycle === "weekly" && terms.payoutWeekday
    ? displayValue("payoutWeekday", terms.payoutWeekday) : null;
  const payoutConditions = [
    terms.payoutDelayDays === undefined ? null : terms.payoutDelayDays === 0
      ? "Eligible at checkout" : `Eligible ${terms.payoutDelayDays} ${terms.payoutDelayDays === 1 ? "day" : "days"} after checkout`,
    terms.minimumPayoutPaise === undefined ? null : `${displayValue("minimumPayoutPaise", terms.minimumPayoutPaise)} minimum`,
  ].filter(Boolean);

  const cards = [
    {
      id: "commission", label: "Marketplace commission", icon: Percent, value: commission,
      detail: commissionDetail,
    },
    {
      id: "payments", label: "Guest payments", icon: CreditCard,
      value: paymentOptions.length ? null : "Not configured",
      detail: terms.paymentPolicyEnabled !== true && paymentOptions.length ? "Saved options · Hotel payment policy inactive"
        : advance ? `Advance: ${displayValue("advance", terms.advance)}` : null,
    },
    {
      id: "taxes", label: "Booking GST", icon: ShieldCheck, value: taxSummary,
      detail: data.gstReview ? "Helpkey is reviewing the tax setup" : taxRule ? displayValue("taxTemplate", taxRule) : null,
    },
    {
      id: "payouts", label: "Payout terms", icon: Wallet,
      value: payoutDay ? `Weekly · ${payoutDay}` : displayValue("payoutCycle", terms.payoutCycle),
      detail: payoutConditions.join(" · "),
    },
  ];

  return (
    <nav aria-label="Finance terms at a glance" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(({ id, label, icon: Icon, value, detail }) => (
        <a key={id} href={`#finance-section-${id}`}
          className="group min-w-0 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9a6b18]">
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded-lg bg-[#f5eddc] p-1.5 text-[#795819]"><Icon aria-hidden="true" className="size-4" /></span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-[#24344a]">{label}</span>
            <ArrowDownRight className="size-3.5 shrink-0 text-slate-500 group-hover:text-[#795819]" aria-hidden="true" />
          </div>
          <div className="mt-2.5 space-y-1">
            {value ? (
              <p className={`break-words font-medium leading-snug ${id === "commission" && value.endsWith("%") ? "text-lg tabular-nums text-[#795819]" : "text-sm text-slate-700"}`}>{value}</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5" aria-label="Payment options">
                {paymentOptions.map(option => (
                  <li key={option} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium leading-4 text-slate-700">{paymentLabels[option]}</li>
                ))}
              </ul>
            )}
            {detail && <p className="break-words text-xs leading-5 text-slate-600">{detail}</p>}
          </div>
        </a>
      ))}
    </nav>
  );
}
