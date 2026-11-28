"use client";

import { useMemo, useState } from "react";
import {
  Eye,
  EyeOff,
  History,
  Link2,
  Paperclip,
  Printer,
  ShieldCheck,
} from "lucide-react";
import type {
  BookingSettlementRow,
  DeductionBreakdown,
  DeductionKey,
  DerivedHotelSummary,
  DuesMethod,
  DuesReceiptRow,
  FinancePolicyValues,
  HotelFinanceProfile,
  OwnerDuesReport,
  PayoutBatch,
  PolicyOverrideMap,
} from "./types";
import {
  formatDateOnly,
  formatDateTime,
  formatInr,
  METHOD_LABELS,
  readinessMeta,
  reportStatusMeta,
} from "./format";
import {
  BTN_BASE,
  BTN_GOLD,
  BTN_PRIMARY,
  EmptyState,
  INPUT_CLS,
  PrototypeDrawer,
  StatusBadge,
  ToneIcon,
} from "./shared-ui";

const DEDUCTION_LABELS: Record<DeductionKey, string> = {
  commissionTax: "Commission tax (GST/TDS if applicable)",
  statutory: "Statutory deductions",
  gatewayFees: "Payment gateway fees",
  other: "Other settlement adjustments",
};

export function HotelPayoutsTab({
  hotel,
  summary,
  selectedBatchId,
  onSelectBatch,
  onSaveDeductions,
  onPreparePayout,
  onRecordPayoutPayment,
  onReleaseBatch,
  onOpenStatement,
  onSetFormDirty,
}: {
  hotel: HotelFinanceProfile;
  summary: DerivedHotelSummary;
  selectedBatchId: string | null;
  onSelectBatch: (batchId: string | null) => void;
  onSaveDeductions: (bookingId: string, deductions: DeductionBreakdown) => void;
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
  onOpenStatement: (batchId: string) => void;
  onSetFormDirty: (dirty: boolean, label?: string) => void;
}) {
  const needsDeductions = hotel.bookings.filter(
    (b) => b.stage === "awaiting_deduction_review",
  );
  const readyBookings = hotel.bookings.filter(
    (b) => b.stage === "ready_for_payment",
  );
  const preparedBatches = hotel.payoutBatches.filter(
    (b) => b.status === "prepared",
  );
  const paidBatches = hotel.payoutBatches.filter((b) => b.status === "paid");

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    readyBookings.filter((b) => !b.stale).map((b) => b.id),
  );
  const [assessBooking, setAssessBooking] = useState<BookingSettlementRow | null>(null);
  const [preparePreviewOpen, setPreparePreviewOpen] = useState(false);

  const selectedReadyBookings = useMemo(
    () =>
      readyBookings.filter(
        (b) => selectedIds.includes(b.id) && !b.stale,
      ),
    [readyBookings, selectedIds],
  );
  const selectedTotalPaise = selectedReadyBookings.reduce(
    (sum, b) => sum + b.netAmountPaise,
    0,
  );
  const meetsMinimum =
    selectedTotalPaise >= hotel.policyValues.minimumPayoutPaise;
  const canPrepare =
    hotel.freshness === "fresh" &&
    hotel.readiness.status !== "needs_bank" &&
    selectedReadyBookings.length > 0 &&
    selectedReadyBookings.length <= 50 &&
    meetsMinimum;

  const activeBatch =
    hotel.payoutBatches.find((p) => p.id === selectedBatchId) ?? null;

  function toggleBooking(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  return (
    <div className="space-y-6">
      {/* Section 1: Needs deduction assessment */}
      {needsDeductions.length > 0 && (
        <section className="rounded-2xl border border-[#e5c983] bg-[#fdfaf2] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <h2 className="text-base font-bold text-[#111827]">
                1. Assess deductions before payout ({needsDeductions.length})
              </h2>
              <p className="text-xs text-[#5b6472]">
                Shown amounts are before unassessed deductions. Confirm all 4 categories for each booking.
              </p>
            </div>
          </div>
          <div className="divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da] bg-white">
            {needsDeductions.map((b) => (
              <div
                key={b.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-bold text-[#0a1f3c]">
                    {b.reference} · {b.guestName}
                  </p>
                  <p className="text-xs text-[#5b6472]">
                    Checked out {formatDateOnly(b.checkoutDate)} · Before deductions:{" "}
                    <strong className="text-[#111827] tabular-nums">
                      {formatInr(b.netAmountPaise)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssessBooking(b);
                    onSetFormDirty(true, `Deduction review (${b.reference})`);
                  }}
                  className={BTN_GOLD}
                >
                  Assess deductions
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 2: Ready for payout preparation */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              {needsDeductions.length > 0 ? "2. " : ""}Ready for payout batch
            </h2>
            <p className="text-xs text-[#5b6472]">
              Select up to 50 bookings. Combined final payout must meet{" "}
              <strong className="text-[#111827]">
                {formatInr(hotel.policyValues.minimumPayoutPaise)}
              </strong>{" "}
              minimum threshold. Manual batches only — never initiates auto transfers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-right">
              <p className="text-xs text-[#5b6472]">
                Selected ({selectedReadyBookings.length}/50)
              </p>
              <p className="text-lg font-bold tabular-nums text-[#0a1f3c]">
                {formatInr(selectedTotalPaise)}
              </p>
            </div>
            <button
              type="button"
              disabled={!canPrepare}
              onClick={() => setPreparePreviewOpen(true)}
              className={BTN_PRIMARY}
            >
              Preview & prepare payout
            </button>
          </div>
        </div>

        {hotel.freshness !== "fresh" && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
            Payout preparation disabled while projection freshness is {hotel.freshness}. Stale records cannot appear as verified ready payouts.
          </div>
        )}

        {hotel.readiness.status === "needs_bank" && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
            Bank verification required in Settings before preparing payouts for {hotel.name}.
          </div>
        )}

        {!meetsMinimum && selectedReadyBookings.length > 0 && (
          <div className="mt-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-3 text-xs font-semibold text-[#755a1a]">
            Selected balance ({formatInr(selectedTotalPaise)}) is below {hotel.name}’s minimum payout of{" "}
            {formatInr(hotel.policyValues.minimumPayoutPaise)}.
          </div>
        )}

        {readyBookings.length === 0 ? (
          <div className="pt-4">
            <EmptyState
              title="No bookings currently ready for new payout"
              description="Once stays clear their waiting period and deduction checks, they can be grouped into a payout batch here."
            />
          </div>
        ) : (
          <div className="mt-4 divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da]">
            {readyBookings.map((b) => {
              const checked = selectedIds.includes(b.id) && !b.stale;
              return (
                <label
                  key={b.id}
                  className={`flex cursor-pointer flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                    b.stale ? "cursor-not-allowed bg-amber-50/40 opacity-75" : "hover:bg-[#faf8f3]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={b.stale}
                      onChange={() => toggleBooking(b.id)}
                      className="mt-1 h-4 w-4 accent-[#0a1f3c]"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#0a1f3c]">
                          {b.reference}
                        </span>
                        <span className="text-xs text-[#5b6472]">
                          {b.guestName} · Checkout {formatDateOnly(b.checkoutDate)}
                        </span>
                        {b.stale && <StatusBadge tone="amber">Stale · excluded</StatusBadge>}
                      </div>
                      <p className="text-xs text-[#5b6472]">
                        Collected {formatInr(b.collectedOnlinePaise)} · Commission{" "}
                        {formatInr(b.commissionPaise)} · Deductions{" "}
                        {formatInr(b.deductionsTotalPaise)}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold tabular-nums text-[#111827]">
                    {formatInr(b.netAmountPaise)}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Prepared batches (payment not yet recorded) */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <h2 className="text-base font-bold text-[#111827]">
          Prepared payouts · payment not yet recorded ({preparedBatches.length})
        </h2>
        <p className="mt-1 text-xs text-[#5b6472]">
          Reserved amount: <strong className="tabular-nums text-[#755a1a]">{formatInr(summary.preparedPaise)}</strong>. Record the bank reference once transferred, or release the reservation.
        </p>

        {preparedBatches.length === 0 ? (
          <p className="mt-3 text-xs text-[#5b6472]">No unpaid prepared batches.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {preparedBatches.map((batch) => {
              const bankChangedSincePrep =
                batch.bankVersionUsed !== hotel.readiness.bankVersion;
              return (
                <div
                  key={batch.id}
                  className="flex flex-col gap-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0a1f3c]">
                        {batch.reference}
                      </span>
                      <StatusBadge tone="gold">Prepared · unpaid</StatusBadge>
                      {bankChangedSincePrep && (
                        <StatusBadge tone="amber">
                          Bank updated (prep v{batch.bankVersionUsed} → current v{hotel.readiness.bankVersion})
                        </StatusBadge>
                      )}
                    </div>
                    <p className="text-xs text-[#5b6472]">
                      Bookings: {batch.bookingRefs.join(", ")} · Prepared{" "}
                      {formatDateTime(batch.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-2 text-base font-bold tabular-nums text-[#111827]">
                      {formatInr(batch.amountPaise)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectBatch(batch.id)}
                      className={BTN_PRIMARY}
                    >
                      Record payment
                    </button>
                    <button
                      type="button"
                      onClick={() => onReleaseBatch(batch.id)}
                      className={BTN_BASE}
                    >
                      Release batch
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 4: Paid Payout History */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <h2 className="text-base font-bold text-[#111827]">
          Recorded payout history ({paidBatches.length})
        </h2>
        {paidBatches.length === 0 ? (
          <p className="mt-2 text-xs text-[#5b6472]">No recorded payouts yet.</p>
        ) : (
          <div className="mt-3 divide-y divide-[#e6e2da]">
            {paidBatches.map((batch) => (
              <div
                key={batch.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#111827]">
                      {batch.reference}
                    </span>
                    <StatusBadge tone="emerald">Paid</StatusBadge>
                    <span className="text-xs text-[#5b6472]">
                      {formatDateOnly(batch.paidDate)} · {batch.transactionReference}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#5b6472]">
                    Bookings ({batch.bookingRefs.length}): {batch.bookingRefs.join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold tabular-nums text-[#111827]">
                    {formatInr(batch.amountPaise)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenStatement(batch.id)}
                    className={BTN_BASE}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Statement
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Guided Deduction Assessment Drawer */}
      <DeductionAssessmentDrawer
        key={assessBooking?.id ?? "ded-none"}
        booking={assessBooking}
        onClose={() => {
          setAssessBooking(null);
          onSetFormDirty(false);
        }}
        onSave={(ded) => {
          if (!assessBooking) return;
          onSaveDeductions(assessBooking.id, ded);
          setAssessBooking(null);
          onSetFormDirty(false);
        }}
      />

      {/* Guided Prepare Payout Confirmation Drawer */}
      <PrototypeDrawer
        open={preparePreviewOpen}
        onClose={() => setPreparePreviewOpen(false)}
        title="Confirm payout batch preparation"
        subtitle={`${hotel.name} · ${selectedReadyBookings.length} booking(s)`}
        badge={<StatusBadge tone="gold">Preview before reservation</StatusBadge>}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4">
            <p className="text-xs font-semibold text-[#5b6472]">Total payout batch</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[#0a1f3c]">
              {formatInr(selectedTotalPaise)}
            </p>
            <p className="mt-1 text-xs text-[#5b6472]">
              Target bank: <strong>{hotel.readiness.bankName}</strong> ({hotel.readiness.accountMasked}) · Bank v{hotel.readiness.bankVersion}
            </p>
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#5b6472]">
              Included bookings
            </h3>
            <div className="mt-2 divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da]">
              {selectedReadyBookings.map((b) => (
                <div
                  key={b.id}
                  className="flex justify-between px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-[#111827]">
                    {b.reference} ({b.guestName})
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatInr(b.netAmountPaise)}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-3 text-xs text-[#755a1a]">
            <strong>Consequence:</strong> Preparing reserves these bookings from new payouts. No external bank transfer happens automatically — you will record payment after manual transfer.
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                const batch = onPreparePayout(selectedReadyBookings.map((b) => b.id));
                setSelectedIds([]);
                setPreparePreviewOpen(false);
                onSelectBatch(batch.id);
              }}
              className={BTN_PRIMARY}
            >
              Confirm & prepare batch
            </button>
            <button
              type="button"
              onClick={() => setPreparePreviewOpen(false)}
              className={BTN_BASE}
            >
              Back
            </button>
          </div>
        </div>
      </PrototypeDrawer>

      {/* Guided Record Payout Payment Drawer */}
      <RecordPayoutPaymentDrawer
        key={activeBatch?.id ?? "pay-none"}
        hotel={hotel}
        batch={activeBatch}
        onClose={() => {
          onSelectBatch(null);
          onSetFormDirty(false);
        }}
        onSubmit={(payload) => {
          if (!activeBatch) return;
          onRecordPayoutPayment(activeBatch.id, payload);
          onSelectBatch(null);
          onSetFormDirty(false);
        }}
        onDirty={(d) =>
          onSetFormDirty(d, activeBatch ? `Payout payment (${activeBatch.reference})` : undefined)
        }
      />
    </div>
  );
}

function DeductionAssessmentDrawer({
  booking,
  onClose,
  onSave,
}: {
  booking: BookingSettlementRow | null;
  onClose: () => void;
  onSave: (ded: DeductionBreakdown) => void;
}) {
  const [draft, setDraft] = useState<DeductionBreakdown | null>(null);
  const [error, setError] = useState("");
  const currentDraft = draft ?? booking?.deductions ?? null;

  if (!booking || !currentDraft) return null;

  const keys: DeductionKey[] = ["commissionTax", "statutory", "gatewayFees", "other"];
  const reviewedCount = keys.filter((k) => currentDraft[k].choice !== "unknown").length;
  const totalDeductionsPaise = keys.reduce(
    (sum, k) =>
      sum +
      (currentDraft[k].choice === "amount"
        ? currentDraft[k].amountPaise ?? 0
        : 0),
    0,
  );

  function save() {
    if (!currentDraft) return;
    if (reviewedCount < 4) {
      setError("Confirm all 4 deduction categories (enter amount or select Not applicable) before saving.");
      return;
    }
    setError("");
    onSave(currentDraft);
    setDraft(null);
  }

  return (
    <PrototypeDrawer
      open={Boolean(booking)}
      onClose={() => {
        setDraft(null);
        onClose();
      }}
      title={`Assess deductions · ${booking.reference}`}
      subtitle={`${booking.guestName} · Gross post-commission payable ${formatInr(booking.netAmountPaise)}`}
    >
      <div className="space-y-4">
        <p className="text-xs leading-5 text-[#5b6472]">
          Helpkey commission ({formatInr(booking.commissionPaise)}) is already applied. Enter only additional deductions here ({reviewedCount}/4 reviewed).
        </p>

        {keys.map((k) => {
          const item = currentDraft[k];
          return (
            <div
              key={k}
              className="space-y-2 rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-3.5"
            >
              <p className="text-xs font-bold text-[#111827]">{DEDUCTION_LABELS[k]}</p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: "not_applicable", label: "Not applicable (₹0)" },
                    { id: "amount", label: "Enter INR amount" },
                    { id: "unknown", label: "Leave unassessed" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...currentDraft,
                        [k]: {
                          choice: opt.id,
                          amountPaise: opt.id === "not_applicable" ? 0 : opt.id === "amount" ? (item.amountPaise ?? 0) : null,
                        },
                      })
                    }
                    className={`min-h-9 rounded-lg border px-3 py-1 text-xs font-semibold ${
                      item.choice === opt.id
                        ? "border-[#0a1f3c] bg-[#0a1f3c] text-white"
                        : "border-[#e6e2da] bg-white text-[#5b6472]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {item.choice === "amount" && (
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={Math.round((item.amountPaise ?? 0) / 100)}
                  onChange={(e) =>
                    setDraft({
                      ...currentDraft,
                      [k]: {
                        choice: "amount",
                        amountPaise: Math.max(0, Math.round(Number(e.target.value || 0) * 100)),
                      },
                    })
                  }
                  aria-label={`${DEDUCTION_LABELS[k]} in INR`}
                  className={INPUT_CLS}
                />
              )}
            </div>
          );
        })}

        <div className="rounded-xl border border-[#e6e2da] bg-white p-3.5 text-xs">
          <div className="flex justify-between">
            <span className="text-[#5b6472]">Reviewed deductions total</span>
            <span className="font-bold tabular-nums">{formatInr(totalDeductionsPaise)}</span>
          </div>
          <div className="mt-1 flex justify-between text-sm">
            <span className="font-semibold text-[#111827]">Resulting payable</span>
            <span className="font-bold tabular-nums text-[#0a1f3c]">
              {formatInr(Math.max(0, booking.netAmountPaise - totalDeductionsPaise))}
            </span>
          </div>
        </div>

        {error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={save} className={BTN_PRIMARY}>
            Save deduction assessment
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(null);
              onClose();
            }}
            className={BTN_BASE}
          >
            Cancel
          </button>
        </div>
      </div>
    </PrototypeDrawer>
  );
}

function RecordPayoutPaymentDrawer({
  hotel,
  batch,
  onClose,
  onSubmit,
  onDirty,
}: {
  hotel: HotelFinanceProfile;
  batch: PayoutBatch | null;
  onClose: () => void;
  onSubmit: (payload: {
    paidDate: string;
    method: "bank_transfer" | "upi" | "cheque" | "other";
    transactionReference: string;
    notes: string;
    acknowledgedBankVersion: number;
  }) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [paidDate, setPaidDate] = useState("2026-11-27");
  const [method, setMethod] = useState<"bank_transfer" | "upi" | "cheque" | "other">("bank_transfer");
  const [ref, setRef] = useState("");
  const [notes, setNotes] = useState("");
  const [bankAck, setBankAck] = useState(false);
  const [stepConfirm, setStepConfirm] = useState(false);
  const [error, setError] = useState("");

  if (!batch) return null;
  const bankChanged = batch.bankVersionUsed !== hotel.readiness.bankVersion;

  function review() {
    if (!paidDate) {
      setError("Payment date is required.");
      return;
    }
    if (ref.trim().length < 4) {
      setError("Enter the bank UTR / external payment reference.");
      return;
    }
    if (bankChanged && !bankAck) {
      setError(
        `Bank account changed from v${batch!.bankVersionUsed} to v${hotel.readiness.bankVersion}. Confirm you paid the current verified account.`,
      );
      return;
    }
    setError("");
    setStepConfirm(true);
  }

  return (
    <PrototypeDrawer
      open={Boolean(batch)}
      onClose={onClose}
      title={`Record payout payment · ${batch.reference}`}
      subtitle={`${hotel.name} · ${formatInr(batch.amountPaise)}`}
      badge={<StatusBadge tone="gold">Prepared · awaiting recording</StatusBadge>}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4 text-xs">
          <p className="font-bold text-[#111827]">
            {hotel.readiness.bankName} · {hotel.readiness.accountMasked} (IFSC {hotel.readiness.ifsc})
          </p>
          <p className="mt-1 text-[#5b6472]">
            Bookings ({batch.bookingRefs.length}): {batch.bookingRefs.join(", ")}
          </p>
        </div>

        {bankChanged && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
            <p className="font-bold">
              Bank-version safety check (Prepared v{batch.bankVersionUsed} → Current v{hotel.readiness.bankVersion})
            </p>
            <p className="mt-1">
              Confirm that remittance went to the current verified account ({hotel.readiness.accountMasked}).
            </p>
            <label className="mt-2 flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={bankAck}
                onChange={(e) => {
                  setBankAck(e.target.checked);
                  onDirty(true);
                }}
              />
              I confirm remittance matches verified bank v{hotel.readiness.bankVersion}
            </label>
          </div>
        )}

        {!stepConfirm ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-[#5b6472]">
                  Hotel-local payment date
                </label>
                <input
                  type="date"
                  value={paidDate}
                  onChange={(e) => {
                    setPaidDate(e.target.value);
                    onDirty(true);
                  }}
                  className={`${INPUT_CLS} mt-1`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5b6472]">
                  Payment method
                </label>
                <select
                  value={method}
                  onChange={(e) => {
                    setMethod(e.target.value as typeof method);
                    onDirty(true);
                  }}
                  className={`${INPUT_CLS} mt-1`}
                >
                  <option value="bank_transfer">Bank transfer (NEFT/IMPS)</option>
                  <option value="upi">UPI</option>
                  <option value="cheque">Cheque</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5b6472]">
                Bank UTR / external reference
              </label>
              <input
                type="text"
                value={ref}
                onChange={(e) => {
                  setRef(e.target.value);
                  onDirty(true);
                }}
                placeholder="e.g. HDFCR52026112700192"
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5b6472]">
                Internal note (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  onDirty(true);
                }}
                placeholder="Settlement batch memo"
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
            {error && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={review} className={BTN_PRIMARY}>
                Review recording
              </button>
              <button type="button" onClick={onClose} className={BTN_BASE}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4">
            <h3 className="text-sm font-bold text-[#111827]">
              Confirm external payout recording
            </h3>
            <p className="text-xs text-[#111827]">
              Hotel: <strong>{hotel.name}</strong> · Amount:{" "}
              <strong className="tabular-nums">{formatInr(batch.amountPaise)}</strong> · Date:{" "}
              <strong>{paidDate}</strong> · Ref: <strong>{ref.trim()}</strong>
            </p>
            <p className="text-xs text-[#755a1a]">
              <strong>Consequence:</strong> Posts immutable payout settlement entries across {batch.bookingRefs.length} booking(s) and generates an owner payout statement. Does not trigger a bank transfer.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onSubmit({
                    paidDate,
                    method,
                    transactionReference: ref.trim(),
                    notes: notes.trim(),
                    acknowledgedBankVersion: hotel.readiness.bankVersion,
                  })
                }
                className={BTN_PRIMARY}
              >
                Confirm payout paid
              </button>
              <button
                type="button"
                onClick={() => setStepConfirm(false)}
                className={BTN_BASE}
              >
                Back to edit
              </button>
            </div>
          </div>
        )}
      </div>
    </PrototypeDrawer>
  );
}

export function HotelDuesTab({
  hotel,
  summary,
  selectedReportId,
  onSelectReport,
  onRecordReportReceipt,
  onLinkExistingReceipt,
  onRejectReport,
  onKeepReportPending,
  onRecordDirectReceipt,
  onCorrectReceipt,
  onSetFormDirty,
}: {
  hotel: HotelFinanceProfile;
  summary: DerivedHotelSummary;
  selectedReportId: string | null;
  onSelectReport: (reportId: string | null) => void;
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
  onSetFormDirty: (dirty: boolean, label?: string) => void;
}) {
  const [reportFilter, setReportFilter] = useState<"pending" | "all">("pending");
  const [directDrawerOpen, setDirectDrawerOpen] = useState(false);
  const [correctingReceipt, setCorrectingReceipt] = useState<DuesReceiptRow | null>(null);

  const collectibleBookings = hotel.bookings.filter(
    (b) => b.stage === "dues_outstanding" && b.remainingDuesPaise > 0,
  );
  const pendingReports = hotel.reports.filter(
    (r) => r.status === "awaiting_verification",
  );
  const shownReports =
    reportFilter === "pending" ? pendingReports : hotel.reports;

  const activeReport =
    hotel.reports.find((r) => r.id === selectedReportId) ?? null;

  return (
    <div className="space-y-6">
      {/* Owner-Reported Payments Verification Queue */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-[#111827]">
                Owner-reported payments
              </h2>
              {pendingReports.length > 0 && (
                <StatusBadge tone="gold">{pendingReports.length} awaiting verification</StatusBadge>
              )}
            </div>
            <p className="mt-1 text-xs text-[#5b6472]">
              Pending reports stay informational and do not reduce hotel dues ({formatInr(summary.duesPaise)}) until verified and recorded.
            </p>
          </div>
          <div className="flex gap-1.5 rounded-xl bg-[#f7f4ee] p-1">
            {(["pending", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setReportFilter(f)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  reportFilter === f
                    ? "bg-[#0a1f3c] text-white"
                    : "text-[#5b6472] hover:text-[#111827]"
                }`}
              >
                {f === "pending"
                  ? `Awaiting verification (${pendingReports.length})`
                  : `All reports (${hotel.reports.length})`}
              </button>
            ))}
          </div>
        </div>

        {shownReports.length === 0 ? (
          <div className="pt-4">
            <EmptyState
              title="No owner payment reports in this view"
              description="Submitted owner remittances appear here for proof inspection, receipt linking, rejection, or exact recording."
            />
          </div>
        ) : (
          <div className="mt-4 divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da]">
            {shownReports.map((rep) => {
              const meta = reportStatusMeta(rep.status);
              return (
                <div
                  key={rep.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0a1f3c]">
                        {rep.reference}
                      </span>
                      <StatusBadge tone={meta.tone} icon={<ToneIcon tone={meta.tone} />}>
                        {meta.label}
                      </StatusBadge>
                      {rep.matchingReceiptId && rep.status === "awaiting_verification" && (
                        <StatusBadge tone="sky" icon={<Link2 className="h-3 w-3" />}>
                          Matches existing receipt
                        </StatusBadge>
                      )}
                      {rep.attachment && (
                        <StatusBadge tone="slate" icon={<Paperclip className="h-3 w-3" />}>
                          Proof attached
                        </StatusBadge>
                      )}
                    </div>
                    <p className="text-xs text-[#5b6472]">
                      {METHOD_LABELS[rep.method]} · {formatDateOnly(rep.paymentDate)} · Ref:{" "}
                      <strong className="text-[#111827]">{rep.transactionReference}</strong> · Submitted by {rep.actorName}
                    </p>
                    {rep.correctionNote && (
                      <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                        <strong>Correction trail preserved:</strong> {rep.correctionNote}
                      </p>
                    )}
                    {rep.unrecordableNote && rep.status === "awaiting_verification" && (
                      <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-900">
                        <strong>Admin pending note:</strong> {rep.unrecordableNote}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-base font-bold tabular-nums text-[#111827]">
                      {formatInr(rep.amountPaise)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectReport(rep.id)}
                      className={rep.status === "awaiting_verification" ? BTN_PRIMARY : BTN_BASE}
                    >
                      {rep.status === "awaiting_verification" ? "Review report" : "View details"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Collectible Dues Bookings + Record Direct Receipt */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              Collectible dues bookings ({collectibleBookings.length})
            </h2>
            <p className="text-xs text-[#5b6472]">
              Oldest-first booking allocation (max 50 bookings per receipt batch). Verified dues:{" "}
              <strong className="tabular-nums text-[#111827]">{formatInr(summary.duesPaise)}</strong>.
            </p>
          </div>
          <button
            type="button"
            disabled={collectibleBookings.length === 0}
            onClick={() => setDirectDrawerOpen(true)}
            className={BTN_PRIMARY}
          >
            Record direct dues receipt
          </button>
        </div>

        {collectibleBookings.length === 0 ? (
          <p className="mt-4 text-xs text-[#5b6472]">
            No outstanding collectible dues for {hotel.name}.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da]">
            {collectibleBookings.map((b) => (
              <div
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-bold text-[#0a1f3c]">
                    {b.reference} · {b.guestName}
                  </p>
                  <p className="text-[#5b6472]">
                    Checkout {formatDateOnly(b.checkoutDate)} · Collected at hotel {formatInr(b.collectedHotelPaise)}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums text-[#755a1a]">
                  {formatInr(b.remainingDuesPaise)} due
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Dues Receipts & Correction Workflow */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <h2 className="text-base font-bold text-[#111827]">
          Dues receipts & corrections ({hotel.duesReceipts.length})
        </h2>
        {hotel.duesReceipts.length === 0 ? (
          <p className="mt-2 text-xs text-[#5b6472]">
            No dues receipts recorded yet for this hotel.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-[#e6e2da] rounded-xl border border-[#e6e2da]">
            {hotel.duesReceipts.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[#111827]">
                      {rec.reference}
                    </span>
                    <StatusBadge
                      tone={
                        rec.status === "corrected"
                          ? "amber"
                          : rec.status === "replacement"
                            ? "sky"
                            : "emerald"
                      }
                    >
                      {rec.status === "corrected"
                        ? "Reversed by correction"
                        : rec.status === "replacement"
                          ? "Replacement receipt"
                          : "Recorded"}
                    </StatusBadge>
                    {rec.linkedReportRef && (
                      <StatusBadge tone="slate">
                        Report {rec.linkedReportRef}
                      </StatusBadge>
                    )}
                  </div>
                  <p className="text-[#5b6472]">
                    {METHOD_LABELS[rec.method]} · {formatDateOnly(rec.paymentDate)} · Ref:{" "}
                    <strong className="text-[#111827]">{rec.transactionReference}</strong>
                  </p>
                  <p className="text-[#5b6472]">
                    Allocations:{" "}
                    {rec.allocations
                      .map((a) => `${a.bookingRef} (${formatInr(a.appliedPaise)})`)
                      .join(", ")}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-bold tabular-nums text-[#111827]">
                    {formatInr(rec.amountPaise)}
                  </span>
                  {rec.status !== "corrected" && (
                    <button
                      type="button"
                      onClick={() => setCorrectingReceipt(rec)}
                      className={BTN_BASE}
                    >
                      Correct recording
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Report Verification Side Panel */}
      <ReportVerificationDrawer
        key={activeReport?.id ?? "rep-none"}
        hotel={hotel}
        report={activeReport}
        collectibleBookings={collectibleBookings}
        onClose={() => {
          onSelectReport(null);
          onSetFormDirty(false);
        }}
        onRecordExact={(id) => {
          onRecordReportReceipt(id);
          onSelectReport(null);
          onSetFormDirty(false);
        }}
        onLinkExisting={(id, recId) => {
          onLinkExistingReceipt(id, recId);
          onSelectReport(null);
          onSetFormDirty(false);
        }}
        onReject={(id, reason) => {
          onRejectReport(id, reason);
          onSelectReport(null);
          onSetFormDirty(false);
        }}
        onKeepPending={(id, note) => {
          onKeepReportPending(id, note);
          onSetFormDirty(false);
        }}
        onDirty={(d) =>
          onSetFormDirty(d, activeReport ? `Report review (${activeReport.reference})` : undefined)
        }
      />

      {/* Direct Dues Receipt Drawer */}
      <DirectReceiptDrawer
        open={directDrawerOpen}
        hotel={hotel}
        collectibleBookings={collectibleBookings}
        onClose={() => setDirectDrawerOpen(false)}
        onSubmit={(payload) => {
          onRecordDirectReceipt(payload);
          setDirectDrawerOpen(false);
        }}
      />

      {/* Correct Receipt Drawer */}
      <CorrectReceiptDrawer
        receipt={correctingReceipt}
        onClose={() => setCorrectingReceipt(null)}
        onConfirm={(id, reason) => {
          onCorrectReceipt(id, reason);
          setCorrectingReceipt(null);
        }}
      />
    </div>
  );
}

function ReportVerificationDrawer({
  hotel,
  report,
  collectibleBookings,
  onClose,
  onRecordExact,
  onLinkExisting,
  onReject,
  onKeepPending,
  onDirty,
}: {
  hotel: HotelFinanceProfile;
  report: OwnerDuesReport | null;
  collectibleBookings: BookingSettlementRow[];
  onClose: () => void;
  onRecordExact: (reportId: string) => void;
  onLinkExisting: (reportId: string, receiptId: string) => void;
  onReject: (reportId: string, reason: string) => void;
  onKeepPending: (reportId: string, explanation: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [actionMode, setActionMode] = useState<
    "inspect" | "confirm_record" | "reject" | "unrecordable"
  >("inspect");
  const [rejectReason, setRejectReason] = useState("");
  const [pendingNote, setPendingNote] = useState("");
  const [err, setErr] = useState("");

  // Compute exact oldest-first allocation preview (max 50 bookings)
  const { previewAllocations, unallocatedRemainderPaise } = useMemo(() => {
    const items: {
      bookingId: string;
      bookingRef: string;
      appliedPaise: number;
      afterPaise: number;
    }[] = [];
    let left = report?.amountPaise ?? 0;
    for (const b of collectibleBookings.slice(0, 50)) {
      if (left <= 0) break;
      const applied = Math.min(left, b.remainingDuesPaise);
      if (applied > 0) {
        left -= applied;
        items.push({
          bookingId: b.id,
          bookingRef: b.reference,
          appliedPaise: applied,
          afterPaise: b.remainingDuesPaise - applied,
        });
      }
    }
    return { previewAllocations: items, unallocatedRemainderPaise: left };
  }, [collectibleBookings, report?.amountPaise]);

  if (!report) return null;

  const matchingReceipt = report.matchingReceiptId
    ? hotel.duesReceipts.find((r) => r.id === report.matchingReceiptId) ?? null
    : null;
  const canRecordExact =
    report.status === "awaiting_verification" &&
    unallocatedRemainderPaise === 0 &&
    previewAllocations.length > 0 &&
    !matchingReceipt;

  return (
    <PrototypeDrawer
      open={Boolean(report)}
      onClose={() => {
        setActionMode("inspect");
        onClose();
      }}
      title={`Verify report · ${report.reference}`}
      subtitle={`${hotel.name} · Submitted ${formatDateTime(report.submittedAt)}`}
      badge={
        <StatusBadge tone={reportStatusMeta(report.status).tone}>
          {reportStatusMeta(report.status).label}
        </StatusBadge>
      }
      wide
    >
      <div className="space-y-5">
        <div className="grid gap-3 rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4 sm:grid-cols-2">
          <div>
            <p className="text-xs text-[#5b6472]">Reported exact amount</p>
            <p className="text-2xl font-bold tabular-nums text-[#0a1f3c]">
              {formatInr(report.amountPaise)}
            </p>
            <p className="mt-1 text-xs text-[#5b6472]">
              Admins record the exact submitted amount. Incorrect amounts must be rejected and resubmitted.
            </p>
          </div>
          <div className="space-y-1 text-xs">
            <p>
              <span className="text-[#5b6472]">Method:</span>{" "}
              <strong className="text-[#111827]">{METHOD_LABELS[report.method]}</strong>
            </p>
            <p>
              <span className="text-[#5b6472]">Payment date:</span>{" "}
              <strong className="text-[#111827]">{formatDateOnly(report.paymentDate)}</strong>
            </p>
            <p>
              <span className="text-[#5b6472]">Reference:</span>{" "}
              <strong className="text-[#111827]">{report.transactionReference}</strong>
            </p>
            <p>
              <span className="text-[#5b6472]">Submitted by:</span>{" "}
              <strong className="text-[#111827]">{report.actorName}</strong> ({report.actorEmail})
            </p>
          </div>
        </div>

        {report.note && (
          <div className="rounded-xl border border-[#e6e2da] bg-white p-3.5 text-xs">
            <span className="font-semibold text-[#5b6472]">Owner note: </span>
            <span className="text-[#111827]">{report.note}</span>
          </div>
        )}

        {/* Private Proof Preview */}
        <div className="rounded-xl border border-[#e6e2da] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0a1f3c]">
              Payment proof attachment (private storage)
            </h3>
            {report.attachment && (
              <span className="font-mono text-[11px] text-[#5b6472]">
                SHA-256 {report.attachment.sha256Short}
              </span>
            )}
          </div>
          {report.attachment ? (
            <div className="mt-3 rounded-xl border border-[#e6e2da] bg-[#f7f4ee] p-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#e6e2da] pb-2 text-xs">
                <span className="font-bold text-[#111827]">
                  <Paperclip className="mr-1.5 inline h-3.5 w-3.5" />
                  {report.attachment.filename}
                </span>
                <span className="text-[#5b6472]">
                  {Math.round(report.attachment.sizeBytes / 1024)} KB · Verified magic bytes
                </span>
              </div>
              <div className="mt-2.5 space-y-1 font-mono text-xs text-[#111827]">
                {report.attachment.previewSummary.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[#5b6472]">
              No attachment uploaded with this report. Verify against bank settlement statement before recording.
            </p>
          )}
        </div>

        {/* Matching Existing Receipt Alert */}
        {report.status === "awaiting_verification" && matchingReceipt && (
          <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-950">
            <p className="font-bold">
              Already-recorded matching receipt found: {matchingReceipt.reference}
            </p>
            <p>
              Hotel, method ({METHOD_LABELS[matchingReceipt.method]}), reference ({matchingReceipt.transactionReference}), amount ({formatInr(matchingReceipt.amountPaise)}), and payment date ({formatDateOnly(matchingReceipt.paymentDate)}) all match. Link this report without creating a duplicate receipt.
            </p>
            <button
              type="button"
              onClick={() => onLinkExisting(report.id, matchingReceipt.id)}
              className={BTN_PRIMARY}
            >
              <Link2 className="h-3.5 w-3.5" />
              Link report to {matchingReceipt.reference}
            </button>
          </div>
        )}

        {/* Confirmation / Rejection / Unrecordable Controls */}
        {report.status === "awaiting_verification" && (
          <>
            {actionMode === "inspect" && (
              <div className="flex flex-wrap gap-2">
                {canRecordExact && (
                  <button
                    type="button"
                    onClick={() => setActionMode("confirm_record")}
                    className={BTN_PRIMARY}
                  >
                    Preview oldest-first allocation & record
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActionMode("reject");
                    onDirty(true);
                  }}
                  className={BTN_BASE}
                >
                  Reject report
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionMode("unrecordable");
                    onDirty(true);
                  }}
                  className={BTN_BASE}
                >
                  Keep pending (unrecordable)
                </button>
              </div>
            )}

            {actionMode === "confirm_record" && (
              <div className="space-y-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4">
                <h4 className="text-sm font-bold text-[#111827]">
                  Confirm exact receipt recording ({formatInr(report.amountPaise)})
                </h4>
                <p className="text-xs text-[#5b6472]">
                  Oldest collectible dues bookings first (up to 50 bookings):
                </p>
                <div className="space-y-1.5">
                  {previewAllocations.map((a) => (
                    <div
                      key={a.bookingId}
                      className="flex justify-between rounded-lg border border-[#e6e2da] bg-white px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#0a1f3c]">
                        {a.bookingRef}
                      </span>
                      <span className="tabular-nums">
                        Apply <strong>{formatInr(a.appliedPaise)}</strong> · Remaining{" "}
                        {formatInr(a.afterPaise)}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-[#755a1a]">
                  <strong>Consequence:</strong> Atomically creates dues receipt, posts journal entries, marks report <strong>Recorded</strong>, and sends an owner notification.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onRecordExact(report.id)}
                    className={BTN_PRIMARY}
                  >
                    Confirm & record receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionMode("inspect")}
                    className={BTN_BASE}
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            {actionMode === "reject" && (
              <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
                <h4 className="text-sm font-bold text-rose-950">
                  Reject owner payment report
                </h4>
                <p className="text-xs text-rose-900">
                  Owners can copy a rejected report into a new draft. Explain clearly why this report cannot be verified.
                </p>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. UTR does not match Helpkey HDFC statement or amount is incorrect."
                  className={INPUT_CLS}
                />
                {err && <p className="text-xs font-semibold text-rose-800">{err}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (rejectReason.trim().length < 6) {
                        setErr("Enter an owner-visible rejection reason.");
                        return;
                      }
                      onReject(report.id, rejectReason.trim());
                    }}
                    className="inline-flex min-h-10 items-center justify-center rounded-xl border border-rose-700 bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
                  >
                    Confirm rejection
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActionMode("inspect");
                      onDirty(false);
                    }}
                    className={BTN_BASE}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {actionMode === "unrecordable" && (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                <h4 className="text-sm font-bold text-amber-950">
                  Keep pending with admin explanation
                </h4>
                <p className="text-xs text-amber-900">
                  Use when verification is blocked by bank statement lag or allocation mismatch without rejecting yet. Never alters the submitted amount.
                </p>
                <input
                  type="text"
                  value={pendingNote}
                  onChange={(e) => setPendingNote(e.target.value)}
                  placeholder="e.g. Waiting for ICICI settlement batch advice on Monday"
                  className={INPUT_CLS}
                />
                {err && <p className="text-xs font-semibold text-rose-800">{err}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (pendingNote.trim().length < 5) {
                        setErr("Enter a brief admin explanation.");
                        return;
                      }
                      onKeepPending(report.id, pendingNote.trim());
                      setActionMode("inspect");
                    }}
                    className={BTN_GOLD}
                  >
                    Save pending explanation
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActionMode("inspect");
                      onDirty(false);
                    }}
                    className={BTN_BASE}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </PrototypeDrawer>
  );
}

function DirectReceiptDrawer({
  open,
  hotel,
  collectibleBookings,
  onClose,
  onSubmit,
}: {
  open: boolean;
  hotel: HotelFinanceProfile;
  collectibleBookings: BookingSettlementRow[];
  onClose: () => void;
  onSubmit: (payload: {
    amountPaise: number;
    paymentDate: string;
    method: DuesMethod;
    transactionReference: string;
  }) => void;
}) {
  const maxCollectiblePaise = collectibleBookings
    .slice(0, 50)
    .reduce((sum, b) => sum + b.remainingDuesPaise, 0);
  const [amountInr, setAmountInr] = useState(() =>
    String(Math.round(maxCollectiblePaise / 100)),
  );
  const [paymentDate, setPaymentDate] = useState("2026-11-27");
  const [method, setMethod] = useState<DuesMethod>("bank_transfer");
  const [ref, setRef] = useState("");
  const [error, setError] = useState("");

  function submit() {
    const paise = Math.round(Number(amountInr || 0) * 100);
    if (paise <= 0 || paise > maxCollectiblePaise) {
      setError(`Amount must be between ₹1 and ${formatInr(maxCollectiblePaise)}.`);
      return;
    }
    if (ref.trim().length < 4) {
      setError("Enter a valid transaction reference.");
      return;
    }
    setError("");
    onSubmit({
      amountPaise: paise,
      paymentDate,
      method,
      transactionReference: ref.trim(),
    });
  }

  return (
    <PrototypeDrawer
      open={open}
      onClose={onClose}
      title="Record direct dues receipt"
      subtitle={`${hotel.name} · Max 50 oldest collectible bookings (${formatInr(maxCollectiblePaise)})`}
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-[#5b6472]">
            Amount received (INR)
          </label>
          <input
            type="number"
            min={1}
            value={amountInr}
            onChange={(e) => setAmountInr(e.target.value)}
            className={`${INPUT_CLS} mt-1`}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-[#5b6472]">
              Payment date
            </label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className={`${INPUT_CLS} mt-1`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5b6472]">
              Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as DuesMethod)}
              className={`${INPUT_CLS} mt-1`}
            >
              {Object.entries(METHOD_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#5b6472]">
            Bank / UPI reference
          </label>
          <input
            type="text"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder="e.g. UTR-99401201"
            className={`${INPUT_CLS} mt-1`}
          />
        </div>
        {error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={submit} className={BTN_PRIMARY}>
            Allocate & record receipt
          </button>
          <button type="button" onClick={onClose} className={BTN_BASE}>
            Cancel
          </button>
        </div>
      </div>
    </PrototypeDrawer>
  );
}

function CorrectReceiptDrawer({
  receipt,
  onClose,
  onConfirm,
}: {
  receipt: DuesReceiptRow | null;
  onClose: () => void;
  onConfirm: (receiptId: string, reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  if (!receipt) return null;

  return (
    <PrototypeDrawer
      open={Boolean(receipt)}
      onClose={onClose}
      title={`Correct recording · ${receipt.reference}`}
      subtitle={`Reverses ${formatInr(receipt.amountPaise)} receipt and restores booking dues`}
      badge={<StatusBadge tone="amber">Correction review</StatusBadge>}
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <strong>Consequence:</strong> Reverses the full receipt allocation and restores dues across{" "}
          {receipt.allocations.map((a) => a.bookingRef).join(", ")}. The original receipt and this correction remain permanently in history.
          {receipt.linkedReportRef && (
            <span className="mt-1 block">
              Linked owner report <strong>{receipt.linkedReportRef}</strong> stays{" "}
              <strong>Recorded</strong> and records this correction history.
            </span>
          )}
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#5b6472]">
            Correction reason (required)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain why this receipt is being corrected…"
            className={`${INPUT_CLS} mt-1`}
          />
        </div>
        {error && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              if (reason.trim().length < 5) {
                setError("Enter a clear correction reason.");
                return;
              }
              onConfirm(receipt.id, reason.trim());
              setReason("");
            }}
            className={BTN_PRIMARY}
          >
            Confirm correction
          </button>
          <button type="button" onClick={onClose} className={BTN_BASE}>
            Cancel
          </button>
        </div>
      </div>
    </PrototypeDrawer>
  );
}

export function HotelSettingsTab({
  hotel,
  globalPolicy,
  onSaveOverrides,
  onUpdateReadiness,
  onSetFormDirty,
}: {
  hotel: HotelFinanceProfile;
  globalPolicy: FinancePolicyValues;
  onSaveOverrides: (
    overrides: PolicyOverrideMap,
    values: FinancePolicyValues,
    reason: string,
  ) => void;
  onUpdateReadiness: (action: "verify_all" | "request_bank_update") => void;
  onSetFormDirty: (dirty: boolean, label?: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [overrides, setOverrides] = useState<PolicyOverrideMap>(
    hotel.policyOverrides,
  );
  const [values, setValues] = useState<FinancePolicyValues>(hotel.policyValues);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [bankRevealed, setBankRevealed] = useState(false);

  const readyMeta = readinessMeta(hotel.readiness.status);

  function startEdit() {
    setOverrides(hotel.policyOverrides);
    setValues(hotel.policyValues);
    setReason("");
    setError("");
    setEditing(true);
    onSetFormDirty(true, `${hotel.name} policy overrides`);
  }

  function save() {
    if (reason.trim().length < 5) {
      setError("Provide an audit reason for hotel policy override changes.");
      return;
    }
    const merged: FinancePolicyValues = {
      ...globalPolicy,
      commissionBasisPoints: overrides.commissionBasisPoints
        ? values.commissionBasisPoints
        : globalPolicy.commissionBasisPoints,
      payoutDelayDays: overrides.payoutDelayDays
        ? values.payoutDelayDays
        : globalPolicy.payoutDelayDays,
      minimumPayoutPaise: overrides.minimumPayoutPaise
        ? values.minimumPayoutPaise
        : globalPolicy.minimumPayoutPaise,
      payoutWeekday: overrides.payoutWeekday
        ? values.payoutWeekday
        : globalPolicy.payoutWeekday,
    };
    onSaveOverrides(overrides, merged, reason.trim());
    setEditing(false);
    onSetFormDirty(false);
  }

  return (
    <div className="space-y-6">
      {/* Bank & Business Payout Readiness */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#c6973e]" />
              <h2 className="text-base font-bold text-[#111827]">
                Business & bank payout readiness
              </h2>
              <StatusBadge tone={readyMeta.tone}>{readyMeta.label}</StatusBadge>
            </div>
            <p className="mt-1 text-xs text-[#5b6472]">
              Full bank numbers remain masked unless explicitly revealed (audit-logged). Current bank version: <strong>v{hotel.readiness.bankVersion}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setBankRevealed((r) => !r)}
              className={BTN_BASE}
            >
              {bankRevealed ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  Hide account number
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Reveal account (logged)
                </>
              )}
            </button>
            {hotel.readiness.status !== "ready" && (
              <button
                type="button"
                onClick={() => onUpdateReadiness("verify_all")}
                className={BTN_PRIMARY}
              >
                Mark bank & business verified
              </button>
            )}
            {hotel.readiness.status === "ready" && (
              <button
                type="button"
                onClick={() => onUpdateReadiness("request_bank_update")}
                className={BTN_BASE}
              >
                Flag for bank update
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4 text-xs space-y-1.5">
            <p className="font-bold uppercase tracking-wide text-[#0a1f3c]">
              Business KYC entity
            </p>
            <p className="text-sm font-bold text-[#111827]">
              {hotel.readiness.legalName}
            </p>
            <p className="text-[#5b6472]">GSTIN: {hotel.readiness.gstin ?? "Not provided"}</p>
            <p className="text-[#5b6472]">{hotel.readiness.businessAddress}</p>
            <p className="text-[#5b6472]">{hotel.readiness.businessNote}</p>
          </div>
          <div className="rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4 text-xs space-y-1.5">
            <p className="font-bold uppercase tracking-wide text-[#0a1f3c]">
              Settlement bank account (v{hotel.readiness.bankVersion})
            </p>
            <p className="text-sm font-bold text-[#111827]">
              {hotel.readiness.bankName}
            </p>
            <p className="text-[#5b6472]">Holder: {hotel.readiness.bankHolder}</p>
            <p className="text-[#5b6472]">
              Account:{" "}
              <strong className="font-mono text-[#111827]">
                {bankRevealed
                  ? hotel.readiness.fullAccountForAudit
                  : hotel.readiness.accountMasked}
              </strong>{" "}
              · IFSC: <strong className="font-mono">{hotel.readiness.ifsc}</strong>
            </p>
            <p className="text-[#5b6472]">
              Verified: {hotel.readiness.verifiedAt ? formatDateTime(hotel.readiness.verifiedAt) : "Pending verification"}
            </p>
          </div>
        </div>
      </section>

      {/* Per-Hotel Policy Overrides vs Global Defaults */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              Hotel policy overrides vs inherited global defaults
            </h2>
            <p className="mt-1 text-xs text-[#5b6472]">
              Overrides apply only to {hotel.name}; unset fields automatically inherit Workspace Global Settings.
            </p>
          </div>
          {!editing ? (
            <button type="button" onClick={startEdit} className={BTN_PRIMARY}>
              Edit hotel overrides
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  onSetFormDirty(false);
                }}
                className={BTN_BASE}
              >
                Cancel
              </button>
              <button type="button" onClick={save} className={BTN_PRIMARY}>
                Save hotel overrides
              </button>
            </div>
          )}
        </div>

        <div className="mt-4 divide-y divide-[#e6e2da] text-xs">
          {/* Commission */}
          <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-[#111827]">Marketplace commission (%)</p>
              <p className="text-[#5b6472]">
                Global default: {(globalPolicy.commissionBasisPoints / 100).toFixed(2)}%
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge tone={overrides.commissionBasisPoints ? "gold" : "slate"}>
                {overrides.commissionBasisPoints ? "Hotel override" : "Inherited"}
              </StatusBadge>
              {editing ? (
                <>
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(overrides.commissionBasisPoints)}
                      onChange={(e) =>
                        setOverrides((o) => ({
                          ...o,
                          commissionBasisPoints: e.target.checked,
                        }))
                      }
                    />
                    Override
                  </label>
                  {overrides.commissionBasisPoints && (
                    <input
                      type="number"
                      step="0.5"
                      value={values.commissionBasisPoints / 100}
                      onChange={(e) =>
                        setValues((v) => ({
                          ...v,
                          commissionBasisPoints: Math.round(Number(e.target.value || 0) * 100),
                        }))
                      }
                      className="w-28 rounded-xl border border-[#e6e2da] px-3 py-1.5 text-sm font-semibold"
                    />
                  )}
                </>
              ) : (
                <span className="text-sm font-bold text-[#111827]">
                  {(hotel.policyValues.commissionBasisPoints / 100).toFixed(2)}%
                </span>
              )}
            </div>
          </div>

          {/* Waiting period */}
          <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-[#111827]">Waiting period after checkout</p>
              <p className="text-[#5b6472]">
                Global default: {globalPolicy.payoutDelayDays} days
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge tone={overrides.payoutDelayDays ? "gold" : "slate"}>
                {overrides.payoutDelayDays ? "Hotel override" : "Inherited"}
              </StatusBadge>
              {editing ? (
                <>
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(overrides.payoutDelayDays)}
                      onChange={(e) =>
                        setOverrides((o) => ({
                          ...o,
                          payoutDelayDays: e.target.checked,
                        }))
                      }
                    />
                    Override
                  </label>
                  {overrides.payoutDelayDays && (
                    <input
                      type="number"
                      min={0}
                      value={values.payoutDelayDays}
                      onChange={(e) =>
                        setValues((v) => ({
                          ...v,
                          payoutDelayDays: Number(e.target.value || 0),
                        }))
                      }
                      className="w-24 rounded-xl border border-[#e6e2da] px-3 py-1.5 text-sm font-semibold"
                    />
                  )}
                </>
              ) : (
                <span className="text-sm font-bold text-[#111827]">
                  {hotel.policyValues.payoutDelayDays} days
                </span>
              )}
            </div>
          </div>

          {/* Minimum payout */}
          <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold text-[#111827]">Minimum payout threshold</p>
              <p className="text-[#5b6472]">
                Global default: {formatInr(globalPolicy.minimumPayoutPaise)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge tone={overrides.minimumPayoutPaise ? "gold" : "slate"}>
                {overrides.minimumPayoutPaise ? "Hotel override" : "Inherited"}
              </StatusBadge>
              {editing ? (
                <>
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(overrides.minimumPayoutPaise)}
                      onChange={(e) =>
                        setOverrides((o) => ({
                          ...o,
                          minimumPayoutPaise: e.target.checked,
                        }))
                      }
                    />
                    Override
                  </label>
                  {overrides.minimumPayoutPaise && (
                    <input
                      type="number"
                      step={100}
                      value={values.minimumPayoutPaise / 100}
                      onChange={(e) =>
                        setValues((v) => ({
                          ...v,
                          minimumPayoutPaise: Math.round(Number(e.target.value || 0) * 100),
                        }))
                      }
                      className="w-28 rounded-xl border border-[#e6e2da] px-3 py-1.5 text-sm font-semibold"
                    />
                  )}
                </>
              ) : (
                <span className="text-sm font-bold tabular-nums text-[#111827]">
                  {formatInr(hotel.policyValues.minimumPayoutPaise)}
                </span>
              )}
            </div>
          </div>
        </div>

        {editing && (
          <div className="mt-4 space-y-2 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4">
            <label className="block text-xs font-bold text-[#755a1a]">
              Audit reason (required)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why hotel override settings are changing…"
              className={INPUT_CLS}
            />
            {error && <p className="text-xs font-semibold text-rose-800">{error}</p>}
          </div>
        )}
      </section>

      {/* Hotel Change History */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex items-center gap-2 border-b border-[#e6e2da] pb-3">
          <History className="h-4 w-4 text-[#c6973e]" />
          <h3 className="text-sm font-bold text-[#111827]">
            Hotel override change history
          </h3>
        </div>
        {hotel.policyHistory.length === 0 ? (
          <p className="mt-3 text-xs text-[#5b6472]">
            No hotel-specific overrides recorded yet; using global defaults.
          </p>
        ) : (
          <div className="divide-y divide-[#e6e2da]">
            {hotel.policyHistory.map((ev) => (
              <div key={ev.id} className="py-3 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-[#0a1f3c]">
                    Revision #{ev.revision} · {ev.actorName}
                  </span>
                  <span className="text-[#5b6472]">{formatDateTime(ev.createdAt)}</span>
                </div>
                <p className="mt-1 font-semibold text-[#111827]">{ev.summary}</p>
                <p className="text-[#5b6472]">Reason: {ev.reason}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
