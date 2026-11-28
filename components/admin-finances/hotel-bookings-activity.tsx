"use client";

import { useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  FilterX,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { useFinanceFilter, useFinanceSearch } from "./use-finance-filter";
import { apiFetch } from "@/lib/api/client";
import type {
  AdminBookingRowDto,
  AdminHotelOverviewDto,
} from "@/lib/admin-finances/service";
import type { OwnerFinanceActivityDoc } from "@/lib/finances/projections";
import type { reconcileAccount } from "@/lib/accounting/service";
import { ServiceReview } from "@/components/accounting/service-review";
import {
  bookingStatusPresentation,
  formatDateTime,
  formatHotelDate,
  formatInr,
  formatMethod,
  readinessBadgeTone,
  stagePresentation,
} from "./format";
import {
  BTN_BASE,
  BTN_PRIMARY,
  EmptyNotice,
  ErrorNotice,
  FinanceDrawer,
  INPUT_CLS,
  StatusBadge,
} from "./ui";

export type HotelSubTab =
  | "overview"
  | "bookings"
  | "payouts"
  | "dues"
  | "activity"
  | "settings";

export function HotelOverviewTab({
  overview,
  onNavigateTab,
}: {
  overview: AdminHotelOverviewDto;
  onNavigateTab: (tab: HotelSubTab, recordId?: string | null, category?: string) => void;
}) {
  const { summary, readiness, policySummary, recommendedActions } = overview;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="min-w-0 space-y-4 lg:col-span-7">
        <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <h2 className="text-base font-bold text-ink">Next actions</h2>
          <p className="mt-1 text-xs text-muted">
            Prioritized tasks and blockers for {overview.hotel.name}.
          </p>

          {recommendedActions.length === 0 ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              No blockers or pending items right now.
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {recommendedActions.map((act) => (
                <div
                  key={act.id}
                  className="flex flex-col gap-3 rounded-xl border border-line bg-[#fbfaf7] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-ink">{act.title}</p>
                    <p className="mt-0.5 text-xs text-muted">{act.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab(act.tab, act.recordId, act.category)}
                    className={`${BTN_PRIMARY} w-full shrink-0 justify-center sm:w-auto`}
                  >
                    Review
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="min-w-0 space-y-4 lg:col-span-5">
        <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <h3 className="text-sm font-bold text-ink">Awaiting clearance breakdown</h3>
          <dl className="mt-3 divide-y divide-line text-xs">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted">Awaiting checkout</dt>
              <dd className={`tabular-nums ${summary.awaitingClearance.checkoutPaise > 0 ? "font-bold text-ink" : "font-medium text-muted"}`}>
                {formatInr(summary.awaitingClearance.checkoutPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted">
                Waiting period ({policySummary.payoutDelayDays ?? "—"}d post-checkout)
              </dt>
              <dd className={`tabular-nums ${summary.awaitingClearance.waitingPeriodPaise > 0 ? "font-bold text-ink" : "font-medium text-muted"}`}>
                {formatInr(summary.awaitingClearance.waitingPeriodPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted">
                Deduction review{" "}
                {summary.awaitingClearance.deductionReviewBeforeAssessment && (
                  <span className="text-amber-800">(before deductions)</span>
                )}
              </dt>
              <dd className={`tabular-nums ${summary.awaitingClearance.deductionReviewPaise > 0 ? "font-bold text-amber-900" : "font-medium text-muted"}`}>
                {formatInr(summary.awaitingClearance.deductionReviewPaise)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-muted">Evidence / terms review</dt>
              <dd className={`tabular-nums ${summary.awaitingClearance.evidenceReviewPaise > 0 || summary.awaitingClearance.evidenceReviewUnknownCount > 0 ? "font-bold text-rose-800" : "font-medium text-muted"}`}>
                {summary.awaitingClearance.evidenceReviewUnknownCount > 0 &&
                summary.awaitingClearance.evidenceReviewPaise === 0
                  ? `${summary.awaitingClearance.evidenceReviewUnknownCount} unassessed`
                  : formatInr(summary.awaitingClearance.evidenceReviewPaise)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-line bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink">Payout readiness & rules</h3>
            <StatusBadge tone={readinessBadgeTone(readiness.status)}>
              {readiness.status}
            </StatusBadge>
          </div>
          <div className="mt-2.5 space-y-1 text-xs text-muted">
            <p>
              Bank:{" "}
              <strong className="text-ink">
                {readiness.maskedBank
                  ? `${readiness.maskedBank.bankName} (${readiness.maskedBank.maskedAccount})`
                  : "Not provided"}
              </strong>
            </p>
            <p>
              Minimum payout:{" "}
              <strong className="text-ink">
                {policySummary.minimumPayoutPaise !== null
                  ? formatInr(policySummary.minimumPayoutPaise)
                  : "Not configured"}
              </strong>{" "}
              · Cycle: <strong className="text-ink">{policySummary.payoutCycle ?? "—"}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("settings")}
            className={`${BTN_BASE} mt-3`}
          >
            Open settings & readiness
          </button>
        </section>
      </div>
    </div>
  );
}

export function HotelBookingsTab({
  propertyId,
  selectedBookingId,
  onSelectBooking,
  onJumpToPayouts,
  onSetDirty,
}: {
  propertyId: string;
  selectedBookingId: string | null;
  onSelectBooking: (bookingId: string | null) => void;
  onJumpToPayouts: () => void;
  onSetDirty: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const [search, setSearch, resetFilters, querySearch] = useFinanceSearch("bookingQ");
  const [stage, setStage] = useFinanceFilter("bookingStage", "all");
  const [from, setFrom] = useFinanceFilter("bookingFrom");
  const [to, setTo] = useFinanceFilter("bookingTo");
  const [reconcileResult, setReconcileResult] = useState<Awaited<
    ReturnType<typeof reconcileAccount>
  > | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [actionMsg, setActionMsg] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [resolveDecision, setResolveDecision] = useState<
    "release_to_hotel" | "hold_for_refund"
  >("release_to_hotel");
  const [resolveNote, setResolveNote] = useState("");
  const decisionSaving = useRef(false);
  const decisionRequest = useRef<{ payload: string; requestId: string } | null>(null);

  const query = useInfiniteQuery({
    queryKey: [
      "admin-finances",
      "bookings",
      propertyId,
      { search: querySearch, stage, from, to, direct: selectedBookingId },
    ],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const sp = new URLSearchParams({
        stage,
        limit: "25",
        ...(querySearch ? { q: querySearch } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(selectedBookingId ? { bookingId: selectedBookingId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      return apiFetch<{
        timezone: string;
        items: AdminBookingRowDto[];
        nextCursor: string | null;
        directBooking: AdminBookingRowDto | null;
      }>(`/api/admin/finances/properties/${encodeURIComponent(propertyId)}/bookings?${sp}`, {
        cache: "no-store",
        signal,
      });
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: (q) =>
      q.state.data?.pages.some((p) =>
        p.items.some((b) => b.isProcessing) || p.directBooking?.isProcessing,
      ) ? 2_000 : 30_000,
    refetchIntervalInBackground: false,
  });

  const rows = query.data?.pages.flatMap((p) => p.items ?? []) ?? [];
  const direct = query.data?.pages[0]?.directBooking ?? null;
  const activeBooking =
    rows.find((b) => b.bookingId === selectedBookingId) ??
    (direct?.bookingId === selectedBookingId ? direct : null);
  const timezone = query.data?.pages[0]?.timezone ?? "Asia/Kolkata";

  async function runLedgerReconcile() {
    setBusyAction(true);
    setActionErr("");
    try {
      const res = await apiFetch<Awaited<ReturnType<typeof reconcileAccount>>>(
        `/api/admin/accounting/reconciliation?propertyId=${encodeURIComponent(propertyId)}`,
        { method: "POST" },
      );
      setReconcileResult(res);
      await client.invalidateQueries({ queryKey: ["admin-finances"] });
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Reconciliation failed.");
    } finally {
      setBusyAction(false);
    }
  }

  async function runBookingCommand(
    bookingId: string,
    action: "retry" | "reconcile_booking" | "rebuild_summary",
  ) {
    setBusyAction(true);
    setActionErr("");
    setActionMsg("");
    try {
      await apiFetch(
        `/api/admin/accounting/commands?propertyId=${encodeURIComponent(propertyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            bookingId,
            requestId: crypto.randomUUID(),
          }),
        },
      );
      setActionMsg(`Accounting action '${action.replaceAll("_", " ")}' queued.`);
      await client.invalidateQueries({ queryKey: ["admin-finances"] });
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Accounting action failed.");
    } finally {
      setBusyAction(false);
    }
  }

  async function resolveBookingException(
    bookingId: string,
    decision: "release_to_hotel" | "hold_for_refund",
    note: string,
  ) {
    if (decisionSaving.current) return;
    decisionSaving.current = true;
    const payload = JSON.stringify({ propertyId, bookingId, decision, note: note.trim() });
    if (decisionRequest.current?.payload !== payload) {
      decisionRequest.current = { payload, requestId: crypto.randomUUID() };
    }
    setBusyAction(true);
    setActionErr("");
    setActionMsg("");
    try {
      await apiFetch(
        `/api/admin/accounting/commands?propertyId=${encodeURIComponent(propertyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "resolve_exception",
            bookingId,
            decision,
            note: note.trim(),
            requestId: decisionRequest.current.requestId,
          }),
        },
      );
      decisionRequest.current = null;
      setResolveNote("");
      onSetDirty(false);
      setActionMsg(
        decision === "release_to_hotel"
          ? "Approved for hotel settlement. Totals are updating."
          : "Marked as held for guest refund and excluded from hotel payout.",
      );
      // Do not block the decision button on the projection refresh: the page
      // keeps polling and shows "Updating" until the recomputed totals land.
      void client.invalidateQueries({ queryKey: ["admin-finances"] });
    } catch (e) {
      setActionErr(e instanceof Error ? e.message : "Could not save decision.");
    } finally {
      decisionSaving.current = false;
      setBusyAction(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="min-w-0 max-w-full rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-ink">Booking settlements</h2>
            <p className="text-xs text-muted">
              Date filters apply to the booking list below ({timezone}), not overall balances above.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(search || stage !== "all" || from || to) && (
              <button
                type="button"
                onClick={() => {
                  resetFilters(["bookingQ", "bookingStage", "bookingFrom", "bookingTo"]);
                }}
                className={BTN_BASE}
              >
                <FilterX className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void runLedgerReconcile()}
              className={BTN_BASE}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction ? "animate-spin" : ""}`} />
              Reconcile ledger
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 [&>*]:min-w-0">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search booking or payout ref…"
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
          <div className="md:col-span-4">
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              aria-label="Filter booking stage"
              className={INPUT_CLS}
            >
              <option value="all">All bookings</option>
              <option value="issues">Needs review / deduction / updating</option>
              <option value="ready">Ready for payout</option>
              <option value="awaiting">Awaiting clearance</option>
              <option value="prepared">Prepared payout</option>
              <option value="dues">Dues owed</option>
              <option value="paid">Paid / settled</option>
              <option value="historical">Historical</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              aria-label="From date"
              className={INPUT_CLS}
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              aria-label="To date"
              className={INPUT_CLS}
            />
          </div>
        </div>

        {reconcileResult && (
          <div className="mt-3 rounded-xl border border-line bg-[#fbfaf7] p-3 text-xs">
            <p className="font-bold text-ink">
              Reconciled {reconcileResult.checkedBookings} bookings ·{" "}
              {reconcileResult.findings.length
                ? `${reconcileResult.findings.length} finding(s)`
                : "All clean"}
            </p>
            {reconcileResult.findings.map((f, idx) => (
              <p key={`${f.bookingId}-${idx}`} className="mt-1 text-amber-900">
                • {f.bookingId}: {f.message}
              </p>
            ))}
          </div>
        )}
      </div>

      {query.isLoading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-line bg-white" />
      ) : query.isError ? (
        <ErrorNotice message={query.error.message} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyNotice
          title="No matching bookings"
          description="No settlement records matched your current filter."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-[#fbfaf7] text-xs font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">Booking</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Collections</th>
                  <th className="px-4 py-3 text-right">Commission</th>
                  <th className="px-4 py-3 text-right">Deductions</th>
                  <th className="px-4 py-3 text-right">Settlement</th>
                  <th className="px-5 py-3 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((b) => {
                  const st = stagePresentation(b.stage);
                  const resStatus = bookingStatusPresentation(b.bookingStatus);
                  const shownNet =
                    b.direction === "dues"
                      ? b.duesPaise
                      : b.stage === "prepared_payout"
                        ? b.reservedPaise
                        : b.stage === "ready_for_payment"
                          ? b.readyForPaymentPaise
                          : b.awaitingClearanceAmountPaise ?? b.amounts.finalPayablePaise;
                  return (
                    <tr key={b.bookingId} className="hover:bg-[#faf8f3]">
                      <td className="px-5 py-3.5">
                        <div className="font-bold text-navy-900">{b.reference}</div>
                        {resStatus && (
                          <div className="mt-1">
                            <StatusBadge tone={resStatus.tone} icon={false}>
                              {resStatus.label}
                            </StatusBadge>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-ink">
                        {formatHotelDate(b.relevantDate, timezone)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs tabular-nums text-ink">
                        {formatInr(
                          b.amounts.onlineCollectedPaise + b.amounts.hotelCollectedPaise,
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs tabular-nums text-muted">
                        {formatInr(b.amounts.commissionPaise)}
                      </td>
                      <td className="px-4 py-3.5 text-right text-xs tabular-nums">
                        {b.amounts.deductionsPaise !== null ? (
                          formatInr(b.amounts.deductionsPaise)
                        ) : (
                          <span className="font-semibold text-amber-800">
                            Not assessed
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold tabular-nums text-ink">
                        {b.direction === "dues" ? "Dues " : ""}
                        {formatInr(shownNet)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectBooking(b.bookingId)}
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

          <div className="divide-y divide-line lg:hidden">
            {rows.map((b) => {
              const st = stagePresentation(b.stage);
              const resStatus = bookingStatusPresentation(b.bookingStatus);
              return (
                <div key={b.bookingId} className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-navy-900">{b.reference}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                        <span>{formatHotelDate(b.relevantDate, timezone)}</span>
                        {resStatus && (
                          <StatusBadge tone={resStatus.tone} icon={false}>
                            {resStatus.label}
                          </StatusBadge>
                        )}
                      </div>
                    </div>
                    <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectBooking(b.bookingId)}
                    className={`${BTN_BASE} w-full`}
                  >
                    Inspect settlement
                  </button>
                </div>
              );
            })}
          </div>

          {query.hasNextPage && (
            <div className="border-t border-line p-4 text-center">
              <button
                type="button"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
                className={BTN_BASE}
              >
                {query.isFetchingNextPage && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Load more bookings
              </button>
            </div>
          )}
        </div>
      )}

      {/* Booking Side Panel */}
      <FinanceDrawer
        open={Boolean(selectedBookingId)}
        onClose={() => {
          setActionMsg("");
          setActionErr("");
          setResolveNote("");
          onSetDirty(false);
          onSelectBooking(null);
        }}
        title={activeBooking ? `Booking ${activeBooking.reference}` : "Booking settlement"}
        subtitle={
          activeBooking
            ? `${formatHotelDate(activeBooking.relevantDate, timezone)}${
                bookingStatusPresentation(activeBooking.bookingStatus)
                  ? ` · Reservation: ${bookingStatusPresentation(activeBooking.bookingStatus)!.label}`
                  : ""
              }`
            : undefined
        }
        badge={
          activeBooking && (
            <div className="flex flex-wrap items-center gap-1.5">
              {bookingStatusPresentation(activeBooking.bookingStatus) && (
                <StatusBadge
                  tone={bookingStatusPresentation(activeBooking.bookingStatus)!.tone}
                  icon={false}
                >
                  {bookingStatusPresentation(activeBooking.bookingStatus)!.label}
                </StatusBadge>
              )}
              <StatusBadge tone={stagePresentation(activeBooking.stage).tone}>
                {stagePresentation(activeBooking.stage).label}
              </StatusBadge>
            </div>
          )
        }
      >
        {!activeBooking ? (
          <p className="text-xs text-muted">Loading booking settlement…</p>
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl border border-line bg-[#fbfaf7] p-4">
              <p className="text-xs font-semibold text-muted">Settlement status</p>
              <p className="mt-1 text-sm font-bold text-ink">{activeBooking.ownerSummary}</p>
              {activeBooking.beforeUnassessedDeductions && (
                <p className="mt-1 text-xs font-semibold text-amber-800">
                  Shown amount is before unassessed deductions.
                </p>
              )}
              {activeBooking.pendingReasons.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-muted">
                  {activeBooking.pendingReasons.map((r) => (
                    <li key={r}>• {r}</li>
                  ))}
                </ul>
              )}
            </div>

            <dl className="divide-y divide-line rounded-xl border border-line bg-white px-4 text-xs">
              <div className="flex justify-between py-2.5">
                <dt className="text-muted">Online collected</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {formatInr(activeBooking.amounts.onlineCollectedPaise)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-muted">Hotel collected</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {formatInr(activeBooking.amounts.hotelCollectedPaise)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-muted">Commission</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {formatInr(activeBooking.amounts.commissionPaise)}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-muted">Deductions</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {activeBooking.amounts.deductionsPaise !== null
                    ? formatInr(activeBooking.amounts.deductionsPaise)
                    : "Not assessed"}
                </dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-muted">Payable / Dues</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {activeBooking.direction === "dues"
                    ? `Dues ${formatInr(activeBooking.duesPaise)}`
                    : formatInr(activeBooking.amounts.finalPayablePaise ?? activeBooking.amounts.grossPayablePaise)}
                </dd>
              </div>
            </dl>

            {activeBooking.stage === "awaiting_evidence_review" &&
              ["no_show", "cancelled"].includes(
                String(activeBooking.bookingStatus ?? ""),
              ) && (
                <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/50 p-4">
                  <div>
                    <h4 className="text-xs font-bold text-rose-950">
                      {activeBooking.bookingStatus === "no_show"
                        ? "No-show payment decision"
                        : "Cancelled booking payment decision"}
                    </h4>
                    <p className="mt-0.5 text-xs text-rose-900/80">
                      Choose how to handle the collected funds for this{" "}
                      {activeBooking.bookingStatus === "no_show"
                        ? "no-show"
                        : "cancelled"}{" "}
                      reservation.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setResolveDecision("release_to_hotel")}
                      className={`rounded-xl border p-3 text-left text-xs transition ${
                        resolveDecision === "release_to_hotel"
                          ? "border-navy-900 bg-navy-900 text-white"
                          : "border-line bg-white text-ink hover:bg-[#fbfaf7]"
                      }`}
                    >
                      <p className="font-bold">Release to hotel</p>
                      <p
                        className={`mt-0.5 text-[11px] ${
                          resolveDecision === "release_to_hotel"
                            ? "text-navy-200"
                            : "text-muted"
                        }`}
                      >
                        Approve for hotel settlement (commission & payout rules apply).
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setResolveDecision("hold_for_refund")}
                      className={`rounded-xl border p-3 text-left text-xs transition ${
                        resolveDecision === "hold_for_refund"
                          ? "border-navy-900 bg-navy-900 text-white"
                          : "border-line bg-white text-ink hover:bg-[#fbfaf7]"
                      }`}
                    >
                      <p className="font-bold">Hold for guest refund</p>
                      <p
                        className={`mt-0.5 text-[11px] ${
                          resolveDecision === "hold_for_refund"
                            ? "text-navy-200"
                            : "text-muted"
                        }`}
                      >
                        Exclude from hotel payout and mark as held for refund.
                      </p>
                    </button>
                  </div>

                  <div className="space-y-2">
                    <input
                      type="text"
                      value={resolveNote}
                      disabled={busyAction}
                      onChange={(e) => setResolveNote(e.target.value)}
                      placeholder="Add reason (e.g., Non-refundable no-show policy applied)"
                      maxLength={500}
                      className={INPUT_CLS}
                    />
                    <button
                      type="button"
                      disabled={busyAction || resolveNote.trim().length < 3}
                      onClick={() =>
                        void resolveBookingException(
                          activeBooking.bookingId,
                          resolveDecision,
                          resolveNote,
                        )
                      }
                      className={`${BTN_PRIMARY} w-full justify-center`}
                    >
                      {busyAction ? "Saving decision…" : "Confirm decision"}
                    </button>
                  </div>
                </div>
              )}

            {activeBooking.hasMissingServiceTerms && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                <div className="mb-2 flex items-center gap-2 text-xs font-bold text-rose-950">
                  <ShieldAlert className="h-4 w-4 text-rose-700" />
                  Add-on & service-charge review
                </div>
                <ServiceReview
                  bookingId={activeBooking.bookingId}
                  propertyId={propertyId}
                  refresh={() =>
                    client.invalidateQueries({ queryKey: ["admin-finances"] })
                  }
                />
              </div>
            )}

            {activeBooking.stage === "awaiting_deduction_review" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 text-xs">
                <span className="font-semibold text-[#755a1a]">
                  Assess deductions to finalize this booking for payout.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onSelectBooking(null);
                    onJumpToPayouts();
                  }}
                  className={BTN_PRIMARY}
                >
                  Open Payouts
                </button>
              </div>
            )}

            {actionMsg && (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
                {actionMsg}
              </p>
            )}
            {actionErr && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
                {actionErr}
              </p>
            )}

            <details className="rounded-xl border border-dashed border-line bg-[#fbfaf7] p-4 text-xs">
              <summary className="cursor-pointer font-semibold text-muted">
                Advanced: Journal & reconciliation tools
              </summary>
              <div className="mt-3 space-y-3 border-t border-line pt-3">
                <p className="text-muted">
                  Booking ID: <span className="font-mono text-ink">{activeBooking.bookingId}</span>
                </p>
                {activeBooking.accountingLastError && (
                  <p className="text-rose-800">
                    Last processing error: {activeBooking.accountingLastError}
                  </p>
                )}
                {activeBooking.accountingReasons.length > 0 && (
                  <ul className="space-y-1 text-muted">
                    {activeBooking.accountingReasons.map((r) => (
                      <li key={r}>• {r}</li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runBookingCommand(activeBooking.bookingId, "retry")
                    }
                    className={BTN_BASE}
                  >
                    Retry accounting
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runBookingCommand(
                        activeBooking.bookingId,
                        "reconcile_booking",
                      )
                    }
                    className={BTN_BASE}
                  >
                    Reconcile booking
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() =>
                      void runBookingCommand(
                        activeBooking.bookingId,
                        "rebuild_summary",
                      )
                    }
                    className={BTN_BASE}
                  >
                    Rebuild summary
                  </button>
                </div>
              </div>
            </details>
          </div>
        )}
      </FinanceDrawer>
    </div>
  );
}

export function HotelActivityTab({
  propertyId,
  selectedActivityId,
  onSelectActivity,
}: {
  propertyId: string;
  selectedActivityId: string | null;
  onSelectActivity: (activityId: string | null) => void;
}) {
  const [search, setSearch, resetFilters, querySearch] = useFinanceSearch("activityQ");
  const [typeGroup, setTypeGroup] = useFinanceFilter("activityType", "all");
  const [from, setFrom] = useFinanceFilter("activityFrom");
  const [to, setTo] = useFinanceFilter("activityTo");

  const query = useInfiniteQuery({
    queryKey: [
      "admin-finances",
      "activity",
      propertyId,
      { search: querySearch, typeGroup, from, to, direct: selectedActivityId },
    ],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const sp = new URLSearchParams({
        typeGroup,
        limit: "25",
        ...(querySearch ? { q: querySearch } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(selectedActivityId ? { activityId: selectedActivityId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      return apiFetch<{
        timezone: string;
        items: (OwnerFinanceActivityDoc & { statementUrl: string | null })[];
        nextCursor: string | null;
        directActivity:
          | (OwnerFinanceActivityDoc & { statementUrl: string | null })
          | null;
      }>(`/api/admin/finances/properties/${encodeURIComponent(propertyId)}/activity?${sp}`, {
        cache: "no-store",
        signal,
      });
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const rows = query.data?.pages.flatMap((p) => p.items ?? []) ?? [];
  const direct = query.data?.pages[0]?.directActivity ?? null;
  const active =
    rows.find(
      (a) => a.id === selectedActivityId || a.docId === selectedActivityId,
    ) ?? direct;
  const timezone = query.data?.pages[0]?.timezone ?? "Asia/Kolkata";

  return (
    <div className="space-y-4">
      <div className="min-w-0 max-w-full rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-ink">Financial activity</h2>
            <p className="text-xs text-muted">
              Confirmed collections, refunds, multi-booking payouts, dues receipts, and corrections.
            </p>
          </div>
          {(search || typeGroup !== "all" || from || to) && (
            <button
              type="button"
              onClick={() => {
                resetFilters(["activityQ", "activityType", "activityFrom", "activityTo"]);
              }}
              className={BTN_BASE}
            >
              <FilterX className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 [&>*]:min-w-0">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, UTR, booking…"
              className={`${INPUT_CLS} pl-9`}
            />
          </div>
          <div className="md:col-span-4">
            <select
              value={typeGroup}
              onChange={(e) => setTypeGroup(e.target.value)}
              aria-label="Filter activity type"
              className={INPUT_CLS}
            >
              <option value="all">All movements</option>
              <option value="payouts">Hotel payouts</option>
              <option value="dues_receipts">Dues receipts & corrections</option>
              <option value="collections">Guest collections</option>
              <option value="refunds">Refunds</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              aria-label="Activity from date"
              className={INPUT_CLS}
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              aria-label="Activity to date"
              className={INPUT_CLS}
            />
          </div>
        </div>
      </div>

      {query.isLoading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-line bg-white" />
      ) : query.isError ? (
        <ErrorNotice message={query.error.message} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyNotice
          title="No confirmed financial activity"
          description="Confirmed money movements matching your filters will appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="divide-y divide-line">
            {rows.map((a) => (
              <div
                key={a.docId}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold text-muted">
                    {formatDateTime(a.occurredAt, timezone)}
                  </p>
                  <p className="text-sm font-bold text-ink">{a.title}</p>
                  <p className="text-xs text-muted">
                    {a.transactionReference ? `Ref: ${a.transactionReference} · ` : ""}
                    {a.bookingReferences.length} booking(s)
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <span className="text-sm font-bold tabular-nums text-ink">
                    {formatInr(a.amountPaise)}
                  </span>
                  {a.statementUrl && (
                    <a
                      href={a.statementUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={BTN_BASE}
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Statement
                    </a>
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
          {query.hasNextPage && (
            <div className="border-t border-line p-4 text-center">
              <button
                type="button"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
                className={BTN_BASE}
              >
                Load more activity
              </button>
            </div>
          )}
        </div>
      )}

      <FinanceDrawer
        open={Boolean(selectedActivityId)}
        onClose={() => onSelectActivity(null)}
        title={active?.title ?? "Activity detail"}
        subtitle={
          active
            ? `${formatDateTime(active.occurredAt, timezone)} · ${active.payoutReference ?? active.receiptReference ?? active.id}`
            : undefined
        }
      >
        {active && (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-[#fbfaf7] p-4">
              <p className="text-xs text-muted">Amount</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                {formatInr(active.amountPaise)}
              </p>
              <p className="mt-1 text-xs text-muted">{active.purpose}</p>
            </div>
            {active.transactionReference && (
              <p className="text-xs text-muted">
                Reference: <strong className="text-ink">{active.transactionReference}</strong> · Method:{" "}
                <strong className="text-ink">{formatMethod(active.paymentMethod)}</strong>
              </p>
            )}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted">
                Allocated bookings ({active.bookingReferences.length})
              </h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {active.bookingReferences.map((b) => (
                  <span
                    key={b.bookingId}
                    className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-navy-900"
                  >
                    {b.reference}
                  </span>
                ))}
              </div>
            </div>
            {active.statementUrl && (
              <a
                href={active.statementUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={BTN_PRIMARY}
              >
                <Printer className="h-4 w-4" />
                Open printable payout statement
              </a>
            )}
          </div>
        )}
      </FinanceDrawer>
    </div>
  );
}
