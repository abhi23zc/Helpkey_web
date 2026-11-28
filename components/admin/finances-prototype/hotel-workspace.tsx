"use client";

import { useMemo } from "react";
import {
  ArrowLeft,
  Building2,
  Printer,
} from "lucide-react";
import type {
  DeductionBreakdown,
  DuesMethod,
  FinancePolicyValues,
  HotelFinanceProfile,
  HotelTab,
  PayoutBatch,
  PolicyOverrideMap,
} from "./types";
import { computeHotelSummary } from "./fixtures";
import {
  formatDateOnly,
  formatDateTime,
  formatInr,
  freshnessMeta,
  readinessMeta,
} from "./format";
import {
  BTN_BASE,
  BTN_PRIMARY,
  MetricCard,
  PrototypeDrawer,
  StatusBadge,
  ToneIcon,
} from "./shared-ui";
import {
  HotelActivityTab,
  HotelBookingsTab,
  HotelOverviewTab,
} from "./hotel-tabs-core";
import {
  HotelDuesTab,
  HotelPayoutsTab,
  HotelSettingsTab,
} from "./hotel-tabs-actions";

const TABS: { id: HotelTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "bookings", label: "Bookings" },
  { id: "payouts", label: "Payouts" },
  { id: "dues", label: "Dues" },
  { id: "activity", label: "Activity" },
  { id: "settings", label: "Settings" },
];

