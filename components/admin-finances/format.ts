import { formatPaise } from "@/lib/currency";
import type { FinanceStage } from "@/lib/finances/classification";
import type { AdminHotelFreshness, AdminQueueCategory } from "@/lib/admin-finances/projections";
import type { ReportStatus } from "@/lib/dues/report-domain";

export function formatInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) {
    return "Not assessed";
  }
  return formatPaise(paise, { withFractions: true });
}

export function formatHotelDate(
  value: string | null | undefined,
  timezone = "Asia/Kolkata",
): string {
  if (!value) return "Not available";
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const target = isDateOnly ? `${value}T12:00:00Z` : value;
  if (!Number.isFinite(Date.parse(target))) return value;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: isDateOnly ? "UTC" : timezone,
    }).format(new Date(target));
  } catch {
    return value.slice(0, 10);
  }
}

export function formatDateTime(
  value: string | null | undefined,
  timezone = "Asia/Kolkata",
): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not available";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export const METHOD_LABELS: Record<string, string> = {
  bank_transfer: "Bank transfer",
  upi: "UPI",
  cheque: "Cheque",
  cash: "Cash",
  other: "Other",
};

export function formatMethod(method: string | null | undefined): string {
  if (!method) return "Not specified";
  return METHOD_LABELS[method] ?? method.replaceAll("_", " ");
}

export type BadgeTone = "emerald" | "gold" | "sky" | "amber" | "slate" | "rose" | "navy";

export function stagePresentation(stage: FinanceStage): {
  label: string;
  tone: BadgeTone;
} {
  switch (stage) {
    case "ready_for_payment":
      return { label: "Ready for payout", tone: "emerald" };
    case "prepared_payout":
      return { label: "Prepared · unpaid", tone: "gold" };
    case "paid_out":
      return { label: "Paid out", tone: "slate" };
    case "dues_outstanding":
      return { label: "Dues owed", tone: "amber" };
    case "dues_cleared":
    case "settled_zero":
      return { label: "Settled", tone: "slate" };
    case "awaiting_checkout":
      return { label: "Awaiting checkout", tone: "sky" };
    case "awaiting_waiting_period":
      return { label: "Waiting period", tone: "sky" };
    case "awaiting_deduction_review":
      return { label: "Deduction review", tone: "amber" };
    case "awaiting_evidence_review":
      return { label: "Needs review", tone: "rose" };
    case "processing":
      return { label: "Updating", tone: "sky" };
    case "historical":
      return { label: "Historical", tone: "slate" };
  }
}

export function freshnessPresentation(freshness: AdminHotelFreshness): {
  label: string;
  tone: BadgeTone;
} {
  switch (freshness) {
    case "fresh":
      return { label: "Up to date", tone: "emerald" };
    case "updating":
      return { label: "Updating", tone: "sky" };
    case "stale":
      return { label: "Sync pending", tone: "amber" };
    case "incomplete":
      return { label: "Coverage incomplete", tone: "rose" };
  }
}

export function readinessBadgeTone(status: string): BadgeTone {
  if (status === "Ready for payouts") return "emerald";
  if (status === "Setup incomplete") return "rose";
  return "amber";
}

export function bookingStatusPresentation(status: string | null | undefined): {
  label: string;
  tone: BadgeTone;
} | null {
  switch (status) {
    case "no_show":
      return { label: "No-show", tone: "rose" };
    case "cancelled":
      return { label: "Cancelled", tone: "rose" };
    case "checked_out":
    case "completed":
      return { label: "Checked out", tone: "emerald" };
    case "checked_in":
      return { label: "Checked in", tone: "sky" };
    case "confirmed":
      return { label: "Confirmed", tone: "sky" };
    case "pending_payment":
      return { label: "Pending payment", tone: "amber" };
    case "payment_failed":
    case "failed":
      return { label: "Payment failed", tone: "rose" };
    case "expired":
      return { label: "Expired", tone: "slate" };
    default:
      return status
        ? { label: status.replaceAll("_", " "), tone: "slate" }
        : null;
  }
}

export function queueCategoryPresentation(category: AdminQueueCategory): {
  label: string;
  tone: BadgeTone;
} {
  switch (category) {
    case "accounting_evidence":
      return { label: "Needs review", tone: "rose" };
    case "payment_report":
      return { label: "Payment report", tone: "gold" };
    case "deduction_assessment":
      return { label: "Deduction review", tone: "amber" };
    case "prepared_payout":
      return { label: "Prepared payout", tone: "sky" };
    case "readiness":
      return { label: "Readiness", tone: "slate" };
  }
}

export function reportStatusPresentation(status: ReportStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case "awaiting_verification":
      return { label: "Awaiting verification", tone: "gold" };
    case "recorded":
      return { label: "Recorded", tone: "emerald" };
    case "rejected":
      return { label: "Rejected", tone: "rose" };
    case "withdrawn":
      return { label: "Withdrawn", tone: "slate" };
  }
}
