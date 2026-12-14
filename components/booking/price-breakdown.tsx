import { formatMoney } from "@/lib/customer/offer";
import type { CheckoutQuote } from "./checkout-types";

export function PriceBreakdown({ quote }: { quote: CheckoutQuote }) {
  return (
    <div className="space-y-3 text-sm text-[var(--hk-muted)]">
      <div className="flex justify-between gap-3">
        <span>Room charges</span>
        <span className="font-medium text-[var(--hk-navy)]">
          {formatMoney(quote.subtotalPaise, quote.currency)}
        </span>
      </div>
      <div className="flex justify-between gap-3">
        <span>Room GST</span>
        <span className="font-medium text-[var(--hk-navy)]">
          {formatMoney(quote.taxPaise, quote.currency)}
        </span>
      </div>
      {quote.customerFeePaise > 0 && (
        <div className="flex justify-between gap-3">
          <span>Helpkey service fee</span>
          <span>{formatMoney(quote.customerFeePaise, quote.currency)}</span>
        </div>
      )}
      {(quote.extrasTotalPaise > 0 || quote.customizations.length > 0) && (
        <div className="flex justify-between gap-3">
          <span>Stay additions</span>
          <span>
            {quote.extrasTotalPaise
              ? formatMoney(quote.extrasTotalPaise, quote.currency)
              : quote.customizations.some((r) => r.settlement === "pending_hotel")
                ? "Pending requests (not billed now)"
                : "Free"}
          </span>
        </div>
      )}
      {quote.customizations.some((r) => r.settlement === "pending_hotel") && (
        <p className="text-xs">
          Pending extras are not charged at checkout. After hotel approval,
          review and accept any final price, then pay separately from your
          booking. Free extras require no payment.
        </p>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-[var(--hk-border)] pt-4 font-bold text-[var(--hk-navy)]">
        <span>Booking total</span>
        <span className="text-xl">
          {formatMoney(quote.totalPaise, quote.currency)}
        </span>
      </div>
      <p className="text-xs">Includes all applicable taxes and charges.</p>
      {quote.balanceDuePaise > 0 && (
        <>
          <div className="flex justify-between rounded-xl bg-[var(--hk-surface-soft)] px-3 py-3 font-semibold text-[var(--hk-navy)]">
            <span>Pay now</span>
            <span>{formatMoney(quote.payableNowPaise, quote.currency)}</span>
          </div>
          <div className="flex justify-between gap-3 text-xs">
            <span>Pay at property</span>
            <span className="font-semibold text-[var(--hk-navy)]">
              {formatMoney(quote.balanceDuePaise, quote.currency)}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
