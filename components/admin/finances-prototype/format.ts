import type {
  ActivityKind,
  BookingStage,
  CurrencyPaise,
  DuesMethod,
  FreshnessState,
  QueueCategory,
  ReadinessStatus,
  ReportStatus,
} from "./types";

export function formatInr(paise: CurrencyPaise | null | undefined): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) {
    return "Not assessed";
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function formatDateOnly(value: string | null | undefined): string {
  if (!value) return "Not available";
  const target = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value;
  if (!Number.isFinite(Date.parse(target))) return value;
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : "Asia/Kolkata",
  }).format(new Date(target));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

export function formatAge(hours: number): string {
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export const METHOD_LABELS: Record<DuesMethod, string> = {
  bank_transfer: "Bank transfer (NEFT/IMPS)",
  upi: "UPI",
  cheque: "Cheque",
  cash: "Cash",
  other: "Other",
};

export function stageMeta(stage: BookingStage): {
  label: string;
  tone: "emerald" | "gold" | "sky" | "amber" | "slate" | "rose";
} {
  switch (stage) {
    case "ready_for_payment":
      return { label: "Ready for payout", tone: "emerald" };
    case "prepared_payout":
      return { label: "Prepared · unpaid", tone: "gold" };
    case "paid_out":
      return { label: "Paid out", tone: "slate" };
    case "dues_outstanding":
      return { label: "Hotel owes Helpkey", tone: "amber" };
    case "dues_cleared":
      return { label: "Dues settled", tone: "slate" };
    case "awaiting_checkout":
      return { label: "Awaiting checkout", tone: "sky" };
    case "awaiting_waiting_period":
      return { label: "Waiting period", tone: "sky" };
    case "awaiting_deduction_review":
      return { label: "Deduction review", tone: "amber" };
    case "awaiting_evidence_review":
      return { label: "Evidence / terms review", tone: "rose" };
  }
}

export function freshnessMeta(freshness: FreshnessState): {
  label: string;
  tone: "emerald" | "amber" | "sky" | "rose";
} {
  switch (freshness) {
    case "fresh":
      return { label: "Fresh", tone: "emerald" };
    case "updating":
      return { label: "Updating", tone: "sky" };
    case "stale":
      return { label: "Stale · excluded from ready", tone: "amber" };
    case "incomplete":
      return { label: "Coverage incomplete", tone: "rose" };
  }
}

export function readinessMeta(status: ReadinessStatus): {
  label: string;
  tone: "emerald" | "amber" | "rose";
} {
  switch (status) {
    case "ready":
      return { label: "Payout ready", tone: "emerald" };
    case "bank_changed":
      return { label: "Bank updated · re-verify", tone: "amber" };
    case "needs_bank":
      return { label: "Bank details needed", tone: "rose" };
    case "needs_business":
      return { label: "Business KYC needed", tone: "amber" };
    case "pending_review":
      return { label: "Under KYC review", tone: "amber" };
  }
}

export function reportStatusMeta(status: ReportStatus): {
  label: string;
  tone: "gold" | "emerald" | "rose";
} {
  switch (status) {
    case "awaiting_verification":
      return { label: "Awaiting verification", tone: "gold" };
    case "recorded":
      return { label: "Recorded", tone: "emerald" };
    case "rejected":
      return { label: "Rejected", tone: "rose" };
  }
}

export function queueCategoryMeta(category: QueueCategory): {
  label: string;
  shortLabel: string;
  priority: number;
  tone: "rose" | "gold" | "amber" | "sky" | "slate";
} {
  switch (category) {
    case "accounting_evidence":
      return {
        label: "Accounting & evidence issue",
        shortLabel: "Accounting / evidence",
        priority: 1,
        tone: "rose",
      };
    case "payment_report":
      return {
        label: "Owner payment report",
        shortLabel: "Payment report",
        priority: 2,
        tone: "gold",
      };
    case "deduction_assessment":
      return {
        label: "Deduction assessment",
        shortLabel: "Deduction review",
        priority: 3,
        tone: "amber",
      };
    case "prepared_payout":
      return {
        label: "Prepared payout unpaid",
        shortLabel: "Prepared payout",
        priority: 4,
        tone: "sky",
      };
    case "readiness":
      return {
        label: "Bank / business readiness",
        shortLabel: "Readiness",
        priority: 5,
        tone: "slate",
      };
  }
}

export function activityKindLabel(kind: ActivityKind): string {
  switch (kind) {
    case "collection":
      return "Guest collection";
    case "refund":
      return "Refund issued";
    case "payout":
      return "Hotel payout recorded";
    case "dues_receipt":
      return "Dues receipt recorded";
    case "dues_correction":
      return "Dues recording corrected";
  }
}
