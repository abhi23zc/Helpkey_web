"use client";
import { EnforcementNotice } from "@/components/dues/enforcement-notice";

import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link2,
  Loader2,
  Paperclip,
  Printer,
  ShieldAlert,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import type { readPayouts, previewPayout } from "@/lib/payouts/service";
import type { Confirmation, readDues } from "@/lib/dues/service";
import type { Deductions } from "@/lib/payouts/deductions";
import { AssessmentEditor } from "@/components/payouts/deduction-editor";
import { FinanceWorkspace } from "@/components/finance-settings/workspace";
import { ReadinessWorkspace } from "@/components/payouts/readiness-workspace";
import {
  formatHotelDate,
  formatInr,
  formatMethod,
  reportStatusPresentation,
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

type PayoutsView = Awaited<ReturnType<typeof readPayouts>>;
type PayoutPosition = PayoutsView["positions"][number];
type PayoutRecord = PayoutsView["payouts"][number];
type PayoutReview = Awaited<ReturnType<typeof previewPayout>>;

type DuesView = Awaited<ReturnType<typeof readDues>>;
type DuesReportItem = NonNullable<DuesView["reports"]>[number];
type DuesReceiptItem = NonNullable<DuesView["payments"]>[number];

const reserved = (p: PayoutPosition | undefined) =>
  !!p?.reservation && p.reservation.status !== "released";
const isReadyPosition = (p: PayoutPosition) => p.eligible && !reserved(p);

export function HotelPayoutsTab({
  propertyId,
  selectedPayoutId,
  selectedBookingId,
  onSelectBooking,
  onSelectPayout,
  onSetDirty,
}: {
  propertyId: string;
  selectedPayoutId: string | null;
  selectedBookingId: string | null;
  onSelectBooking: (id: string | null) => void;
  onSelectPayout: (payoutId: string | null) => void;
  onSetDirty: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assessBooking, setAssessBooking] = useState<PayoutPosition | null>(null);
  const [preview, setPreview] = useState<{
    review: PayoutReview;
    bookingIds: string[];
    sourceFingerprint: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const reqRef = useRef<{ payload: string; id: string } | null>(null);
  const commandLock = useRef(false);

  const query = useQuery({
    queryKey: ["admin-finances", "payouts", propertyId],
    queryFn: ({ signal }) =>
      apiFetch<PayoutsView>(
        `/api/admin/payouts?propertyId=${encodeURIComponent(propertyId)}`,
        { cache: "no-store", signal },
      ),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const data = query.data;
  const positions = data?.positions ?? [];
  const needsAssessment = positions.filter(
    (p) => !(p.assessmentBlockers ?? p.baseReasons).length && (!p.duesRecovery || p.deductionsPaise === null) && !isReadyPosition(p) && !reserved(p),
  );
  const readyPositions = positions.filter(isReadyPosition);
  const payouts = data?.payouts ?? [];
  const preparedPayouts = payouts.filter((p) => p.status === "Prepared");
  const historyPayouts = payouts.filter((p) => p.status !== "Prepared");

  // Compute live source fingerprint across previewed bookings so background refreshes invalidate changed previews
  const currentPreviewSourceFingerprint = useMemo(() => {
    if (!preview || !data) return "";
    return preview.bookingIds
      .map((id) => {
        const pos = data.positions.find((p) => p.bookingId === id);
        return `${id}:${pos?.fingerprint ?? "missing"}:${pos?.eligible ?? false}:${reserved(pos as PayoutPosition)}`;
      })
      .join("|");
  }, [preview, data]);

  const previewStale = Boolean(
    preview &&
      currentPreviewSourceFingerprint &&
      currentPreviewSourceFingerprint !== preview.sourceFingerprint,
  );

  const queuedAssessment = positions.find((p) => p.bookingId === selectedBookingId) ?? null;
  const assessmentPosition = assessBooking ?? queuedAssessment;

  const activePayout =
    payouts.find((p) => p.id === selectedPayoutId) ?? null;

  async function sendCommand(body: Record<string, unknown>) {
    if (commandLock.current) return false;
    commandLock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const payload = JSON.stringify(body);
    if (reqRef.current?.payload !== payload) {
      reqRef.current = { payload, id: crypto.randomUUID() };
    }
    try {
      await apiFetch(
        `/api/admin/payouts/commands?propertyId=${encodeURIComponent(propertyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, requestId: reqRef.current.id }),
        },
      );
      reqRef.current = null;
      await client.invalidateQueries({ queryKey: ["admin-finances"] });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Payout action failed.");
      return false;
    } finally {
      commandLock.current = false;
      setBusy(false);
    }
  }

  async function handleSaveAssessment(pos: PayoutPosition, items: Deductions) {
    const ok = await sendCommand({
      action: "assess",
      bookingId: pos.bookingId,
      expectedVersion: pos.assessment?.version ?? 0,
      items,
    });
    if (ok) {
      setAssessBooking(null);
      onSelectBooking(null);
      onSetDirty(false);
      setNotice(`Deduction assessment saved for ${pos.reference}.`);
    }
  }

  async function handlePreviewPrepare() {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch<PayoutReview>(
        `/api/admin/payouts/preview?propertyId=${encodeURIComponent(propertyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bookingIds: selectedIds }),
        },
      );
      const fp = selectedIds
        .map((id) => {
          const pos = positions.find((p) => p.bookingId === id);
          return `${id}:${pos?.fingerprint ?? "missing"}:${pos?.eligible ?? false}:${reserved(pos as PayoutPosition)}`;
        })
        .join("|");
      setPreview({
        review: res,
        bookingIds: [...selectedIds],
        sourceFingerprint: fp,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to preview payout.");
    } finally {
      commandLock.current = false;
      setBusy(false);
    }
  }

  async function handleConfirmPrepare() {
    if (!preview) return;
    const ok = await sendCommand({
      action: "prepare",
      bookingIds: preview.bookingIds,
      expectedReviewFingerprint: preview.review.reviewFingerprint,
    });
    if (ok) {
      setPreview(null);
      setSelectedIds([]);
      setNotice("Payout batch prepared and bookings reserved.");
    }
  }

  if (query.isLoading) {
    return <div className="h-56 animate-pulse rounded-2xl border border-line bg-white" />;
  }
  if (query.isError) {
    return (
      <ErrorNotice
        message={query.error.message}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const selectedPaise = readyPositions
    .filter((p) => selectedIds.includes(p.bookingId))
    .reduce((n, p) => n + Math.max(0, p.finalPaise ?? 0), 0);

  return (
    <div className="space-y-6">
      {error && <ErrorNotice message={error} />}
      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          {notice}
        </div>
      )}

      {/* 1. Needs deduction assessment */}
      {needsAssessment.length > 0 && (
        <section className="rounded-2xl border border-[#e5c983] bg-[#fdfaf2] p-4 sm:p-5">
          <h2 className="text-base font-bold text-ink">
            Assess deductions ({needsAssessment.length})
          </h2>
          <p className="mt-1 text-xs text-muted">
            Review statutory, tax, gateway, and other deductions before preparing payouts.
          </p>
          <div className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
            {needsAssessment.map((p) => (
              <div
                key={p.bookingId}
                className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-xs">
                  <p className="text-sm font-bold text-navy-900">{p.reference}</p>
                  <p className="text-muted">
                    Before unassessed deductions:{" "}
                    <strong className="tabular-nums text-ink">
                      {formatInr(p.grossPaise)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssessBooking(p);
                  }}
                  className={BTN_BASE}
                >
                  Assess deductions
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. Ready to prepare */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 className="text-base font-bold text-ink">
              Ready for payout batch ({readyPositions.length})
            </h2>
            <p className="text-xs text-muted">
              Select up to 50 bookings. Preparing reserves balances without triggering an automatic bank transfer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-bold tabular-nums text-navy-900">
              {selectedIds.length}/50 · {formatInr(selectedPaise)}
            </span>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0 || selectedIds.length > 50}
              onClick={() => void handlePreviewPrepare()}
              className={BTN_PRIMARY}
            >
              Preview payout batch
            </button>
          </div>
        </div>

        {readyPositions.length === 0 ? (
          <div className="pt-4">
            <EmptyNotice
              title="No bookings ready for new batch"
              description="Bookings appear here once checkout, waiting period, and deduction assessments are complete."
            />
          </div>
        ) : (
          <div className="mt-4 divide-y divide-line rounded-xl border border-line">
            {readyPositions.map((p) => {
              const checked = selectedIds.includes(p.bookingId);
              return (
                <label
                  key={p.bookingId}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-3.5 hover:bg-[#faf8f3]"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(p.bookingId)
                            ? prev.filter((x) => x !== p.bookingId)
                            : [...prev, p.bookingId],
                        )
                      }
                      className="mt-1 h-4 w-4 accent-navy-900"
                    />
                    <div className="text-xs">
                      <p className="text-sm font-bold text-navy-900">{p.reference}</p>
                      <p className="text-muted">
                        Checkout {formatHotelDate(p.checkoutAt)} · Deductions{" "}
                        {formatInr(p.deductionsPaise)}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold tabular-nums text-ink">
                    {formatInr(p.finalPaise)}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Prepared payouts awaiting recording */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <h2 className="text-base font-bold text-ink">
          Prepared · payment not yet recorded ({preparedPayouts.length})
        </h2>
        {preparedPayouts.length === 0 ? (
          <p className="mt-2 text-xs text-muted">No prepared unpaid batches.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {preparedPayouts.map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-navy-900">
                      {p.reference}
                    </span>
                    <StatusBadge tone="gold">Prepared · unpaid</StatusBadge>
                    {p.bankAcknowledgementRequired && (
                      <StatusBadge tone="amber">Bank updated</StatusBadge>
                    )}
                  </div>
                  <p className="text-muted">
                    {p.bookings.length} booking(s) · Prepared {formatHotelDate(p.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-1 text-base font-bold tabular-nums text-ink">
                    {formatInr(p.finalPaise)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectPayout(p.id)}
                    className={BTN_PRIMARY}
                  >
                    Record payment
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 4. Payout history & statements */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <h2 className="text-base font-bold text-ink">
          Payout history ({historyPayouts.length})
        </h2>
        {historyPayouts.length === 0 ? (
          <p className="mt-2 text-xs text-muted">No recorded or cancelled batches yet.</p>
        ) : (
          <div className="mt-3 divide-y divide-line">
            {historyPayouts.map((p) => (
              <div
                key={p.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink">{p.reference}</span>
                    <StatusBadge tone={p.status === "Paid" ? "emerald" : "slate"}>
                      {p.status}
                    </StatusBadge>
                  </div>
                  <p className="mt-0.5 text-muted">
                    {p.payment
                      ? `${formatHotelDate(p.payment.paymentDate)} · ${p.payment.reference}`
                      : `Created ${formatHotelDate(p.createdAt)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold tabular-nums text-ink">
                    {formatInr(p.finalPaise)}
                  </span>
                  <a
                    href={`/api/admin/payouts/${encodeURIComponent(p.id)}/statement?propertyId=${encodeURIComponent(propertyId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={BTN_BASE}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Statement
                  </a>
                  <a href={`/api/admin/payouts/${encodeURIComponent(p.id)}/statement?propertyId=${encodeURIComponent(propertyId)}&format=csv`} className={BTN_BASE}>Accountant CSV</a>
                  <button
                    type="button"
                    onClick={() => onSelectPayout(p.id)}
                    className={BTN_BASE}
                  >
                    Details
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Assessment Drawer */}
      <FinanceDrawer
        open={Boolean(assessmentPosition)}
        onClose={() => {
          if (busy) return;
          setAssessBooking(null);
          onSelectBooking(null);
          onSetDirty(false);
        }}
        title={assessmentPosition ? `Assess deductions · ${assessmentPosition.reference}` : "Assess deductions"}
        subtitle={
          assessmentPosition
            ? `Gross payable ${formatInr(assessmentPosition.grossPaise)}`
            : undefined
        }
      >
        {assessmentPosition && (
          <AssessmentEditor
            key={assessmentPosition.bookingId}
            position={{
              grossPaise: assessmentPosition.grossPaise ?? 0,
              duesRecovery: assessmentPosition.duesRecovery,
              automaticItems: assessmentPosition.automaticItems,
              assessment: assessmentPosition.assessment ?? null,
              reservation: assessmentPosition.reservation,
            }}
            busy={busy}
            save={(items) => void handleSaveAssessment(assessmentPosition, items)}
          />
        )}
      </FinanceDrawer>

      {/* Prepare Confirmation Drawer */}
      <FinanceDrawer
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title="Confirm payout batch preparation"
        subtitle={`${preview?.review.hotel.name ?? ""} · ${preview?.bookingIds.length ?? 0} booking(s)`}
        badge={<StatusBadge tone="gold">Preview before reservation</StatusBadge>}
      >
        {preview && (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-[#fbfaf7] p-4">
              <p className="text-xs text-muted">Prepared batch total</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-navy-900">
                {formatInr(preview.review.finalPaise)}
              </p>
              <p className="mt-1 text-xs text-muted">
                Gross {formatInr(preview.review.grossPaise)} · Deductions{" "}
                {formatInr(preview.review.deductionsPaise)} · Minimum threshold{" "}
                {formatInr(preview.review.minimumPayoutPaise)}
              </p>
            </div>
            {preview.review.finalPaise < preview.review.minimumPayoutPaise && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">
                Combined payout is below the configured minimum of{" "}
                {formatInr(preview.review.minimumPayoutPaise)}.
              </div>
            )}
            {previewStale && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
                Booking balances or assessments updated during refresh. Close and run Preview again before confirming.
              </div>
            )}
            <p className="rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-3 text-xs text-[#755a1a]">
              Reserves selected bookings. No bank transfer happens automatically; payment is recorded separately after external transfer.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={
                  busy ||
                  previewStale ||
                  preview.review.finalPaise < preview.review.minimumPayoutPaise
                }
                onClick={() => void handleConfirmPrepare()}
                className={BTN_PRIMARY}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirm & prepare payout
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPreview(null)}
                className={BTN_BASE}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </FinanceDrawer>

      {/* Payout Batch Detail / Record Payment Drawer */}
      <PayoutBatchDrawer
        key={activePayout?.id ?? "none"}
        propertyId={propertyId}
        payout={activePayout}
        busy={busy}
        onClose={() => {
          onSetDirty(false);
          onSelectPayout(null);
        }}
        onDirty={onSetDirty}
        onPay={async (payload) => {
          if (!activePayout) return;
          const ok = await sendCommand({
            action: "pay",
            payoutId: activePayout.id,
            ...payload,
          });
          if (ok) {
            onSetDirty(false);
            onSelectPayout(null);
            setNotice(`Payment recorded for ${activePayout.reference}.`);
          }
        }}
        onCancelBatch={async (reason) => {
          if (!activePayout) return;
          const ok = await sendCommand({
            action: "cancel",
            payoutId: activePayout.id,
            reason,
          });
          if (ok) {
            onSetDirty(false);
            onSelectPayout(null);
            setNotice(`Prepared payout ${activePayout.reference} released.`);
          }
        }}
      />
    </div>
  );
}

function PayoutBatchDrawer({
  propertyId,
  payout,
  busy,
  onClose,
  onDirty,
  onPay,
  onCancelBatch,
}: {
  propertyId: string;
  payout: PayoutRecord | null;
  busy: boolean;
  onClose: () => void;
  onDirty: (dirty: boolean) => void;
  onPay: (payload: {
    paymentDate: string;
    method: "bank_transfer" | "upi" | "cheque" | "cash" | "other";
    reference: string;
    notes: string;
    acknowledgedBankVersion?: string;
  }) => Promise<void>;
  onCancelBatch: (reason: string) => Promise<void>;
}) {
  const [paymentDate, setPaymentDate] = useState("");
  const [method, setMethod] = useState<
    "bank_transfer" | "upi" | "cheque" | "cash" | "other"
  >("bank_transfer");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [ackBank, setAckBank] = useState<string | null>(null);
  const [reviewedPayout, setReviewedPayout] = useState<string | null>(null);
  const payoutVersion = JSON.stringify([payout?.id, payout?.status, payout?.finalPaise, payout?.currentBankVersion, payout?.reviewWarnings]);
  const confirmingPay = reviewedPayout === payoutVersion;
  const setConfirmingPay = (value: boolean) => setReviewedPayout(value ? payoutVersion : null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [err, setErr] = useState("");

  if (!payout) return null;

  return (
    <FinanceDrawer
      open={Boolean(payout)}
      onClose={onClose}
      title={payout.reference}
      subtitle={`${payout.bookings.length} booking(s) · ${formatInr(payout.finalPaise)}`}
      badge={
        <StatusBadge
          tone={
            payout.status === "Paid"
              ? "emerald"
              : payout.status === "Prepared"
                ? "gold"
                : "slate"
          }
        >
          {payout.status === "Prepared" ? "Prepared · unpaid" : payout.status}
        </StatusBadge>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-[#fbfaf7] p-4 text-xs">
          <p className="font-bold text-ink">
            {payout.currentBank
              ? `${payout.currentBank.bankName} · ${payout.currentBank.maskedAccount} (${payout.currentBank.ifsc})`
              : "Bank snapshot unavailable"}
          </p>
          <p className="mt-1 text-muted">
            Bookings: {payout.bookings.map((b) => b.reference).join(", ")}
          </p>
        </div>

        {payout.reviewWarnings && payout.reviewWarnings.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            {payout.reviewWarnings.map((w) => (
              <p key={w}>• {w}</p>
            ))}
          </div>
        )}

        {payout.status === "Prepared" && !cancelling && (
          <>
            {payout.bankAcknowledgementRequired && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <p className="font-bold">
                  Bank account changed since this payout was prepared.
                </p>
                <label className="mt-2 flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={ackBank === payout.currentBankVersion}
                    onChange={(e) => {
                      setAckBank(e.target.checked ? payout.currentBankVersion : null);
                      onDirty(true);
                    }}
                  />
                  Confirm remittance matches current bank ({payout.currentBank?.maskedAccount})
                </label>
              </div>
            )}

            {!confirmingPay ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-muted">
                      Payment date
                    </label>
                    <input
                      type="date"
                      value={paymentDate}
                      onChange={(e) => {
                        setPaymentDate(e.target.value);
                        onDirty(true);
                      }}
                      className={`${INPUT_CLS} mt-1`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted">
                      Method
                    </label>
                    <select
                      value={method}
                      onChange={(e) => {
                        setMethod(e.target.value as typeof method);
                        onDirty(true);
                      }}
                      className={`${INPUT_CLS} mt-1`}
                    >
                      <option value="bank_transfer">Bank transfer</option>
                      <option value="upi">UPI</option>
                      <option value="cheque">Cheque</option>
                      <option value="cash">Cash</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted">
                    External transfer reference
                  </label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => {
                      setReference(e.target.value);
                      onDirty(true);
                    }}
                    placeholder="NEFT / IMPS / UTR reference"
                    className={`${INPUT_CLS} mt-1`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted">
                    Notes (optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      onDirty(true);
                    }}
                    className={`${INPUT_CLS} mt-1`}
                  />
                </div>
                {err && <p className="text-xs font-semibold text-rose-800">{err}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!paymentDate || !reference.trim()) {
                        setErr("Payment date and external reference are required.");
                        return;
                      }
                      if (payout.bankAcknowledgementRequired && ackBank !== payout.currentBankVersion) {
                        setErr("Acknowledge the updated bank account before confirming.");
                        return;
                      }
                      setErr("");
                      setConfirmingPay(true);
                    }}
                    className={BTN_PRIMARY}
                  >
                    Review payment recording
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelling(true)}
                    className={BTN_BASE}
                  >
                    Release batch
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 text-xs">
                <p className="font-bold text-ink">
                  Confirm {formatInr(payout.finalPaise)} paid to {payout.hotelName}
                </p>
                <p className="text-muted">
                  {formatMethod(method)} · {paymentDate} · Ref: {reference.trim()}
                </p>
                <p className="text-[#755a1a]">
                  Records an external bank transfer already made. Does not initiate a bank payout.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy || (payout.bankAcknowledgementRequired && ackBank !== payout.currentBankVersion)}
                    onClick={() =>
                      void onPay({
                        paymentDate,
                        method,
                        reference: reference.trim(),
                        notes: notes.trim(),
                        ...(payout.bankAcknowledgementRequired &&
                        payout.currentBankVersion
                          ? { acknowledgedBankVersion: ackBank ?? undefined }
                          : {}),
                      })
                    }
                    className={BTN_PRIMARY}
                  >
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    Confirm payout paid
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmingPay(false)}
                    className={BTN_BASE}
                  >
                    Back
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {payout.status === "Prepared" && cancelling && (
          <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs">
            <p className="font-bold text-rose-950">Release prepared payout batch</p>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for releasing reservations…"
              className={INPUT_CLS}
            />
            {err && <p className="font-semibold text-rose-800">{err}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (cancelReason.trim().length < 3) {
                    setErr("Enter a short release reason.");
                    return;
                  }
                  void onCancelBatch(cancelReason.trim());
                }}
                className={BTN_PRIMARY}
              >
                Confirm release
              </button>
              <button
                type="button"
                onClick={() => setCancelling(false)}
                className={BTN_BASE}
              >
                Back
              </button>
            </div>
          </div>
        )}

        <a
          href={`/api/admin/payouts/${encodeURIComponent(payout.id)}/statement?propertyId=${encodeURIComponent(propertyId)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={`${BTN_BASE} w-full`}
        >
          <Printer className="h-4 w-4" />
          Open printable statement
        </a>
      </div>
    </FinanceDrawer>
  );
}

export function HotelDuesTab({
  propertyId,
  selectedReportId,
  selectedPaymentId,
  onSelectReport,
  onSelectPayment,
  onSetDirty,
}: {
  propertyId: string;
  selectedReportId: string | null;
  selectedPaymentId: string | null;
  onSelectReport: (id: string | null) => void;
  onSelectPayment: (id: string | null) => void;
  onSetDirty: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const [reportFilter, setReportFilter] = useState<"pending" | "all">("pending");
  const [directOpen, setDirectOpen] = useState(false);
  const [replacement, setReplacement] = useState<DuesReceiptItem | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const reqRef = useRef<{ payload: string; id: string } | null>(null);
  const commandLock = useRef(false);

  const query = useInfiniteQuery({
    queryKey: ["admin-finances", "dues", propertyId, selectedReportId],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) =>
      apiFetch<DuesView>(
        `/api/admin/dues?${new URLSearchParams({ propertyId, ...(pageParam ? { reportsAfter: pageParam } : {}), ...(selectedReportId ? { reportId: selectedReportId } : {}) })}`,
        { cache: "no-store", signal },
      ),
    getNextPageParam: (last) => last.nextReportsCursor ?? undefined,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  async function runDuesCommand<T = unknown>(body: Record<string, unknown>): Promise<T | null> {
    if (commandLock.current) return null;
    commandLock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const payload = JSON.stringify(body);
    if (reqRef.current?.payload !== payload) {
      reqRef.current = { payload, id: crypto.randomUUID() };
    }
    try {
      const res = await apiFetch<T>(
        `/api/admin/dues/commands?propertyId=${encodeURIComponent(propertyId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, requestId: reqRef.current.id }),
        },
      );
      reqRef.current = null;
      await client.invalidateQueries({ queryKey: ["admin-finances"] });
      return res;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Dues command failed.");
      return null;
    } finally {
      commandLock.current = false;
      setBusy(false);
    }
  }

  if (query.isLoading) {
    return <div className="h-56 animate-pulse rounded-2xl border border-line bg-white" />;
  }
  if (query.isError) {
    return (
      <ErrorNotice
        message={query.error.message}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const data = query.data!.pages[0];
  const reports = [...new Map(query.data!.pages.flatMap((p) => p.reports ?? []).map((r) => [r.id, r])).values()];
  const pendingReports = reports.filter((r) => r.status === "awaiting_verification");
  const shownReports = reportFilter === "pending" ? pendingReports : reports;
  const collectible = data.outstanding ?? [];
  const history = data.payments ?? [];

  const activeReport =
    reports.find((r) => r.id === selectedReportId) ?? null;
  const activePayment =
    history.find((h) => h.id === selectedPaymentId) ?? null;

  return (
    <div className="space-y-6">
      {error && <ErrorNotice message={error} />}
      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
        >
          {notice}
        </div>
      )}

      <EnforcementNotice enforcement={data.enforcement} totalOutstandingPaise={data.totals.outstandingPaise} />
      {/* Owner-reported payments */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 className="text-base font-bold text-ink">
              Owner-reported payments ({data.pendingReportsCount} pending)
            </h2>
            <p className="text-xs text-muted">
              Reports do not reduce dues until verified and recorded.
            </p>
          </div>
          <div className="flex gap-1 rounded-xl bg-ivory-50 p-1">
            {(["pending", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setReportFilter(f)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  reportFilter === f
                    ? "bg-navy-900 text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                {f === "pending"
                  ? `Awaiting verification (${data.pendingReportsCount})`
                  : `All (${reports.length})`}
              </button>
            ))}
          </div>
        </div>

        {shownReports.length === 0 ? (
          <div className="pt-4">
            <EmptyNotice
              title="No reported payments in this filter"
              description="Owner payment submissions awaiting verification or previously reviewed appear here."
            />
          </div>
        ) : (
          <div className="mt-4 divide-y divide-line rounded-xl border border-line">
            {shownReports.map((rep) => {
              const st = reportStatusPresentation(rep.status);
              return (
                <div
                  key={rep.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-navy-900">
                        {rep.reference}
                      </span>
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                      {rep.matchingReceipts?.length > 0 && (
                        <StatusBadge tone="sky">Matches receipt</StatusBadge>
                      )}
                    </div>
                    <p className="text-muted">
                      {formatMethod(rep.method)} · {formatHotelDate(rep.paymentDate)} · Ref:{" "}
                      <strong className="text-ink">{rep.transactionReference}</strong>
                    </p>
                    {rep.linkedReceipt?.correction && (
                      <p className="text-amber-900">
                        Receipt {rep.linkedReceipt.reference} corrected ({rep.linkedReceipt.correction.reason})
                        {rep.linkedReceipt.replacement
                          ? ` → replaced by ${rep.linkedReceipt.replacement.reference}`
                          : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-bold tabular-nums text-ink">
                      {formatInr(rep.amountPaise)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectReport(rep.id)}
                      className={
                        rep.status === "awaiting_verification"
                          ? BTN_PRIMARY
                          : BTN_BASE
                      }
                    >
                      {rep.status === "awaiting_verification"
                        ? "Verify report"
                        : "Details"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Collectible dues bookings & Direct Receipt */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div>
            <h2 className="text-base font-bold text-ink">
              Collectible dues bookings ({collectible.length})
            </h2>
            <p className="text-xs text-muted">
              Outstanding dues total: <strong className="tabular-nums text-ink">{formatInr(data.totals?.outstandingPaise ?? 0)}</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={collectible.length === 0}
            onClick={() => {
              setReplacement(null);
              setDirectOpen(true);
            }}
            className={BTN_PRIMARY}
          >
            Record dues receipt
          </button>
        </div>

        {collectible.length === 0 ? (
          <p className="mt-3 text-xs text-muted">No outstanding collectible dues.</p>
        ) : (
          <div className="mt-3 divide-y divide-line rounded-xl border border-line">
            {collectible.slice(0, 50).map((b) => (
              <div
                key={b.bookingId}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-bold text-navy-900">{b.reference}</p>
                  <p className="text-muted">
                    Recorded {formatHotelDate(b.firstRecordedAt)}
                  </p>
                </div>
                <span className="text-sm font-bold tabular-nums text-[#755a1a]">
                  {formatInr(b.duesPaise)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Receipts & Corrections */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <h2 className="text-base font-bold text-ink">
          Dues receipts & corrections ({history.length})
        </h2>
        {history.length === 0 ? (
          <p className="mt-2 text-xs text-muted">No recorded dues receipts yet.</p>
        ) : (
          <div className="mt-3 divide-y divide-line">
            {history.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink">{r.reference}</span>
                    <StatusBadge
                      tone={r.status === "Corrected" ? "amber" : "emerald"}
                    >
                      {r.status}
                    </StatusBadge>
                  </div>
                  <p className="mt-0.5 text-muted">
                    {formatMethod(r.method)} · {formatHotelDate(r.paymentDate)} · Ref:{" "}
                    <strong className="text-ink">{r.transactionReference}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold tabular-nums text-ink">
                    {formatInr(r.amountPaise)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectPayment(r.id)}
                    className={BTN_BASE}
                  >
                    {r.status === "Corrected" ? "Details" : "Inspect / Correct"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {query.hasNextPage && <div className="text-center"><button type="button" className={BTN_BASE}
        disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Load older payment reports</button></div>}

      {/* Report Verification Drawer */}
      <ReportReviewDrawer
        key={`report-${activeReport?.id ?? "none"}`}
        propertyId={propertyId}
        report={activeReport}
        collectibleBookingIds={collectible.slice(0, 50).map((b) => b.bookingId)}
        busy={busy}
        onClose={() => {
          onSetDirty(false);
          onSelectReport(null);
        }}
        onDirty={onSetDirty}
        onCommand={async (body, msg) => {
          const res = await runDuesCommand<{ confirmation?: Confirmation }>(body);
          if (res && !res.confirmation && msg) {
            setNotice(msg);
            onSetDirty(false);
            onSelectReport(null);
          }
          return res;
        }}
      />

      {/* Direct Receipt Drawer */}
      {directOpen && <DirectReceiptDrawer
        open={directOpen}
        collectible={collectible}
        replacement={replacement}
        busy={busy}
        onClose={() => {
          onSetDirty(false);
          setDirectOpen(false);
          setReplacement(null);
        }}
        onCommand={async (body, msg) => {
          const res = await runDuesCommand<{ confirmation?: Confirmation }>(body);
          if (res && !res.confirmation && msg) {
            setNotice(msg);
            onSetDirty(false);
            setDirectOpen(false);
          }
          return res;
        }}
      />}

      {/* Receipt Correction Drawer */}
      <ReceiptCorrectionDrawer
        key={`receipt-${activePayment?.id ?? "none"}`}
        receipt={activePayment}
        onReplace={() => { setReplacement(activePayment); onSelectPayment(null); setDirectOpen(true); }}
        busy={busy}
        onClose={() => {
          onSetDirty(false);
          onSelectPayment(null);
        }}
        onDirty={onSetDirty}
        onCommand={async (body, msg) => {
          const res = await runDuesCommand<{ confirmation?: Confirmation }>(body);
          if (res && !res.confirmation && msg) {
            setNotice(msg);
            onSetDirty(false);
            onSelectPayment(null);
          }
          return res;
        }}
      />
    </div>
  );
}

function ReportReviewDrawer({
  propertyId,
  report,
  collectibleBookingIds,
  busy,
  onClose,
  onDirty,
  onCommand,
}: {
  propertyId: string;
  report: DuesReportItem | null;
  collectibleBookingIds: string[];
  busy: boolean;
  onClose: () => void;
  onDirty: (dirty: boolean) => void;
  onCommand: (
    body: Record<string, unknown>,
    successMsg?: string,
  ) => Promise<{ confirmation?: Confirmation } | null>;
}) {
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [mode, setMode] = useState<"view" | "reject" | "pending">("view");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [loadingAttachment, setLoadingAttachment] = useState(false);

  if (!report) return null;

  async function openAttachment() {
    if (!report) return;
    setLoadingAttachment(true);
    setErr("");
    try {
      const res = await apiFetch<{ url: string }>(
        `/api/admin/dues/reports/${encodeURIComponent(report.id)}/attachment?propertyId=${encodeURIComponent(propertyId)}`,
        { cache: "no-store" },
      );
      setAttachmentUrl(res.url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Unable to load proof attachment.");
    } finally {
      setLoadingAttachment(false);
    }
  }

  return (
    <FinanceDrawer
      open={Boolean(report)}
      onClose={onClose}
      title={`Reported payment · ${report.reference}`}
      subtitle={`${formatHotelDate(report.paymentDate)} · ${formatMethod(report.method)} · Ref: ${report.transactionReference}`}
      badge={
        <StatusBadge tone={reportStatusPresentation(report.status).tone}>
          {reportStatusPresentation(report.status).label}
        </StatusBadge>
      }
      wide
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-[#fbfaf7] p-4">
          <p className="text-xs text-muted">Reported amount (must match exactly)</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-navy-900">
            {formatInr(report.amountPaise)}
          </p>
          {report.notes && <p className="mt-1.5 text-xs text-ink">Note: {report.notes}</p>}
        </div>

        {report.attachment && (
          <div className="rounded-xl border border-line bg-white p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-ink">
                <Paperclip className="mr-1.5 inline h-3.5 w-3.5" />
                {report.attachment.fileName}
              </span>
              <button
                type="button"
                disabled={loadingAttachment}
                onClick={() => void openAttachment()}
                className={BTN_BASE}
              >
                {loadingAttachment ? "Loading…" : "View proof"}
              </button>
            </div>
            {attachmentUrl && (
              <div className="mt-3">
                {report.attachment.mimeType.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={attachmentUrl}
                    alt="Owner payment proof"
                    className="max-h-72 rounded-xl border border-line object-contain"
                  />
                ) : (
                  <a
                    href={attachmentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-navy-900 underline"
                  >
                    Open PDF proof in new tab
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {report.status === "awaiting_verification" &&
          report.matchingReceipts?.length > 0 && (
            <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs text-sky-950">
              <p className="font-bold">Matching already-recorded receipt found</p>
              {report.matchingReceipts.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-white p-2.5"
                >
                  <span>
                    <strong>{m.reference}</strong> · {formatInr(m.amountPaise)} ·{" "}
                    {formatHotelDate(m.paymentDate)}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void onCommand(
                        {
                          action: "link_report_receipt",
                          reportId: report.id,
                          paymentId: m.id,
                        },
                        `Linked report ${report.reference} to ${m.reference}.`,
                      )
                    }
                    className={BTN_PRIMARY}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Link to receipt
                  </button>
                </div>
              ))}
            </div>
          )}

        {err && <p className="text-xs font-semibold text-rose-800">{err}</p>}

        {report.status === "awaiting_verification" && confirmation && (
          <div className="space-y-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 text-xs">
            <p className="font-bold text-ink">
              Confirm oldest-first allocation ({formatInr(report.amountPaise)})
            </p>
            <div className="space-y-1.5">
              {confirmation.allocations.map((a) => (
                <div
                  key={a.bookingId}
                  className="flex justify-between rounded-lg border border-line bg-white px-3 py-2"
                >
                  <span className="font-semibold text-navy-900">{a.reference}</span>
                  <span className="tabular-nums">
                    {formatInr(a.amountPaise)} (remaining {formatInr(a.afterPaise)})
                  </span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onCommand(
                    {
                      action: "record_report_payment",
                      confirmationId: confirmation.id,
                    },
                    `Recorded dues receipt for ${report.reference}.`,
                  )
                }
                className={BTN_PRIMARY}
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirm & record receipt
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmation(null)}
                className={BTN_BASE}
              >
                Back
              </button>
            </div>
          </div>
        )}

        {report.status === "awaiting_verification" &&
          !confirmation &&
          mode === "view" && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || collectibleBookingIds.length === 0}
                onClick={async () => {
                  const res = await onCommand({
                    action: "preview_report_payment",
                    reportId: report.id,
                    bookingIds: collectibleBookingIds,
                  });
                  if (res?.confirmation) setConfirmation(res.confirmation);
                }}
                className={BTN_PRIMARY}
              >
                Verify & allocate receipt
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMode("reject");
                  onDirty(true);
                }}
                className={BTN_BASE}
              >
                Reject
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setMode("pending");
                  onDirty(true);
                }}
                className={BTN_BASE}
              >
                Keep pending (unrecordable)
              </button>
            </div>
          )}

        {report.status === "awaiting_verification" && mode !== "view" && (
          <div className="space-y-3 rounded-xl border border-line bg-[#fbfaf7] p-4 text-xs">
            <label className="block font-bold text-ink">
              {mode === "reject"
                ? "Rejection reason (visible to owner)"
                : "Admin pending explanation"}
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={INPUT_CLS}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (reason.trim().length < 3) {
                    setErr("Enter an explanation of at least 3 characters.");
                    return;
                  }
                  void onCommand(
                    {
                      action:
                        mode === "reject"
                          ? "reject_report"
                          : "flag_report_unrecordable",
                      reportId: report.id,
                      reason: reason.trim(),
                    },
                    mode === "reject"
                      ? `Rejected report ${report.reference}.`
                      : `Saved explanation on ${report.reference}.`,
                  );
                }}
                className={BTN_PRIMARY}
              >
                {mode === "reject" ? "Confirm rejection" : "Save explanation"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("view");
                  setReason("");
                  onDirty(false);
                }}
                className={BTN_BASE}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </FinanceDrawer>
  );
}

function DirectReceiptDrawer({
  open,
  collectible,
  replacement,
  busy,
  onClose,
  onCommand,
}: {
  open: boolean;
  collectible: DuesView["outstanding"];
  replacement: DuesReceiptItem | null;
  busy: boolean;
  onClose: () => void;
  onCommand: (
    body: Record<string, unknown>,
    successMsg?: string,
  ) => Promise<{ confirmation?: Confirmation } | null>;
}) {
  const [amountRupees, setAmountRupees] = useState(replacement ? String(replacement.amountPaise / 100) : "");
  const [paymentDate, setPaymentDate] = useState(replacement?.paymentDate ?? "");
  const [method, setMethod] = useState<
    "bank_transfer" | "upi" | "cheque" | "cash" | "other"
  >(replacement?.method ?? "bank_transfer");
  const [ref, setRef] = useState(replacement?.transactionReference ?? "");
  const [notes, setNotes] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [err, setErr] = useState("");

  const maxBookings = collectible.slice(0, 50);

  return (
    <FinanceDrawer
      open={open}
      onClose={onClose}
      title={replacement ? `Record replacement · ${replacement.reference}` : "Record dues receipt"}
      subtitle={`Allocates oldest-first across up to ${maxBookings.length} booking(s)`}
    >
      <div className="space-y-4">
        {!confirmation ? (
          <>
            <div>
              <label className="block text-xs font-semibold text-muted">
                Amount received (₹)
              </label>
              <input
                type="number"
                step="0.01"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-muted">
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
                <label className="block text-xs font-semibold text-muted">
                  Method
                </label>
                <select
                  value={method}
                  disabled={!!replacement}
                  onChange={(e) => setMethod(e.target.value as typeof method)}
                  className={`${INPUT_CLS} mt-1`}
                >
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="upi">UPI</option>
                  <option value="cheque">Cheque</option>
                  <option value="cash">Cash</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted">
                Transaction reference
              </label>
              <input
                type="text"
                value={ref}
                disabled={!!replacement}
                onChange={(e) => setRef(e.target.value)}
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted">
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={`${INPUT_CLS} mt-1`}
              />
            </div>
            {err && <p className="text-xs font-semibold text-rose-800">{err}</p>}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const amountPaise = Math.round(Number(amountRupees || 0) * 100);
                if (!/^\d+(?:\.\d{1,2})?$/.test(amountRupees.trim()) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 1_000_000_000) {
                  setErr("Enter a positive amount.");
                  return;
                }
                if (!paymentDate || !ref.trim()) {
                  setErr("Payment date and reference are required.");
                  return;
                }
                setErr("");
                const res = await onCommand({
                  action: "preview_payment",
                  payment: {
                    replacesId: replacement?.id ?? null,
                    bookingIds: maxBookings.map((b) => b.bookingId),
                    amountRupees: amountRupees.trim(),
                    paymentDate,
                    method,
                    transactionReference: ref.trim(),
                    notes: notes.trim(),
                  },
                });
                if (res?.confirmation) setConfirmation(res.confirmation);
              }}
              className={BTN_PRIMARY}
            >
              Preview allocation
            </button>
          </>
        ) : (
          <div className="space-y-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4 text-xs">
            <p className="font-bold text-ink">
              Confirm dues receipt · {formatInr(Math.round(Number(amountRupees || 0) * 100))}
            </p>
            <div className="space-y-1.5">
              {confirmation.allocations.map((a) => (
                <div
                  key={a.bookingId}
                  className="flex justify-between rounded-lg border border-line bg-white px-3 py-2"
                >
                  <span className="font-semibold text-navy-900">{a.reference}</span>
                  <span>{formatInr(a.amountPaise)}</span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onCommand(
                    {
                      action: "record_payment",
                      confirmationId: confirmation.id,
                    },
                    "Dues receipt recorded.",
                  )
                }
                className={BTN_PRIMARY}
              >
                Confirm receipt
              </button>
              <button
                type="button"
                onClick={() => setConfirmation(null)}
                className={BTN_BASE}
              >
                Back
              </button>
            </div>
          </div>
        )}
      </div>
    </FinanceDrawer>
  );
}

function ReceiptCorrectionDrawer({
  receipt,
  busy,
  onClose,
  onDirty,
  onReplace,
  onCommand,
}: {
  receipt: DuesReceiptItem | null;
  busy: boolean;
  onClose: () => void;
  onDirty: (dirty: boolean) => void;
  onReplace: () => void;
  onCommand: (
    body: Record<string, unknown>,
    successMsg?: string,
  ) => Promise<{ confirmation?: Confirmation } | null>;
}) {
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [err, setErr] = useState("");

  if (!receipt) return null;

  return (
    <FinanceDrawer
      open={Boolean(receipt)}
      onClose={onClose}
      title={receipt.reference}
      subtitle={`${formatMethod(receipt.method)} · ${formatHotelDate(receipt.paymentDate)} · ${formatInr(receipt.amountPaise)}`}
      badge={
        <StatusBadge tone={receipt.status === "Corrected" ? "amber" : "emerald"}>
          {receipt.status}
        </StatusBadge>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="rounded-xl border border-line bg-[#fbfaf7] p-4">
          <p className="font-semibold text-ink">
            Reference: {receipt.transactionReference}
          </p>
          <p className="mt-1 text-muted">
            Bookings:{" "}
            {receipt.allocations
              .map((a) => `${a.reference} (${formatInr(a.amountPaise)})`)
              .join(", ")}
          </p>
        </div>

        {receipt.status === "Corrected" && !receipt.replacedBy && <button type="button" disabled={busy} className={BTN_PRIMARY} onClick={onReplace}>Record replacement</button>}
        {receipt.status !== "Corrected" && !confirmation && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            <div className="flex items-center gap-2 font-bold text-amber-950">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              Correct recording
            </div>
            <p className="text-amber-900">
              Reverses the receipt and restores dues to allocated bookings. Linked owner reports remain Marked Recorded with correction history.
            </p>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                onDirty(true);
              }}
              placeholder="Reason for correction…"
              className={INPUT_CLS}
            />
            {err && <p className="font-semibold text-rose-800">{err}</p>}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (reason.trim().length < 3) {
                  setErr("Enter a clear correction reason.");
                  return;
                }
                setErr("");
                const res = await onCommand({
                  action: "preview_correction",
                  paymentId: receipt.id,
                  reason: reason.trim(),
                });
                if (res?.confirmation) setConfirmation(res.confirmation);
              }}
              className={BTN_PRIMARY}
            >
              Preview correction
            </button>
          </div>
        )}

        {confirmation && (
          <div className="space-y-3 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4">
            <p className="font-bold text-ink">Confirm reversal of {receipt.reference}</p>
            {confirmation.allocations.map((a) => (
              <div
                key={a.bookingId}
                className="flex justify-between rounded-lg border border-line bg-white px-3 py-2"
              >
                <span className="font-semibold text-navy-900">{a.reference}</span>
                <span>Restore {formatInr(a.amountPaise)}</span>
              </div>
            ))}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void onCommand(
                    {
                      action: "correct_payment",
                      confirmationId: confirmation.id,
                    },
                    `Corrected ${receipt.reference}.`,
                  )
                }
                className={BTN_PRIMARY}
              >
                Confirm correction
              </button>
              <button
                type="button"
                onClick={() => setConfirmation(null)}
                className={BTN_BASE}
              >
                Back
              </button>
            </div>
          </div>
        )}
      </div>
    </FinanceDrawer>
  );
}

export function HotelSettingsTab({ propertyId, onSetDirty }: { propertyId: string; onSetDirty: (dirty: boolean) => void }) {
  const [readinessDirty, setReadinessDirty] = useState(false);
  const [policyDirty, setPolicyDirty] = useState(false);
  useEffect(() => { onSetDirty(readinessDirty || policyDirty); return () => onSetDirty(false); }, [readinessDirty, policyDirty, onSetDirty]);
  return (
    <div className="space-y-6">
      <ReadinessWorkspace key={`rdy-${propertyId}`} propertyId={propertyId} embedded onDirtyChange={setReadinessDirty} />
      <div className="border-t border-line pt-6">
        <FinanceWorkspace key={`pol-${propertyId}`} propertyId={propertyId} embedded onDirtyChange={setPolicyDirty} />
      </div>
    </div>
  );
}
