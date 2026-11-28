"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  FilterX,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import type {
  ActivityKind,
  BookingSettlementRow,
  BookingStage,
  DerivedHotelSummary,
  HotelFinanceProfile,
  HotelTab,
} from "./types";
import {
  activityKindLabel,
  formatDateOnly,
  formatDateTime,
  formatInr,
  readinessMeta,
  stageMeta,
} from "./format";
import {
  AdvancedSection,
  BTN_BASE,
  BTN_GOLD,
  BTN_PRIMARY,
  EmptyState,
  INPUT_CLS,
  PrototypeDrawer,
  StatusBadge,
  ToneIcon,
} from "./shared-ui";

export function HotelOverviewTab({
  hotel,
  summary,
  onNavigateTab,
  onOpenBooking,
  onOpenReport,
}: {
  hotel: HotelFinanceProfile;
  summary: DerivedHotelSummary;
  onNavigateTab: (tab: HotelTab) => void;
  onOpenBooking: (bookingId: string) => void;
  onOpenReport: (reportId: string) => void;
}) {
  const evidenceBookings = hotel.bookings.filter(
    (b) => b.stage === "awaiting_evidence_review" || (b.issue && b.issue.code !== "STALE_PROJECTION"),
  );
  const deductionBookings = hotel.bookings.filter(
    (b) => b.stage === "awaiting_deduction_review",
  );
  const pendingReports = hotel.reports.filter(
    (r) => r.status === "awaiting_verification",
  );
  const preparedBatches = hotel.payoutBatches.filter((b) => b.status === "prepared");

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Recommended next actions */}
      <div className="space-y-4 lg:col-span-7">
        <div className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <h2 className="text-base font-bold text-[#111827]">
            Recommended next actions for {hotel.name}
          </h2>
          <p className="mt-1 text-xs text-[#5b6472]">
            Prioritized blockers and operational tasks. Balances never mix payable amounts with hotel dues.
          </p>

          <div className="mt-4 space-y-3">
            {hotel.freshness !== "fresh" && (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                    <AlertTriangle className="h-4 w-4 text-amber-700" />
                    Stale projection coverage
                  </div>
                  <p className="text-xs text-amber-900">
                    {hotel.coverageNote ?? "Some bookings are still syncing. Affected balances are excluded from verified ready payout."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab("bookings")}
                  className={BTN_BASE}
                >
                  Inspect Bookings
                </button>
              </div>
            )}

            {evidenceBookings.map((b) => (
              <div
                key={b.id}
                className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-rose-950">
                    <ShieldAlert className="h-4 w-4 text-rose-700" />
                    {b.issue?.title ?? "Evidence review required"} · {b.reference}
                  </div>
                  <p className="text-xs text-rose-900">
                    {b.issue?.detail ?? b.explanation}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab("bookings");
                    onOpenBooking(b.id);
                  }}
                  className={BTN_PRIMARY}
                >
                  Resolve evidence
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            {pendingReports.map((rep) => (
              <div
                key={rep.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#111827]">
                    <span>Owner payment report awaiting verification · {rep.reference}</span>
                    <StatusBadge tone="gold">{formatInr(rep.amountPaise)}</StatusBadge>
                  </div>
                  <p className="text-xs text-[#5b6472]">
                    {rep.matchingReceiptId
                      ? `Matches existing receipt ${rep.transactionReference}. Link or reject.`
                      : `Submitted by ${rep.actorName} (${rep.transactionReference}). Does not reduce dues until recorded.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab("dues");
                    onOpenReport(rep.id);
                  }}
                  className={BTN_PRIMARY}
                >
                  Verify report
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            {deductionBookings.length > 0 && (
              <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#111827]">
                    {deductionBookings.length} booking(s) need deduction review
                  </p>
                  <p className="text-xs text-[#5b6472]">
                    Shown amounts are before unassessed statutory/tax deductions. Complete review before payout selection.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab("payouts")}
                  className={BTN_GOLD}
                >
                  Assess deductions
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {preparedBatches.length > 0 && (
              <div className="flex flex-col gap-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#111827]">
                    {preparedBatches.length} prepared payout batch awaiting payment recording ({formatInr(summary.preparedPaise)})
                  </p>
                  <p className="text-xs text-[#5b6472]">
                    {hotel.readiness.status === "bank_changed"
                      ? "Bank details updated after preparation — acknowledgement check required."
                      : "Enter external bank/UPI transfer reference once funds are remitted."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab("payouts")}
                  className={BTN_PRIMARY}
                >
                  Record payout
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {summary.readyPaise > 0 &&
              hotel.freshness === "fresh" &&
              preparedBatches.length === 0 && (
                <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-emerald-950">
                      {summary.belowMinimumPayout
                        ? `Ready balance (${formatInr(summary.readyPaise)}) is below ${formatInr(summary.minimumPayoutPaise)} minimum payout`
                        : `${formatInr(summary.readyPaise)} verified and ready for new payout batch`}
                    </p>
                    <p className="text-xs text-emerald-900">
                      {hotel.readiness.status !== "ready"
                        ? "Verify bank details in Settings before confirming a payout batch."
                        : summary.belowMinimumPayout
                          ? "Hold until additional bookings clear or minimum policy is adjusted."
                          : `${summary.readyCount} booking(s) cleared waiting period and deductions.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab("payouts")}
                    className={BTN_PRIMARY}
                  >
                    Open Payouts
                  </button>
                </div>
              )}

            {evidenceBookings.length === 0 &&
              pendingReports.length === 0 &&
              deductionBookings.length === 0 &&
              preparedBatches.length === 0 &&
              summary.readyPaise === 0 &&
              summary.duesPaise === 0 && (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                  No open blockers or pending settlements for {hotel.name}.
                </div>
              )}
          </div>
        </div>
      </div>

      {/* Right: Balance & blocker explanation */}
      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <h3 className="text-sm font-bold text-[#111827]">
            Awaiting clearance breakdown
          </h3>
          <p className="mt-1 text-xs text-[#5b6472]">
            These stays are excluded from Ready payout until every clearance step completes.
          </p>
          <dl className="mt-4 divide-y divide-[#e6e2da] text-xs">
            <div className="flex justify-between py-2.5">
              <dt className="text-[#5b6472]">Awaiting checkout</dt>
              <dd className="font-bold tabular-nums text-[#111827]">
                {formatInr(summary.awaitingBreakdown.checkoutPaise)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#5b6472]">Waiting period ({hotel.policyValues.payoutDelayDays}d after checkout)</dt>
              <dd className="font-bold tabular-nums text-[#111827]">
                {formatInr(summary.awaitingBreakdown.waitingPaise)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#5b6472]">
                Deduction review{" "}
                <span className="font-medium text-amber-800">(before unassessed deductions)</span>
              </dt>
              <dd className="font-bold tabular-nums text-amber-900">
                {formatInr(summary.awaitingBreakdown.deductionReviewPaise)}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#5b6472]">Evidence / service-terms review</dt>
              <dd className="font-bold tabular-nums text-rose-800">
                {formatInr(summary.awaitingBreakdown.evidenceReviewPaise)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#111827]">
              Bank & business readiness
            </h3>
            <StatusBadge tone={readinessMeta(hotel.readiness.status).tone}>
              {readinessMeta(hotel.readiness.status).label}
            </StatusBadge>
          </div>
          <p className="mt-2 text-xs text-[#5b6472]">
            {hotel.readiness.legalName} · {hotel.readiness.bankName} ({hotel.readiness.accountMasked}) · Bank v{hotel.readiness.bankVersion}
          </p>
          {hotel.readiness.blockerSummary && (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {hotel.readiness.blockerSummary}
            </p>
          )}
          <button
            type="button"
            onClick={() => onNavigateTab("settings")}
            className={`${BTN_BASE} mt-3`}
          >
            Inspect readiness & settings
          </button>
        </div>
      </div>
    </div>
  );
}

export function HotelBookingsTab({
  hotel,
  selectedBookingId,
  onSelectBooking,
  onResolveServiceIssue,
  onRunReconcile,
  onJumpToPayouts,
}: {
  hotel: HotelFinanceProfile;
  selectedBookingId: string | null;
  onSelectBooking: (bookingId: string | null) => void;
  onResolveServiceIssue: (
    bookingId: string,
    category: string,
    preTaxPaise: number,
    note: string,
  ) => void;
  onRunReconcile: (bookingId: string) => void;
  onJumpToPayouts: () => void;
}) {
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<"all" | BookingStage | "issues">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 4;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hotel.bookings.filter((b) => {
      if (q) {
        const hay = `${b.reference} ${b.guestName} ${b.roomSummary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (stageFilter === "issues") {
        if (!b.issue && b.stage !== "awaiting_deduction_review" && b.stage !== "awaiting_evidence_review") {
          return false;
        }
      } else if (stageFilter !== "all" && b.stage !== stageFilter) {
        return false;
      }
      if (fromDate && b.checkoutDate < fromDate) return false;
      if (toDate && b.checkoutDate > toDate) return false;
      return true;
    });
  }, [hotel.bookings, search, stageFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Direct detail lookup independent of currently loaded page
  const activeBooking = useMemo(
    () => hotel.bookings.find((b) => b.id === selectedBookingId) ?? null,
    [hotel.bookings, selectedBookingId],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              Booking settlements ({hotel.timezone})
            </h2>
            <p className="text-xs text-[#5b6472]">
              Date filters below filter checkout records only — all-time hotel balances above stay unchanged.
            </p>
          </div>
          {(search || stageFilter !== "all" || fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStageFilter("all");
                setFromDate("");
                setToDate("");
                setPage(1);
              }}
              className={BTN_BASE}
            >
              <FilterX className="h-3.5 w-3.5" />
              Reset filters
            </button>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search booking ref or guest…"
              aria-label="Search hotel bookings"
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
          <div className="md:col-span-4">
            <select
              value={stageFilter}
              onChange={(e) => {
                setStageFilter(e.target.value as "all" | BookingStage | "issues");
                setPage(1);
              }}
              aria-label="Filter booking settlement stage"
              className={INPUT_CLS}
            >
              <option value="all">All settlement stages ({hotel.bookings.length})</option>
              <option value="issues">Needs attention / evidence / deduction review</option>
              <option value="ready_for_payment">Ready for payout</option>
              <option value="prepared_payout">Prepared · unpaid</option>
              <option value="awaiting_waiting_period">Waiting period</option>
              <option value="dues_outstanding">Hotel owes Helpkey</option>
              <option value="paid_out">Paid out</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              aria-label="Checkout from date"
              className={INPUT_CLS}
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              aria-label="Checkout to date"
              className={INPUT_CLS}
            />
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No matching booking settlements"
          description="Try resetting your stage or checkout date filters."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e2da] bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          {/* Desktop table */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e6e2da] bg-[#fbfaf7] text-xs font-semibold uppercase tracking-wide text-[#5b6472]">
                <tr>
                  <th className="px-5 py-3">Booking & guest</th>
                  <th className="px-4 py-3">Checkout</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Collections</th>
                  <th className="px-4 py-3 text-right">Commission</th>
                  <th className="px-4 py-3 text-right">Deductions</th>
                  <th className="px-4 py-3 text-right">Net settlement</th>
                  <th className="px-5 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e2da]">
                {rows.map((b) => {
                  const meta = stageMeta(b.stage);
                  return (
                    <tr key={b.id} className="hover:bg-[#faf8f3]">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-[#0a1f3c]">{b.reference}</p>
                        <p className="text-xs text-[#5b6472]">
                          {b.guestName} · {b.roomSummary}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#111827]">
                        {formatDateOnly(b.checkoutDate)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={meta.tone}
                            icon={<ToneIcon tone={meta.tone} />}
                          >
                            {meta.label}
                          </StatusBadge>
                          {b.stale && <StatusBadge tone="amber">Stale</StatusBadge>}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#111827]">
                        {b.collectedOnlinePaise > 0 && (
                          <div>Online {formatInr(b.collectedOnlinePaise)}</div>
                        )}
                        {b.collectedHotelPaise > 0 && (
                          <div>Hotel {formatInr(b.collectedHotelPaise)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs font-medium tabular-nums text-[#5b6472]">
                        {formatInr(b.commissionPaise)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs font-medium tabular-nums">
                        {b.deductionsAssessed ? (
                          formatInr(b.deductionsTotalPaise)
                        ) : (
                          <span className="font-semibold text-amber-800">
                            Not assessed
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums">
                        <span
                          className={`font-bold ${
                            b.netDirection === "dues"
                              ? "text-[#755a1a]"
                              : "text-[#111827]"
                          }`}
                        >
                          {b.netDirection === "dues" ? "Dues " : ""}
                          {formatInr(b.netAmountPaise)}
                        </span>
                        {!b.deductionsAssessed && (
                          <p className="text-[11px] font-medium text-amber-800">
                            Before deductions
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectBooking(b.id)}
                          className={BTN_BASE}
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="divide-y divide-[#e6e2da] lg:hidden">
            {rows.map((b) => {
              const meta = stageMeta(b.stage);
              return (
                <div key={b.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-[#0a1f3c]">{b.reference}</p>
                      <p className="text-xs text-[#5b6472]">
                        {b.guestName} · {formatDateOnly(b.checkoutDate)}
                      </p>
                    </div>
                    <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#5b6472]">
                      {b.netDirection === "dues" ? "Hotel owes Helpkey" : "Payable"}
                      {!b.deductionsAssessed ? " (before deductions)" : ""}
                    </span>
                    <span className="text-sm font-bold tabular-nums text-[#111827]">
                      {formatInr(b.netAmountPaise)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectBooking(b.id)}
                    className={`${BTN_BASE} w-full`}
                  >
                    Open booking settlement details
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6e2da] px-4 py-3 sm:px-5">
            <span className="text-xs text-[#5b6472]">
              Page {safePage} of {totalPages} · {filtered.length} matching bookings
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={BTN_BASE}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className={BTN_BASE}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Side panel for booking detail + service-charge review + reconciliation */}
      <BookingDetailDrawer
        booking={activeBooking}
        onClose={() => onSelectBooking(null)}
        onResolveServiceIssue={onResolveServiceIssue}
        onRunReconcile={onRunReconcile}
        onJumpToPayouts={() => {
          onSelectBooking(null);
          onJumpToPayouts();
        }}
      />
    </div>
  );
}

function BookingDetailDrawer({
  booking,
  onClose,
  onResolveServiceIssue,
  onRunReconcile,
  onJumpToPayouts,
}: {
  booking: BookingSettlementRow | null;
  onClose: () => void;
  onResolveServiceIssue: (
    bookingId: string,
    category: string,
    preTaxPaise: number,
    note: string,
  ) => void;
  onRunReconcile: (bookingId: string) => void;
  onJumpToPayouts: () => void;
}) {
  const [svcCategory, setSvcCategory] = useState("wellness");
  const [svcPreTaxInr, setSvcPreTaxInr] = useState("2400");
  const [svcReason, setSvcReason] = useState("");
  const [svcErr, setSvcErr] = useState("");

  if (!booking) return null;
  const meta = stageMeta(booking.stage);

  function submitService() {
    if (!booking) return;
    if (svcReason.trim().length < 5) {
      setSvcErr("Enter a clear reason for applying these commission terms.");
      return;
    }
    setSvcErr("");
    onResolveServiceIssue(
      booking.id,
      svcCategory,
      Math.round(Number(svcPreTaxInr || 0) * 100),
      svcReason.trim(),
    );
    setSvcReason("");
  }

  return (
    <PrototypeDrawer
      open={Boolean(booking)}
      onClose={onClose}
      title={`${booking.reference} · ${booking.guestName}`}
      subtitle={`${booking.roomSummary} · Checkout ${formatDateOnly(booking.checkoutDate)}`}
      badge={<StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>}
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5b6472]">
            {booking.netDirection === "dues"
              ? "Verified dues owed by hotel"
              : booking.deductionsAssessed
                ? "Final settlement amount"
                : "Estimated payable before unassessed deductions"}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#111827]">
            {formatInr(booking.netAmountPaise)}
          </p>
          <p className="mt-1.5 text-xs leading-5 text-[#5b6472]">
            {booking.explanation}
          </p>
        </div>

        <dl className="divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da] bg-white px-4 text-xs">
          <div className="flex justify-between py-2.5">
            <dt className="text-[#5b6472]">Collected online (Helpkey)</dt>
            <dd className="font-bold tabular-nums text-[#111827]">
              {formatInr(booking.collectedOnlinePaise)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[#5b6472]">Collected at hotel</dt>
            <dd className="font-bold tabular-nums text-[#111827]">
              {formatInr(booking.collectedHotelPaise)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[#5b6472]">Refunds recorded</dt>
            <dd className="font-bold tabular-nums text-[#111827]">
              {formatInr(booking.refundedPaise)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[#5b6472]">Helpkey commission</dt>
            <dd className="font-bold tabular-nums text-[#111827]">
              {formatInr(booking.commissionPaise)}
            </dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-[#5b6472]">Additional deductions</dt>
            <dd className="font-bold tabular-nums text-[#111827]">
              {booking.deductionsAssessed
                ? formatInr(booking.deductionsTotalPaise)
                : "Not assessed"}
            </dd>
          </div>
          {booking.eligibleAt && (
            <div className="flex justify-between py-2.5">
              <dt className="text-[#5b6472]">Waiting period end</dt>
              <dd className="font-semibold text-[#111827]">
                {formatDateOnly(booking.eligibleAt)}
              </dd>
            </div>
          )}
        </dl>

        {booking.issue?.code === "SERVICE_TERMS_MISSING" && (
          <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
              <div>
                <h3 className="text-sm font-bold text-rose-950">
                  Service-charge review · {booking.issue.title}
                </h3>
                <p className="mt-1 text-xs text-rose-900">
                  {booking.issue.detail}
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-rose-950">
                  Category
                </label>
                <select
                  value={svcCategory}
                  onChange={(e) => setSvcCategory(e.target.value)}
                  className={`${INPUT_CLS} mt-1`}
                >
                  <option value="wellness">Spa & wellness</option>
                  <option value="breakfast">Dining / breakfast</option>
                  <option value="airport_transfer">Transfer</option>
                  <option value="other_non_commissionable">Non-commissionable</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-rose-950">
                  Pre-tax value (INR)
                </label>
                <input
                  type="number"
                  value={svcPreTaxInr}
                  onChange={(e) => setSvcPreTaxInr(e.target.value)}
                  className={`${INPUT_CLS} mt-1`}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-rose-950">
                Verification note (required)
              </label>
              <input
                type="text"
                value={svcReason}
                onChange={(e) => setSvcReason(e.target.value)}
                placeholder="Confirm invoice classification…"
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
            {svcErr && (
              <p className="text-xs font-semibold text-rose-800">{svcErr}</p>
            )}
            <button type="button" onClick={submitService} className={BTN_PRIMARY}>
              Save service terms & queue recognition
            </button>
          </div>
        )}

        {booking.stage === "awaiting_deduction_review" && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-semibold text-amber-950">
              Complete deduction assessment before including this booking in a payout batch.
            </p>
            <button type="button" onClick={onJumpToPayouts} className={BTN_GOLD}>
              Go to Payouts & Assess
            </button>
          </div>
        )}

        <AdvancedSection
          title="Advanced: Journal & reconciliation diagnostics"
          summary={
            booking.reconciliationStatus === "matched"
              ? "Reconciled · Journal intact"
              : "Sync / reconcile pending"
          }
        >
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#111827]">
                Status:{" "}
                {booking.reconciliationStatus === "matched"
                  ? "Balanced against payment captures & commission rules"
                  : "Needs projection sync / reconciliation"}
              </span>
              <button
                type="button"
                onClick={() => onRunReconcile(booking.id)}
                className={BTN_BASE}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Run reconciliation check
              </button>
            </div>
            {booking.journalEntries.length === 0 ? (
              <p className="text-[#5b6472]">
                No sample journal lines loaded in this fixture.
              </p>
            ) : (
              <div className="space-y-1.5">
                {booking.journalEntries.map((j) => (
                  <div
                    key={j.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e6e2da] bg-white px-3 py-2"
                  >
                    <div>
                      <p className="font-mono text-[11px] font-semibold text-[#0a1f3c]">
                        {j.id} · {j.account} ({j.direction.toUpperCase()})
                      </p>
                      <p className="text-[11px] text-[#5b6472]">{j.memo}</p>
                    </div>
                    <span className="font-bold tabular-nums text-[#111827]">
                      {formatInr(j.amountPaise)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </AdvancedSection>
      </div>
    </PrototypeDrawer>
  );
}

export function HotelActivityTab({
  hotel,
  selectedActivityId,
  onSelectActivity,
  onOpenStatement,
}: {
  hotel: HotelFinanceProfile;
  selectedActivityId: string | null;
  onSelectActivity: (id: string | null) => void;
  onOpenStatement: (payoutBatchId: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | ActivityKind>("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hotel.activity
      .filter((a) => {
        if (kindFilter !== "all" && a.kind !== kindFilter) return false;
        if (q) {
          const hay =
            `${a.reference} ${a.title} ${a.externalRef ?? ""} ${a.allocatedBookingRefs.join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (fromDate && a.hotelDate < fromDate) return false;
        if (toDate && a.hotelDate > toDate) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  }, [hotel.activity, kindFilter, search, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const activeActivity =
    hotel.activity.find((a) => a.id === selectedActivityId) ?? null;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              Confirmed financial activity
            </h2>
            <p className="text-xs text-[#5b6472]">
              External payments, refunds, hotel payouts, dues receipts, and recording corrections. Date filters apply only to activity rows.
            </p>
          </div>
          {(search || kindFilter !== "all" || fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setKindFilter("all");
                setFromDate("");
                setToDate("");
                setPage(1);
              }}
              className={BTN_BASE}
            >
              <FilterX className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search reference, UTR, booking…"
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
          <div className="md:col-span-4">
            <select
              value={kindFilter}
              onChange={(e) => {
                setKindFilter(e.target.value as "all" | ActivityKind);
                setPage(1);
              }}
              className={INPUT_CLS}
            >
              <option value="all">All activity types ({hotel.activity.length})</option>
              <option value="payout">Hotel payouts</option>
              <option value="dues_receipt">Dues receipts</option>
              <option value="dues_correction">Dues corrections</option>
              <option value="collection">Guest collections</option>
              <option value="refund">Refunds</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              aria-label="Activity from date"
              className={INPUT_CLS}
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              aria-label="Activity to date"
              className={INPUT_CLS}
            />
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No confirmed financial activity yet"
          description="Confirmed collections, payouts, dues receipts, and corrections for this hotel will appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e2da] bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="divide-y divide-[#e6e2da]">
            {rows.map((a) => (
              <div
                key={a.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={
                        a.kind === "payout"
                          ? "emerald"
                          : a.kind === "dues_correction"
                            ? "amber"
                            : "slate"
                      }
                    >
                      {activityKindLabel(a.kind)}
                    </StatusBadge>
                    <span className="text-xs font-semibold text-[#5b6472]">
                      {formatDateTime(a.occurredAt)}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#111827]">
                    {a.title} · {a.reference}
                  </p>
                  <p className="text-xs text-[#5b6472]">
                    {a.externalRef ? `External ref: ${a.externalRef} · ` : ""}
                    Bookings: {a.allocatedBookingRefs.join(", ")}
                    {a.linkedReportRef ? ` · Linked report ${a.linkedReportRef}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <span className="text-sm font-bold tabular-nums text-[#111827]">
                    {formatInr(a.amountPaise)}
                  </span>
                  {a.payoutBatchId && (
                    <button
                      type="button"
                      onClick={() => onOpenStatement(a.payoutBatchId!)}
                      className={BTN_BASE}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Statement
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectActivity(a.id)}
                    className={BTN_BASE}
                  >
                    Details
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6e2da] px-4 py-3 sm:px-5">
            <span className="text-xs text-[#5b6472]">
              Page {safePage} of {totalPages} · {filtered.length} records
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={BTN_BASE}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className={BTN_BASE}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      <PrototypeDrawer
        open={Boolean(activeActivity)}
        onClose={() => onSelectActivity(null)}
        title={activeActivity?.title ?? ""}
        subtitle={
          activeActivity
            ? `${activeActivity.reference} · ${formatDateTime(activeActivity.occurredAt)}`
            : undefined
        }
      >
        {activeActivity && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4">
              <p className="text-xs font-semibold text-[#5b6472]">Movement amount</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[#111827]">
                {formatInr(activeActivity.amountPaise)}
              </p>
              {activeActivity.externalRef && (
                <p className="mt-1 text-xs text-[#5b6472]">
                  External reference: <strong>{activeActivity.externalRef}</strong>
                </p>
              )}
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#5b6472]">
                Allocated bookings ({activeActivity.allocatedBookingRefs.length})
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {activeActivity.allocatedBookingRefs.map((ref) => (
                  <span
                    key={ref}
                    className="rounded-lg border border-[#e6e2da] bg-white px-2.5 py-1 text-xs font-semibold text-[#0a1f3c]"
                  >
                    {ref}
                  </span>
                ))}
              </div>
            </div>
            {activeActivity.payoutBatchId && (
              <button
                type="button"
                onClick={() => onOpenStatement(activeActivity.payoutBatchId!)}
                className={BTN_PRIMARY}
              >
                <FileText className="h-4 w-4" />
                Open printable payout statement
              </button>
            )}
            <AdvancedSection
              title="Advanced: Ledger reference"
              summary={activeActivity.journalRef}
            >
              <p className="text-xs text-[#5b6472]">
                Authoritative journal group ID:{" "}
                <span className="font-mono font-semibold text-[#111827]">
                  {activeActivity.journalRef}
                </span>
              </p>
            </AdvancedSection>
          </div>
        )}
      </PrototypeDrawer>
    </div>
  );
}
