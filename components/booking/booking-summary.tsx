"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  BedDouble,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Lock,
} from "lucide-react";
import type { CheckoutDisplay } from "@/lib/booking/checkout";
import { formatMoney } from "@/lib/customer/offer";
import { getOfferingImageUrl } from "@/lib/stay/imagery";
import { PublicMediaImage } from "@/components/shared/public-media-image";
import type { CheckoutStep } from "./checkout-journey";
import {
  formatClock12h,
  formatDurationStayLabel,
  resolveCancellationDisplay,
  shortCheckoutDate,
  type CheckoutQuote,
} from "./checkout-types";
import { PriceBreakdown } from "./price-breakdown";

export function BookingSummary({
  display,
  quote,
  busy,
  appUserReady,
  guestCount,
  updating,
  onSubmit,
  quoteError,
  onRetry,
  actionLabel,
  actionBlocked,
  selectedCount,
  unlistedCount = 0,
  step,
  onSkipExtras,
}: {
  display: CheckoutDisplay | null;
  quote: CheckoutQuote | null;
  busy: boolean;
  appUserReady: boolean;
  guestCount: number;
  updating: boolean;
  onSubmit: () => void;
  quoteError: string;
  onRetry: () => void;
  actionLabel?: string;
  actionBlocked: boolean;
  selectedCount: number;
  unlistedCount?: number;
  step?: CheckoutStep;
  onSkipExtras?: () => void;
}) {
  const [mobileBreakdownOpen, setMobileBreakdownOpen] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobileBreakdownOpen(false);
  }, [step]);

  const cta =
    actionLabel ??
    (!appUserReady
      ? "Sign in to confirm"
      : quote?.ratePlan.paymentMode === "pay_at_property"
        ? "Confirm & pay at property"
        : `Pay ${formatMoney(quote?.payableNowPaise ?? 0, quote?.currency)} & confirm`);

  const disabled = busy || !quote || updating || actionBlocked;
  const buttonText = busy
    ? "Securing reservation…"
    : !quote && !quoteError
      ? "Loading price…"
      : updating
        ? "Updating your stay…"
        : quoteError
          ? "Refresh price to continue"
          : cta;

  const isHourly = (quote?.bookingMode ?? display?.bookingMode) === "hourly";
  const stayNights = quote?.nights ?? display?.nights ?? 1;
  const durationMinutes = quote?.durationMinutes ?? display?.durationMinutes ?? 180;
  const checkIn = quote?.checkIn ?? display?.checkIn ?? "";
  const checkOut = quote?.checkOut ?? display?.checkOut ?? "";
  const arrivalTime = quote?.arrivalTime ?? display?.arrivalTime ?? "";
  const departureTime = quote?.departureTime ?? display?.departureTime ?? "";

  const stayScheduleLine = checkIn
    ? isHourly
      ? checkOut && checkOut !== checkIn
        ? `${shortCheckoutDate(checkIn)} ${formatClock12h(arrivalTime)}–${shortCheckoutDate(checkOut)} ${formatClock12h(departureTime)} · ${formatDurationStayLabel(durationMinutes)}`
        : `${shortCheckoutDate(checkIn)} · ${formatClock12h(arrivalTime)}${departureTime ? `–${formatClock12h(departureTime)}` : ""} · ${formatDurationStayLabel(durationMinutes)}`
      : `${shortCheckoutDate(checkIn)} (${formatClock12h(arrivalTime)})–${shortCheckoutDate(checkOut)} (${formatClock12h(departureTime)}) · ${stayNights} ${stayNights === 1 ? "night" : "nights"}`
    : "";

  const policyInfo = quote
    ? resolveCancellationDisplay(
        quote.cancellationPolicy,
        quote.currency,
        quote.startAt,
        quote.timezone,
      )
    : null;

  const hasExtras = selectedCount > 0 || unlistedCount > 0;

  return (
    <>
      <aside
        aria-label="Booking summary"
        className="hidden self-start lg:sticky lg:top-24 lg:col-span-4 lg:block"
      >
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
          {/* 1. Hotel Header */}
          <div className="flex items-center gap-3.5 border-b border-slate-100 p-5">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100">
              {display?.propertyCoverImageUrl ? (
                <PublicMediaImage
                  src={display.propertyCoverImageUrl}
                  alt=""
                  sizes="64px"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="grid h-full w-full place-items-center text-slate-400">
                  <BedDouble className="h-6 w-6" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold leading-snug text-[#000615]">
                {display?.propertyName ?? "Your hotel"}
              </h2>
              <p className="mt-0.5 truncate text-xs text-slate-600">
                {display?.roomType.name ?? "Room"}
                {display?.propertyCity ? ` · ${display.propertyCity}` : ""}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {stayScheduleLine ? `${stayScheduleLine} · ` : ""}
                {guestCount} {guestCount === 1 ? "guest" : "guests"}
              </p>
            </div>
          </div>

          {/* 2. Visual Selected Extras (Collapsed to count on Step 3 to avoid left/right duplication) */}
          {quote && Boolean(quote.customizations.length) && step !== "review" && (
            <div className="border-b border-slate-100 p-5">
              <h3 className="mb-3 text-sm font-bold text-[#000615]">
                Your selected extras
              </h3>
              <div className="space-y-3">
                {quote.customizations.map((r) => {
                  const isApproval =
                    r.settlement === "pending_hotel" || r.priceOnRequest;
                  return (
                    <div key={r.id} className="flex items-center gap-3">
                      <img
                        src={getOfferingImageUrl(r)}
                        alt={r.name}
                        className="h-11 w-11 shrink-0 rounded-lg bg-slate-100 object-cover"
                        loading="lazy"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[#000615]">
                          {r.name}
                          {r.variantName ? ` · ${r.variantName}` : ""} ×{" "}
                          {r.quantity}
                        </p>
                        <span
                          className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            isApproval
                              ? "bg-amber-50 text-amber-800"
                              : "border border-[#e8d9b5] bg-[#fbf7ee] text-[#785d1c]"
                          }`}
                        >
                          {isApproval ? (
                            <>
                              <Clock className="h-2.5 w-2.5" />
                              Awaiting hotel confirmation
                            </>
                          ) : (
                            <>
                              <Check className="h-2.5 w-2.5" />
                              Confirmed
                            </>
                          )}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-[#000615]">
                        {r.source === "unlisted" || r.priceOnRequest
                          ? "Quote"
                          : r.totalPaise
                            ? formatMoney(r.totalPaise, quote.currency)
                            : "Free"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Price Breakdown */}
          <div className="p-5">
            <h3 className="mb-3 text-sm font-bold text-[#000615]">
              Your booking summary
            </h3>

            {quote ? (
              <div className="space-y-2.5 text-xs text-slate-600 sm:text-sm">
                <div className="flex justify-between gap-3">
                  <span>Room charges</span>
                  <span className="font-semibold text-[#000615]">
                    {formatMoney(quote.subtotalPaise, quote.currency)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span>Room GST</span>
                  <span className="font-semibold text-[#000615]">
                    {formatMoney(quote.taxPaise, quote.currency)}
                  </span>
                </div>
                {Boolean(quote.extrasTotalPaise) && (
                  <div className="flex justify-between gap-3">
                    <span>Confirmed extras</span>
                    <span className="font-semibold text-[#000615]">
                      {formatMoney(quote.extrasTotalPaise, quote.currency)}
                    </span>
                  </div>
                )}
                {quote.customizations.some(
                  (r) => r.settlement === "pending_hotel" || r.priceOnRequest,
                ) && (
                  <div className="flex justify-between gap-3 text-xs text-amber-800">
                    <span>
                      Pending requests (
                      {
                        quote.customizations.filter(
                          (r) =>
                            r.settlement === "pending_hotel" ||
                            r.priceOnRequest,
                        ).length
                      }
                      )
                    </span>
                    <span className="font-semibold">Not billed now</span>
                  </div>
                )}
                {quote.customerFeePaise > 0 && (
                  <div className="flex justify-between gap-3">
                    <span>Helpkey service fee</span>
                    <span>
                      {formatMoney(quote.customerFeePaise, quote.currency)}
                    </span>
                  </div>
                )}

                <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-[#fbf7ee] px-4 py-3 font-bold text-[#000615]">
                  <div>
                    <span className="block text-sm">Booking total</span>
                    <span className="block text-[10px] font-medium text-slate-700">
                      Includes all taxes &amp; fees
                    </span>
                  </div>
                  <span className="text-lg">
                    {formatMoney(quote.totalPaise, quote.currency)}
                  </span>
                </div>

                {quote.balanceDuePaise > 0 && (
                  <div className="space-y-1.5 pt-1 text-xs">
                    <div className="flex justify-between font-semibold text-[#000615]">
                      <span>Pay now</span>
                      <span>
                        {formatMoney(quote.payableNowPaise, quote.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>Pay at property</span>
                      <span className="font-semibold text-[#000615]">
                        {formatMoney(quote.balanceDuePaise, quote.currency)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div role="status" className="space-y-2.5" aria-label="Preparing your price">
                <div className="flex justify-between">
                  <span className="h-3.5 w-24 animate-pulse rounded bg-slate-200" />
                  <span className="h-3.5 w-14 animate-pulse rounded bg-slate-200" />
                </div>
                <div className="flex justify-between">
                  <span className="h-3.5 w-20 animate-pulse rounded bg-slate-200" />
                  <span className="h-3.5 w-12 animate-pulse rounded bg-slate-200" />
                </div>
                <div className="h-11 w-full animate-pulse rounded-xl bg-[#fbf7ee]" />
              </div>
            )}

            {policyInfo && (
              <details className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
                <summary className="min-h-8 cursor-pointer py-1 font-medium text-[#000615]">
                  {policyInfo.title}
                </summary>
                <p className="mt-1 leading-5">{policyInfo.text}</p>
              </details>
            )}

            {quoteError && (
              <div
                role="alert"
                className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"
              >
                {quoteError}
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1 block min-h-8 font-semibold underline"
                >
                  Refresh price
                </button>
              </div>
            )}

            {/* Primary Action CTA */}
            <button
              type="button"
              disabled={disabled}
              onClick={onSubmit}
              className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#000615] px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              <span>{buttonText}</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>

            {step === "review" && quote?.ratePlan.paymentMode !== "pay_at_property" && (
              <p className="mt-2 text-center text-[11px] font-medium text-slate-500">
                UPI · Cards · Netbanking · Wallets via Razorpay
              </p>
            )}

            {/* Secondary Exit Link (Continue without extras) */}
            {step === "extras" && onSkipExtras && !hasExtras && (
              <button
                type="button"
                onClick={onSkipExtras}
                className="mt-2.5 w-full py-1 text-center text-xs font-semibold text-slate-600 underline transition hover:text-[#000615]"
              >
                Continue without extras
              </button>
            )}

            <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
              <Lock className="h-3 w-3" />
              Secure booking · Your details are safe with Helpkey.
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Bottom Fixed Bar + Breakdown Drawer */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white shadow-lg lg:hidden">
        {mobileBreakdownOpen && quote && (
          <div className="mx-auto max-w-2xl border-b border-slate-100 bg-slate-50/70 px-4 py-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Price breakdown
              </p>
              <button
                type="button"
                onClick={() => setMobileBreakdownOpen(false)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#000615]"
              >
                Hide
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
            <PriceBreakdown quote={quote} />
            {policyInfo && (
              <p className="mt-3 border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-500">
                <strong className="text-[#000615]">{policyInfo.title}:</strong>{" "}
                {policyInfo.text}
              </p>
            )}
          </div>
        )}
        <div className="px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-medium text-slate-500">
                {quote?.balanceDuePaise ? "Pay now" : "Booking total"}
                {selectedCount
                  ? ` · ${selectedCount} ${selectedCount === 1 ? "addition" : "additions"}`
                  : ""}
              </p>
              <div className="flex items-center gap-2">
                <p className="text-lg font-extrabold text-[#000615]">
                  {formatMoney(quote?.payableNowPaise ?? 0, quote?.currency)}
                </p>
                {quote && (
                  <button
                    type="button"
                    aria-expanded={mobileBreakdownOpen}
                    onClick={() => setMobileBreakdownOpen((open) => !open)}
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#785d1c] underline hover:bg-[#fbf7ee]"
                  >
                    Details
                    {mobileBreakdownOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronUp className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
              </div>
              {quote && quote.balanceDuePaise > 0 && (
                <p className="text-[10px] text-slate-500">
                  {formatMoney(quote.balanceDuePaise, quote.currency)} at
                  property
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={onSubmit}
              className="flex min-h-12 max-w-[65%] items-center justify-center gap-1.5 rounded-xl bg-[#000615] px-4 py-3 text-xs font-semibold text-white disabled:opacity-50"
            >
              <span>{buttonText}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