export function HotelWorkspace({
  hotel,
  hotels,
  globalPolicy,
  activeTab,
  selectedRecordId,
  statementBatchId,
  onBackAllHotels,
  onSwitchHotel,
  onChangeTab,
  onSelectRecord,
  onOpenStatement,
  onCloseStatement,
  onResolveServiceIssue,
  onRunReconcile,
  onSaveDeductions,
  onPreparePayout,
  onRecordPayoutPayment,
  onReleaseBatch,
  onRecordReportReceipt,
  onLinkExistingReceipt,
  onRejectReport,
  onKeepReportPending,
  onRecordDirectReceipt,
  onCorrectReceipt,
  onSaveOverrides,
  onUpdateReadiness,
  onSetFormDirty,
}: {
  hotel: HotelFinanceProfile;
  hotels: HotelFinanceProfile[];
  globalPolicy: FinancePolicyValues;
  activeTab: HotelTab;
  selectedRecordId: string | null;
  statementBatchId: string | null;
  onBackAllHotels: () => void;
  onSwitchHotel: (propertyId: string) => void;
  onChangeTab: (tab: HotelTab) => void;
  onSelectRecord: (recordId: string | null) => void;
  onOpenStatement: (batchId: string) => void;
  onCloseStatement: () => void;
  onResolveServiceIssue: (
    bookingId: string,
    category: string,
    preTaxPaise: number,
    note: string,
  ) => void;
  onRunReconcile: (bookingId: string) => void;
  onSaveDeductions: (bookingId: string, ded: DeductionBreakdown) => void;
  onPreparePayout: (bookingIds: string[]) => PayoutBatch;
  onRecordPayoutPayment: (
    batchId: string,
    payload: {
      paidDate: string;
      method: "bank_transfer" | "upi" | "cheque" | "other";
      transactionReference: string;
      notes: string;
      acknowledgedBankVersion: number;
    },
  ) => void;
  onReleaseBatch: (batchId: string) => void;
  onRecordReportReceipt: (reportId: string) => void;
  onLinkExistingReceipt: (reportId: string, receiptId: string) => void;
  onRejectReport: (reportId: string, reason: string) => void;
  onKeepReportPending: (reportId: string, explanation: string) => void;
  onRecordDirectReceipt: (payload: {
    amountPaise: number;
    paymentDate: string;
    method: DuesMethod;
    transactionReference: string;
  }) => void;
  onCorrectReceipt: (receiptId: string, reason: string) => void;
  onSaveOverrides: (
    overrides: PolicyOverrideMap,
    values: FinancePolicyValues,
    reason: string,
  ) => void;
  onUpdateReadiness: (action: "verify_all" | "request_bank_update") => void;
  onSetFormDirty: (dirty: boolean, label?: string) => void;
}) {
  const summary = useMemo(() => computeHotelSummary(hotel), [hotel]);
  const fresh = freshnessMeta(hotel.freshness);
  const ready = readinessMeta(hotel.readiness.status);
  const statementBatch =
    hotel.payoutBatches.find((b) => b.id === statementBatchId) ?? null;

  return (
    <div className="space-y-6">
      {/* Persistent Hotel Header + Hotel Switcher */}
      <div className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onBackAllHotels}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e6e2da] bg-[#fbfaf7] px-2.5 py-1 text-xs font-semibold text-[#0a1f3c] hover:bg-[#f3efe4]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                All hotels
              </button>
              <StatusBadge tone={ready.tone} icon={<ToneIcon tone={ready.tone} />}>
                {ready.label}
              </StatusBadge>
              <StatusBadge tone={fresh.tone} icon={<ToneIcon tone={fresh.tone} />}>
                {fresh.label}
              </StatusBadge>
              <span className="text-xs text-[#5b6472]">
                {hotel.city}, {hotel.state} · {hotel.timezone}
              </span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-[#0a1f3c]">
              {hotel.name}
            </h2>
            <p className="text-xs text-[#5b6472]">
              Owner: <strong className="text-[#111827]">{hotel.ownerName}</strong> · Bank{" "}
              <strong className="text-[#111827]">{hotel.readiness.accountMasked}</strong> (v{hotel.readiness.bankVersion}) · Synced {formatDateTime(hotel.freshnessUpdatedAt)}
            </p>
          </div>

          <div className="w-full sm:w-80">
            <label
              htmlFor="hotel-switcher"
              className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#5b6472]"
            >
              <Building2 className="h-3.5 w-3.5 text-[#c6973e]" />
              Switch hotel context
            </label>
            <select
              id="hotel-switcher"
              value={hotel.propertyId}
              onChange={(e) => onSwitchHotel(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-[#e6e2da] bg-[#fbfaf7] px-3 py-2 text-sm font-semibold text-[#0a1f3c] outline-none focus:border-[#c6973e] focus:ring-2 focus:ring-[#fbf3df]"
            >
              {hotels.map((h) => (
                <option key={h.propertyId} value={h.propertyId}>
                  {h.name} · {h.city}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Persistent Hotel Balance Summary Strip */}
      <section aria-label="Hotel balance summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          highlight="navy"
          title="Ready for payout"
          value={
            hotel.freshness === "fresh"
              ? formatInr(summary.readyPaise)
              : "Excluded (stale)"
          }
          subtext={
            hotel.freshness !== "fresh"
              ? "Stale coverage — hidden from verified actionable availability until sync finishes."
              : summary.belowMinimumPayout
                ? `Below ${formatInr(summary.minimumPayoutPaise)} hotel minimum payout.`
                : `${summary.readyCount} booking(s) verified and eligible for preparation.`
          }
          onClick={() => onChangeTab("payouts")}
          actionLabel="Open Payouts"
        />
        <MetricCard
          highlight="gold"
          title="Prepared · unpaid"
          value={formatInr(summary.preparedPaise)}
          subtext={`${summary.preparedCount} booking(s) reserved in prepared batches awaiting payment ref.`}
          onClick={() => onChangeTab("payouts")}
          actionLabel="Manage batches"
        />
        <MetricCard
          title="Awaiting clearance"
          value={formatInr(summary.awaitingClearancePaise)}
          badge={
            summary.awaitingHasUnassessed ? (
              <StatusBadge tone="amber">Before unassessed deductions</StatusBadge>
            ) : undefined
          }
          subtext="Not yet eligible: checkout, waiting period, deduction review, or evidence checks."
          onClick={() => onChangeTab("bookings")}
          actionLabel="Inspect Bookings"
        />
        <MetricCard
          title="Hotel owes Helpkey"
          value={formatInr(summary.duesPaise)}
          badge={
            summary.pendingReportsCount > 0 ? (
              <StatusBadge tone="gold">
                {summary.pendingReportsCount} report pending
              </StatusBadge>
            ) : undefined
          }
          subtext={
            summary.pendingReportsCount > 0
              ? `Pending report (${formatInr(summary.pendingReportsPaise)}) does not reduce dues until verified.`
              : `${summary.duesCount} collectible dues booking(s). Never netted against payouts.`
          }
          onClick={() => onChangeTab("dues")}
          actionLabel="Open Dues"
        />
      </section>

      {/* Hotel Subtabs */}
      <div className="border-b border-[#e6e2da] pb-2">
        <nav
          role="tablist"
          aria-label={`${hotel.name} finance tabs`}
          className="flex flex-wrap gap-1.5"
        >
          {TABS.map((t) => {
            const active = activeTab === t.id;
            const badgeCount =
              t.id === "dues"
                ? summary.pendingReportsCount
                : t.id === "payouts"
                  ? summary.preparedCount +
                    hotel.bookings.filter(
                      (b) => b.stage === "awaiting_deduction_review",
                    ).length
                  : t.id === "bookings"
                    ? hotel.bookings.filter(
                        (b) =>
                          b.stage === "awaiting_evidence_review" ||
                          Boolean(b.issue),
                      ).length
                    : 0;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeTab(t.id)}
                className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-[#0a1f3c] text-white shadow-sm"
                    : "text-[#5b6472] hover:bg-white hover:text-[#111827]"
                }`}
              >
                <span>{t.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                      active
                        ? "bg-[#d8b46a] text-[#06142b]"
                        : "bg-[#fbf3df] text-[#755a1a]"
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === "overview" && (
        <HotelOverviewTab
          hotel={hotel}
          summary={summary}
          onNavigateTab={onChangeTab}
          onOpenBooking={(id) => onSelectRecord(id)}
          onOpenReport={(id) => onSelectRecord(id)}
        />
      )}

      {activeTab === "bookings" && (
        <HotelBookingsTab
          hotel={hotel}
          selectedBookingId={selectedRecordId}
          onSelectBooking={onSelectRecord}
          onResolveServiceIssue={onResolveServiceIssue}
          onRunReconcile={onRunReconcile}
          onJumpToPayouts={() => onChangeTab("payouts")}
        />
      )}

      {activeTab === "payouts" && (
        <HotelPayoutsTab
          hotel={hotel}
          summary={summary}
          selectedBatchId={selectedRecordId}
          onSelectBatch={onSelectRecord}
          onSaveDeductions={onSaveDeductions}
          onPreparePayout={onPreparePayout}
          onRecordPayoutPayment={onRecordPayoutPayment}
          onReleaseBatch={onReleaseBatch}
          onOpenStatement={onOpenStatement}
          onSetFormDirty={onSetFormDirty}
        />
      )}

      {activeTab === "dues" && (
        <HotelDuesTab
          hotel={hotel}
          summary={summary}
          selectedReportId={selectedRecordId}
          onSelectReport={onSelectRecord}
          onRecordReportReceipt={onRecordReportReceipt}
          onLinkExistingReceipt={onLinkExistingReceipt}
          onRejectReport={onRejectReport}
          onKeepReportPending={onKeepReportPending}
          onRecordDirectReceipt={onRecordDirectReceipt}
          onCorrectReceipt={onCorrectReceipt}
          onSetFormDirty={onSetFormDirty}
        />
      )}

      {activeTab === "activity" && (
        <HotelActivityTab
          hotel={hotel}
          selectedActivityId={selectedRecordId}
          onSelectActivity={onSelectRecord}
          onOpenStatement={onOpenStatement}
        />
      )}

      {activeTab === "settings" && (
        <HotelSettingsTab
          hotel={hotel}
          globalPolicy={globalPolicy}
          onSaveOverrides={onSaveOverrides}
          onUpdateReadiness={onUpdateReadiness}
          onSetFormDirty={onSetFormDirty}
        />
      )}

      {/* Printable Payout Statement Modal Drawer */}
      <PrototypeDrawer
        open={Boolean(statementBatch)}
        onClose={onCloseStatement}
        title={`Payout statement · ${statementBatch?.reference ?? ""}`}
        subtitle={`${hotel.name} · Printable settlement document`}
        wide
      >
        {statementBatch && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-5 text-xs">
              <div className="flex flex-wrap justify-between gap-2 border-b border-[#e6e2da] pb-3">
                <div>
                  <p className="text-base font-bold text-[#0a1f3c]">
                    HELPKEY TECHNOLOGIES PVT LTD
                  </p>
                  <p className="text-[#5b6472]">Hotel Settlement Statement</p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-[#111827]">
                    {statementBatch.reference}
                  </p>
                  <p className="text-[#5b6472]">
                    Paid {formatDateOnly(statementBatch.paidDate)} ·{" "}
                    {statementBatch.transactionReference}
                  </p>
                </div>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div>
                  <p className="font-semibold text-[#5b6472]">Payee hotel</p>
                  <p className="font-bold text-[#111827]">{hotel.readiness.legalName}</p>
                  <p className="text-[#5b6472]">GSTIN: {hotel.readiness.gstin}</p>
                </div>
                <div>
                  <p className="font-semibold text-[#5b6472]">Bank destination</p>
                  <p className="font-bold text-[#111827]">{hotel.readiness.bankName}</p>
                  <p className="text-[#5b6472]">
                    {hotel.readiness.accountMasked} · {hotel.readiness.ifsc}
                  </p>
                </div>
              </div>
              <div className="mt-4 border-t border-[#e6e2da] pt-3">
                <p className="font-semibold text-[#5b6472]">
                  Settled bookings ({statementBatch.bookingRefs.length})
                </p>
                <p className="mt-1 font-mono text-[#111827]">
                  {statementBatch.bookingRefs.join(", ")}
                </p>
                <div className="mt-3 flex justify-between border-t border-[#e6e2da] pt-3 text-sm font-bold text-[#0a1f3c]">
                  <span>Total remitted amount</span>
                  <span className="tabular-nums">
                    {formatInr(statementBatch.amountPaise)}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className={BTN_PRIMARY}
              >
                <Printer className="h-4 w-4" />
                Print / Save PDF
              </button>
              <button type="button" onClick={onCloseStatement} className={BTN_BASE}>
                Close
              </button>
            </div>
          </div>
        )}
      </PrototypeDrawer>
    </div>
  );
}
