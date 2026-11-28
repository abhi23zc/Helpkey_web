"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  FlaskConical,
  RefreshCw,
  RotateCcw,
  WalletCards,
} from "lucide-react";
import type {
  AllHotelsView,
  DeductionBreakdown,
  DuesMethod,
  FinancePolicyValues,
  HotelFinanceProfile,
  HotelTab,
  PayoutBatch,
  PolicyHistoryEvent,
  PolicyOverrideMap,
  WorkspaceScope,
} from "./types";
import {
  buildWorkQueue,
  INITIAL_GLOBAL_POLICY,
  INITIAL_GLOBAL_POLICY_HISTORY,
  INITIAL_HOTELS,
} from "./fixtures";
import { formatInr } from "./format";
import {
  BTN_BASE,
  ErrorBanner,
  StatusBadge,
  UnsavedChangesModal,
} from "./shared-ui";
import { AllHotelsViews } from "./all-hotels-views";
import { HotelWorkspace } from "./hotel-workspace";

export function AdminFinancesPrototype({
  standalone = false,
}: {
  standalone?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  // State cloned cleanly from realistic fixtures so interactive actions persist during review
  const [hotels, setHotels] = useState<HotelFinanceProfile[]>(() =>
    structuredClone(INITIAL_HOTELS),
  );
  const [globalPolicy, setGlobalPolicy] = useState<FinancePolicyValues>(() =>
    structuredClone(INITIAL_GLOBAL_POLICY),
  );
  const [globalHistory, setGlobalHistory] = useState<PolicyHistoryEvent[]>(() =>
    structuredClone(INITIAL_GLOBAL_POLICY_HISTORY),
  );

  // Prototype testing controls
  const [loadingSim, setLoadingSim] = useState(false);
  const [errorSim, setErrorSim] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [lastRefreshedLabel, setLastRefreshedLabel] = useState("Just synced");
  const [statementBatchId, setStatementBatchId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Dirty form guard state
  const [dirtyContext, setDirtyContext] = useState<string | null>(null);
  const pendingNav = useRef<(() => void) | null>(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // URL-driven navigation state
  const scope: WorkspaceScope =
    searchParams.get("scope") === "hotel" && searchParams.get("propertyId")
      ? "hotel"
      : "all";
  const allViewParam = searchParams.get("view");
  const activeAllView: AllHotelsView =
    allViewParam === "queue" || allViewParam === "settings"
      ? allViewParam
      : "overview";
  const propertyId = searchParams.get("propertyId") ?? "";
  const tabParam = searchParams.get("tab");
  const activeHotelTab: HotelTab =
    tabParam === "bookings" ||
    tabParam === "payouts" ||
    tabParam === "dues" ||
    tabParam === "activity" ||
    tabParam === "settings"
      ? tabParam
      : "overview";
  const selectedRecordId = searchParams.get("recordId");

  const activeHotel = useMemo(
    () => hotels.find((h) => h.propertyId === propertyId) ?? null,
    [hotels, propertyId],
  );
  const queue = useMemo(() => buildWorkQueue(hotels), [hotels]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // 30-second live refresh simulation (preserves dirty drafts!)
  const runSoftRefresh = useCallback(() => {
    setSecondsLeft(30);
    const nowText = new Date().toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "Asia/Kolkata",
    });
    setLastRefreshedLabel(`Synced ${nowText}`);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          runSoftRefresh();
          return 30;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [runSoftRefresh]);

  function pushUrl(params: Record<string, string | null | undefined>) {
    const next = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) next.set(k, v);
    });
    const qs = next.toString();
    const target = qs ? `${pathname}?${qs}` : pathname;
    if (standalone) {
      window.history.pushState({}, "", target);
      window.dispatchEvent(new Event("popstate"));
    } else {
      router.push(target);
    }
  }

  function guardedNavigate(fn: () => void) {
    if (dirtyContext) {
      pendingNav.current = fn;
      setConfirmDiscardOpen(true);
      return;
    }
    fn();
  }

  const handleSetFormDirty = useCallback((dirty: boolean, label?: string) => {
    setDirtyContext(dirty ? label ?? "Finance form" : null);
  }, []);

  // Mutation handlers (pure React fixture state)
  function resolveServiceIssue(
    pid: string,
    bookingId: string,
    category: string,
    _preTaxPaise: number,
    note: string,
  ) {
    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          bookings: h.bookings.map((b) =>
            b.id !== bookingId
              ? b
              : {
                  ...b,
                  stage: "awaiting_deduction_review",
                  issue: null,
                  reconciliationStatus: "matched",
                  explanation: `Service category '${category}' saved (${note}). Ready for deduction review.`,
                },
          ),
        };
      }),
    );
    showToast(`Saved service terms on booking. Moved to deduction review.`);
  }

  function runReconcile(pid: string, bookingId: string) {
    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          freshness: "fresh",
          bookings: h.bookings.map((b) =>
            b.id !== bookingId
              ? b
              : {
                  ...b,
                  stale: false,
                  issue: b.issue?.code === "STALE_PROJECTION" ? null : b.issue,
                  reconciliationStatus: "matched",
                },
          ),
        };
      }),
    );
    showToast("Reconciliation check completed; projection freshness restored.");
  }

  function saveDeductions(
    pid: string,
    bookingId: string,
    deductions: DeductionBreakdown,
  ) {
    const totalDed =
      (deductions.commissionTax.amountPaise ?? 0) +
      (deductions.statutory.amountPaise ?? 0) +
      (deductions.gatewayFees.amountPaise ?? 0) +
      (deductions.other.amountPaise ?? 0);
    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          bookings: h.bookings.map((b) =>
            b.id !== bookingId
              ? b
              : {
                  ...b,
                  deductionsAssessed: true,
                  deductions,
                  deductionsTotalPaise: totalDed,
                  netAmountPaise: Math.max(0, b.netAmountPaise - totalDed),
                  stage: "ready_for_payment",
                  explanation: "Deductions assessed and verified. Ready for payout preparation.",
                },
          ),
        };
      }),
    );
    showToast(`Saved deductions (${formatInr(totalDed)}). Booking is now Ready for payout.`);
  }

  function preparePayout(pid: string, bookingIds: string[]): PayoutBatch {
    const hotel = hotels.find((h) => h.propertyId === pid)!;
    const picked = hotel.bookings.filter((b) => bookingIds.includes(b.id));
    const amountPaise = picked.reduce((sum, b) => sum + b.netAmountPaise, 0);
    const batch: PayoutBatch = {
      id: `pay-${Date.now()}`,
      reference: `PAY-2026-${Math.floor(200 + Math.random() * 700)}`,
      createdAt: new Date().toISOString(),
      status: "prepared",
      amountPaise,
      bookingIds,
      bookingRefs: picked.map((b) => b.reference),
      bankVersionUsed: hotel.readiness.bankVersion,
      paidDate: null,
      method: null,
      transactionReference: null,
      notes: null,
    };

    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          bookings: h.bookings.map((b) =>
            bookingIds.includes(b.id)
              ? {
                  ...b,
                  stage: "prepared_payout",
                  reservedBatchId: batch.id,
                  explanation: `Reserved in prepared batch ${batch.reference}; payment not yet recorded.`,
                }
              : b,
          ),
          payoutBatches: [batch, ...h.payoutBatches],
        };
      }),
    );
    showToast(`Prepared batch ${batch.reference} (${formatInr(amountPaise)}).`);
    return batch;
  }

  function recordPayoutPayment(
    pid: string,
    batchId: string,
    payload: {
      paidDate: string;
      method: "bank_transfer" | "upi" | "cheque" | "other";
      transactionReference: string;
      notes: string;
      acknowledgedBankVersion: number;
    },
  ) {
    const targetHotel = hotels.find((h) => h.propertyId === pid);
    const batch = targetHotel?.payoutBatches.find((b) => b.id === batchId);
    if (!targetHotel || !batch) return;

    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          readiness:
            h.readiness.status === "bank_changed"
              ? { ...h.readiness, status: "ready", blockerSummary: null }
              : h.readiness,
          bookings: h.bookings.map((b) =>
            batch.bookingIds.includes(b.id)
              ? {
                  ...b,
                  stage: "paid_out",
                  explanation: `Paid via ${batch.reference} (${payload.transactionReference}).`,
                }
              : b,
          ),
          payoutBatches: h.payoutBatches.map((p) =>
            p.id === batchId
              ? {
                  ...p,
                  status: "paid",
                  paidDate: payload.paidDate,
                  method: payload.method,
                  transactionReference: payload.transactionReference,
                  notes: payload.notes || null,
                }
              : p,
          ),
          activity: [
            {
              id: `act-pay-${Date.now()}`,
              occurredAt: new Date().toISOString(),
              hotelDate: payload.paidDate,
              kind: "payout",
              title: `Hotel payout paid (${batch.bookingRefs.length} booking${batch.bookingRefs.length === 1 ? "" : "s"})`,
              reference: batch.reference,
              externalRef: payload.transactionReference,
              amountPaise: batch.amountPaise,
              allocatedBookingRefs: batch.bookingRefs,
              payoutBatchId: batch.id,
              linkedReportRef: null,
              journalRef: `jrn-${batch.id}`,
            },
            ...h.activity,
          ],
        };
      }),
    );
    showToast(`Recorded external payout ${batch.reference} (${formatInr(batch.amountPaise)}).`);
  }

  function releaseBatch(pid: string, batchId: string) {
    const targetHotel = hotels.find((h) => h.propertyId === pid);
    const batch = targetHotel?.payoutBatches.find((b) => b.id === batchId);
    if (!batch) return;
    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          bookings: h.bookings.map((b) =>
            batch.bookingIds.includes(b.id)
              ? {
                  ...b,
                  stage: "ready_for_payment",
                  reservedBatchId: null,
                  explanation: "Released from payout batch; ready for selection.",
                }
              : b,
          ),
          payoutBatches: h.payoutBatches.map((p) =>
            p.id === batchId ? { ...p, status: "released" } : p,
          ),
        };
      }),
    );
    showToast(`Released batch ${batch.reference}. Bookings are Ready for payout again.`);
  }

  function recordReportReceipt(pid: string, reportId: string) {
    const hotel = hotels.find((h) => h.propertyId === pid);
    const report = hotel?.reports.find((r) => r.id === reportId);
    if (!hotel || !report) return;

    let remaining = report.amountPaise;
    const allocations: {
      bookingId: string;
      bookingRef: string;
      appliedPaise: number;
      remainingAfterPaise: number;
    }[] = [];

    const nextBookings = hotel.bookings.map((b) => {
      if (b.stage !== "dues_outstanding" || remaining <= 0 || allocations.length >= 50) {
        return b;
      }
      const applied = Math.min(remaining, b.remainingDuesPaise);
      remaining -= applied;
      const after = b.remainingDuesPaise - applied;
      allocations.push({
        bookingId: b.id,
        bookingRef: b.reference,
        appliedPaise: applied,
        remainingAfterPaise: after,
      });
      return {
        ...b,
        remainingDuesPaise: after,
        stage: after === 0 ? ("dues_cleared" as const) : ("dues_outstanding" as const),
      };
    });

    const recId = `drec-${Date.now()}`;
    const recRef = `REC-2026-${Math.floor(100 + Math.random() * 800)}`;

    setHotels((prev) =>
      prev.map((h) =>
        h.propertyId !== pid
          ? h
          : {
              ...h,
              bookings: nextBookings,
              reports: h.reports.map((r) =>
                r.id === reportId
                  ? { ...r, status: "recorded", linkedReceiptId: recId }
                  : r,
              ),
              duesReceipts: [
                {
                  id: recId,
                  reference: recRef,
                  paymentDate: report.paymentDate,
                  recordedAt: new Date().toISOString(),
                  method: report.method,
                  transactionReference: report.transactionReference,
                  amountPaise: report.amountPaise,
                  source: "owner_report",
                  linkedReportId: report.id,
                  linkedReportRef: report.reference,
                  status: "recorded",
                  replacesReceiptId: null,
                  correctedByReceiptId: null,
                  correctionReason: null,
                  allocations,
                },
                ...h.duesReceipts,
              ],
              activity: [
                {
                  id: `act-drec-${Date.now()}`,
                  occurredAt: new Date().toISOString(),
                  hotelDate: report.paymentDate,
                  kind: "dues_receipt",
                  title: `Owner report verified & receipt recorded (${recRef})`,
                  reference: recRef,
                  externalRef: report.transactionReference,
                  amountPaise: report.amountPaise,
                  allocatedBookingRefs: allocations.map((a) => a.bookingRef),
                  payoutBatchId: null,
                  linkedReportRef: report.reference,
                  journalRef: `jrn-${recId}`,
                },
                ...h.activity,
              ],
            },
      ),
    );
    showToast(
      `Recorded exact receipt ${recRef} for ${report.reference} and queued owner notification.`,
    );
  }

  function linkExistingReceipt(pid: string, reportId: string, receiptId: string) {
    setHotels((prev) =>
      prev.map((h) =>
        h.propertyId !== pid
          ? h
          : {
              ...h,
              reports: h.reports.map((r) =>
                r.id === reportId
                  ? {
                      ...r,
                      status: "recorded",
                      linkedReceiptId: receiptId,
                      matchingReceiptId: null,
                    }
                  : r,
              ),
              duesReceipts: h.duesReceipts.map((d) =>
                d.id === receiptId
                  ? { ...d, linkedReportId: reportId }
                  : d,
              ),
            },
      ),
    );
    showToast("Linked owner report to existing receipt without creating duplicate money movement.");
  }

  function rejectReport(pid: string, reportId: string, reason: string) {
    setHotels((prev) =>
      prev.map((h) =>
        h.propertyId !== pid
          ? h
          : {
              ...h,
              reports: h.reports.map((r) =>
                r.id === reportId
                  ? { ...r, status: "rejected", rejectionReason: reason }
                  : r,
              ),
            },
      ),
    );
    showToast("Report marked Rejected with owner-visible reason & notification queued.");
  }

  function keepReportPending(pid: string, reportId: string, explanation: string) {
    setHotels((prev) =>
      prev.map((h) =>
        h.propertyId !== pid
          ? h
          : {
              ...h,
              reports: h.reports.map((r) =>
                r.id === reportId
                  ? { ...r, unrecordableNote: explanation }
                  : r,
              ),
            },
      ),
    );
    showToast("Saved admin explanation; report remains Awaiting verification.");
  }

  function recordDirectReceipt(
    pid: string,
    payload: {
      amountPaise: number;
      paymentDate: string;
      method: DuesMethod;
      transactionReference: string;
    },
  ) {
    const hotel = hotels.find((h) => h.propertyId === pid);
    if (!hotel) return;
    let remaining = payload.amountPaise;
    const allocations: {
      bookingId: string;
      bookingRef: string;
      appliedPaise: number;
      remainingAfterPaise: number;
    }[] = [];

    const nextBookings = hotel.bookings.map((b) => {
      if (b.stage !== "dues_outstanding" || remaining <= 0) return b;
      const applied = Math.min(remaining, b.remainingDuesPaise);
      remaining -= applied;
      const after = b.remainingDuesPaise - applied;
      allocations.push({
        bookingId: b.id,
        bookingRef: b.reference,
        appliedPaise: applied,
        remainingAfterPaise: after,
      });
      return {
        ...b,
        remainingDuesPaise: after,
        stage: after === 0 ? ("dues_cleared" as const) : ("dues_outstanding" as const),
      };
    });

    const recRef = `REC-2026-${Math.floor(100 + Math.random() * 800)}`;
    const recId = `drec-${Date.now()}`;
    setHotels((prev) =>
      prev.map((h) =>
        h.propertyId !== pid
          ? h
          : {
              ...h,
              bookings: nextBookings,
              duesReceipts: [
                {
                  id: recId,
                  reference: recRef,
                  paymentDate: payload.paymentDate,
                  recordedAt: new Date().toISOString(),
                  method: payload.method,
                  transactionReference: payload.transactionReference,
                  amountPaise: payload.amountPaise,
                  source: "admin_direct",
                  linkedReportId: null,
                  linkedReportRef: null,
                  status: "recorded",
                  replacesReceiptId: null,
                  correctedByReceiptId: null,
                  correctionReason: null,
                  allocations,
                },
                ...h.duesReceipts,
              ],
              activity: [
                {
                  id: `act-direct-${Date.now()}`,
                  occurredAt: new Date().toISOString(),
                  hotelDate: payload.paymentDate,
                  kind: "dues_receipt",
                  title: `Direct dues receipt recorded (${recRef})`,
                  reference: recRef,
                  externalRef: payload.transactionReference,
                  amountPaise: payload.amountPaise,
                  allocatedBookingRefs: allocations.map((a) => a.bookingRef),
                  payoutBatchId: null,
                  linkedReportRef: null,
                  journalRef: `jrn-${recId}`,
                },
                ...h.activity,
              ],
            },
      ),
    );
    showToast(`Recorded dues receipt ${recRef} (${formatInr(payload.amountPaise)}).`);
  }

  function correctReceipt(pid: string, receiptId: string, reason: string) {
    const hotel = hotels.find((h) => h.propertyId === pid);
    const rec = hotel?.duesReceipts.find((r) => r.id === receiptId);
    if (!hotel || !rec) return;

    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        return {
          ...h,
          bookings: h.bookings.map((b) => {
            const alloc = rec.allocations.find((a) => a.bookingId === b.id);
            if (!alloc) return b;
            return {
              ...b,
              remainingDuesPaise: b.remainingDuesPaise + alloc.appliedPaise,
              stage: "dues_outstanding",
            };
          }),
          duesReceipts: h.duesReceipts.map((r) =>
            r.id === receiptId
              ? { ...r, status: "corrected", correctionReason: reason }
              : r,
          ),
          reports: h.reports.map((rep) =>
            rep.id === rec.linkedReportId
              ? {
                  ...rep,
                  correctionNote: `Original receipt ${rec.reference} corrected (${reason}). Report remains Recorded with correction history.`,
                }
              : rep,
          ),
          activity: [
            {
              id: `act-cor-${Date.now()}`,
              occurredAt: new Date().toISOString(),
              hotelDate: rec.paymentDate,
              kind: "dues_correction",
              title: `Dues recording corrected (${rec.reference})`,
              reference: `COR-${rec.reference}`,
              externalRef: rec.transactionReference,
              amountPaise: rec.amountPaise,
              allocatedBookingRefs: rec.allocations.map((a) => a.bookingRef),
              payoutBatchId: null,
              linkedReportRef: rec.linkedReportRef,
              journalRef: `jrn-cor-${rec.id}`,
            },
            ...h.activity,
          ],
        };
      }),
    );
    showToast(
      `Corrected ${rec.reference}. Restored dues balances; linked report stays Recorded.`,
    );
  }

  function saveGlobalPolicy(next: FinancePolicyValues, reason: string) {
    setGlobalPolicy(next);
    setGlobalHistory((prev) => [
      {
        id: `gpol-${Date.now()}`,
        revision: (prev[0]?.revision ?? 0) + 1,
        createdAt: new Date().toISOString(),
        actorName: "Admin (Prototype Session)",
        scope: "global",
        reason,
        summary: `Commission ${(next.commissionBasisPoints / 100).toFixed(2)}%, waiting ${next.payoutDelayDays}d, min payout ${formatInr(next.minimumPayoutPaise)}.`,
      },
      ...prev,
    ]);
    // Recompute inherited values on hotels without overrides
    setHotels((prev) =>
      prev.map((h) => ({
        ...h,
        policyValues: {
          ...next,
          ...(h.policyOverrides.commissionBasisPoints
            ? { commissionBasisPoints: h.policyValues.commissionBasisPoints }
            : {}),
          ...(h.policyOverrides.payoutDelayDays
            ? { payoutDelayDays: h.policyValues.payoutDelayDays }
            : {}),
          ...(h.policyOverrides.minimumPayoutPaise
            ? { minimumPayoutPaise: h.policyValues.minimumPayoutPaise }
            : {}),
        },
      })),
    );
    showToast("Saved Workspace Global Defaults and appended history revision.");
  }

  function saveHotelOverrides(
    pid: string,
    overrides: PolicyOverrideMap,
    values: FinancePolicyValues,
    reason: string,
  ) {
    setHotels((prev) =>
      prev.map((h) =>
        h.propertyId !== pid
          ? h
          : {
              ...h,
              policyOverrides: overrides,
              policyValues: values,
              policyHistory: [
                {
                  id: `hpol-${Date.now()}`,
                  revision: (h.policyHistory[0]?.revision ?? 0) + 1,
                  createdAt: new Date().toISOString(),
                  actorName: "Admin (Prototype Session)",
                  scope: "hotel",
                  reason,
                  summary: `Commission ${(values.commissionBasisPoints / 100).toFixed(2)}%, waiting ${values.payoutDelayDays}d, min payout ${formatInr(values.minimumPayoutPaise)}.`,
                },
                ...h.policyHistory,
              ],
            },
      ),
    );
    showToast("Saved hotel policy overrides.");
  }

  function updateReadiness(
    pid: string,
    action: "verify_all" | "request_bank_update",
  ) {
    setHotels((prev) =>
      prev.map((h) => {
        if (h.propertyId !== pid) return h;
        if (action === "verify_all") {
          return {
            ...h,
            readiness: {
              ...h.readiness,
              status: "ready",
              businessVerified: true,
              bankVerified: true,
              verifiedAt: new Date().toISOString(),
              blockerSummary: null,
            },
          };
        }
        return {
          ...h,
          readiness: {
            ...h.readiness,
            status: "needs_bank",
            bankVerified: false,
            bankVersion: h.readiness.bankVersion + 1,
            blockerSummary: "Admin flagged bank details for re-verification.",
          },
        };
      }),
    );
    showToast(
      action === "verify_all"
        ? "Marked hotel business & bank readiness verified."
        : "Flagged bank details for re-verification (incremented bank version).",
    );
  }

  return (
    <div className="space-y-5">
      {/* Prototype Control Strip (for design review) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e5c983] bg-[#fdfaf2] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="navy" icon={<FlaskConical className="h-3 w-3 text-[#d8b46a]" />}>
            Interactive Prototype · Fixture Data
          </StatusBadge>
          <span className="text-[#5b6472]">
            {lastRefreshedLabel} · Auto-refresh in{" "}
            <strong className="tabular-nums text-[#0a1f3c]">{secondsLeft}s</strong>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={runSoftRefresh}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#e6e2da] bg-white px-2.5 py-1 font-semibold text-[#111827] hover:bg-[#f7f4ee]"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh now
          </button>
          <button
            type="button"
            onClick={() => {
              setLoadingSim(true);
              setTimeout(() => setLoadingSim(false), 900);
            }}
            className="inline-flex min-h-8 items-center rounded-lg border border-[#e6e2da] bg-white px-2.5 py-1 font-semibold text-[#111827] hover:bg-[#f7f4ee]"
          >
            Test loading state
          </button>
          <button
            type="button"
            onClick={() =>
              setErrorSim((cur) =>
                cur
                  ? null
                  : "Simulated transient read timeout on projection endpoint. Filters and drafts preserved.",
              )
            }
            className="inline-flex min-h-8 items-center rounded-lg border border-[#e6e2da] bg-white px-2.5 py-1 font-semibold text-[#111827] hover:bg-[#f7f4ee]"
          >
            {errorSim ? "Clear error state" : "Test error state"}
          </button>
          <button
            type="button"
            onClick={() => {
              setHotels(structuredClone(INITIAL_HOTELS));
              setGlobalPolicy(structuredClone(INITIAL_GLOBAL_POLICY));
              setGlobalHistory(structuredClone(INITIAL_GLOBAL_POLICY_HISTORY));
              setErrorSim(null);
              setDirtyContext(null);
              showToast("Reset all interactive prototype fixtures.");
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#e6e2da] bg-white px-2.5 py-1 font-semibold text-[#111827] hover:bg-[#f7f4ee]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset fixtures
          </button>
        </div>
      </div>

      {/* Main Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#9a6b18]">
            Helpkey Finance Console
          </p>
          <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[#0a1f3c] sm:text-[28px]">
            <WalletCards className="h-6 w-6 text-[#c6973e]" />
            {scope === "hotel" && activeHotel
              ? `${activeHotel.name} · Finances`
              : "Finances"}
          </h1>
          <p className="mt-1 text-sm text-[#5b6472]">
            Unified accounting, payouts, dues, report verification, settings, and bank readiness across every property.
          </p>
        </div>

        {/* Scope switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              guardedNavigate(() => pushUrl({ scope: "all", view: "overview" }))
            }
            className={scope === "all" ? `${BTN_BASE} border-[#0a1f3c] bg-[#0a1f3c] text-white hover:bg-[#102b52]` : BTN_BASE}
          >
            All hotels
          </button>
          <button
            type="button"
            onClick={() =>
              guardedNavigate(() =>
                pushUrl({
                  scope: "hotel",
                  propertyId: activeHotel?.propertyId ?? hotels[0].propertyId,
                  tab: "overview",
                }),
              )
            }
            className={scope === "hotel" ? `${BTN_BASE} border-[#0a1f3c] bg-[#0a1f3c] text-white hover:bg-[#102b52]` : BTN_BASE}
          >
            Single hotel
          </button>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-950 shadow-sm"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{toast}</span>
        </div>
      )}

      {errorSim && (
        <ErrorBanner message={errorSim} onRetry={() => setErrorSim(null)} />
      )}

      {loadingSim ? (
        <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading finances console">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-32 rounded-2xl border border-[#e6e2da] bg-white p-5"
              >
                <div className="h-3 w-24 rounded bg-slate-200" />
                <div className="mt-4 h-7 w-32 rounded bg-slate-200" />
              </div>
            ))}
          </div>
          <div className="h-64 rounded-2xl border border-[#e6e2da] bg-white" />
        </div>
      ) : scope === "hotel" && activeHotel ? (
        <HotelWorkspace
          key={activeHotel.propertyId}
          hotel={activeHotel}
          hotels={hotels}
          globalPolicy={globalPolicy}
          activeTab={activeHotelTab}
          selectedRecordId={selectedRecordId}
          statementBatchId={statementBatchId}
          onBackAllHotels={() =>
            guardedNavigate(() => pushUrl({ scope: "all", view: "overview" }))
          }
          onSwitchHotel={(nextPid) =>
            guardedNavigate(() =>
              pushUrl({
                scope: "hotel",
                propertyId: nextPid,
                tab: activeHotelTab,
              }),
            )
          }
          onChangeTab={(nextTab) =>
            guardedNavigate(() =>
              pushUrl({
                scope: "hotel",
                propertyId: activeHotel.propertyId,
                tab: nextTab,
              }),
            )
          }
          onSelectRecord={(recordId) =>
            pushUrl({
              scope: "hotel",
              propertyId: activeHotel.propertyId,
              tab: activeHotelTab,
              recordId: recordId ?? undefined,
            })
          }
          onOpenStatement={(batchId) => setStatementBatchId(batchId)}
          onCloseStatement={() => setStatementBatchId(null)}
          onResolveServiceIssue={(bookingId, category, preTaxPaise, note) =>
            resolveServiceIssue(
              activeHotel.propertyId,
              bookingId,
              category,
              preTaxPaise,
              note,
            )
          }
          onRunReconcile={(bookingId) =>
            runReconcile(activeHotel.propertyId, bookingId)
          }
          onSaveDeductions={(bookingId, ded) =>
            saveDeductions(activeHotel.propertyId, bookingId, ded)
          }
          onPreparePayout={(ids) =>
            preparePayout(activeHotel.propertyId, ids)
          }
          onRecordPayoutPayment={(batchId, payload) =>
            recordPayoutPayment(activeHotel.propertyId, batchId, payload)
          }
          onReleaseBatch={(batchId) =>
            releaseBatch(activeHotel.propertyId, batchId)
          }
          onRecordReportReceipt={(reportId) =>
            recordReportReceipt(activeHotel.propertyId, reportId)
          }
          onLinkExistingReceipt={(reportId, receiptId) =>
            linkExistingReceipt(activeHotel.propertyId, reportId, receiptId)
          }
          onRejectReport={(reportId, reason) =>
            rejectReport(activeHotel.propertyId, reportId, reason)
          }
          onKeepReportPending={(reportId, explanation) =>
            keepReportPending(activeHotel.propertyId, reportId, explanation)
          }
          onRecordDirectReceipt={(payload) =>
            recordDirectReceipt(activeHotel.propertyId, payload)
          }
          onCorrectReceipt={(receiptId, reason) =>
            correctReceipt(activeHotel.propertyId, receiptId, reason)
          }
          onSaveOverrides={(overrides, values, reason) =>
            saveHotelOverrides(activeHotel.propertyId, overrides, values, reason)
          }
          onUpdateReadiness={(action) =>
            updateReadiness(activeHotel.propertyId, action)
          }
          onSetFormDirty={handleSetFormDirty}
        />
      ) : (
        <AllHotelsViews
          activeView={activeAllView}
          onChangeView={(nextView) =>
            guardedNavigate(() => pushUrl({ scope: "all", view: nextView }))
          }
          hotels={hotels}
          queue={queue}
          globalPolicy={globalPolicy}
          globalHistory={globalHistory}
          onSaveGlobalPolicy={saveGlobalPolicy}
          onOpenHotel={(pid, tab = "overview", recordId = null) =>
            guardedNavigate(() =>
              pushUrl({
                scope: "hotel",
                propertyId: pid,
                tab,
                recordId: recordId ?? undefined,
              }),
            )
          }
          onSetSettingsDirty={(d) =>
            handleSetFormDirty(d, "Global Finance Settings")
          }
        />
      )}

      <UnsavedChangesModal
        open={confirmDiscardOpen}
        contextLabel={dirtyContext ?? "current form"}
        onStay={() => {
          pendingNav.current = null;
          setConfirmDiscardOpen(false);
        }}
        onDiscard={() => {
          setDirtyContext(null);
          setConfirmDiscardOpen(false);
          const fn = pendingNav.current;
          pendingNav.current = null;
          fn?.();
        }}
      />
    </div>
  );
}
