export type CurrencyPaise = number;

export type FreshnessState = "fresh" | "stale" | "updating" | "incomplete";

export type ReadinessStatus =
  | "ready"
  | "needs_business"
  | "needs_bank"
  | "bank_changed"
  | "pending_review";

export type QueueCategory =
  | "accounting_evidence"
  | "payment_report"
  | "deduction_assessment"
  | "prepared_payout"
  | "readiness";

export type DeductionKey = "commissionTax" | "statutory" | "gatewayFees" | "other";

export type DeductionChoice = "unknown" | "not_applicable" | "amount";

export interface DeductionItemDraft {
  choice: DeductionChoice;
  amountPaise: number | null;
  note?: string;
}

export type DeductionBreakdown = Record<DeductionKey, DeductionItemDraft>;

export type BookingStage =
  | "ready_for_payment"
  | "prepared_payout"
  | "paid_out"
  | "dues_outstanding"
  | "dues_cleared"
  | "awaiting_checkout"
  | "awaiting_waiting_period"
  | "awaiting_deduction_review"
  | "awaiting_evidence_review";

export interface JournalEntryRow {
  id: string;
  occurredAt: string;
  account: string;
  direction: "debit" | "credit";
  amountPaise: CurrencyPaise;
  memo: string;
}

export interface BookingIssue {
  code: "SERVICE_TERMS_MISSING" | "COLLECTION_EVIDENCE_MISMATCH" | "STALE_PROJECTION";
  title: string;
  detail: string;
}

export interface BookingSettlementRow {
  id: string;
  reference: string;
  guestName: string;
  roomSummary: string;
  checkoutDate: string; // hotel-local YYYY-MM-DD
  eligibleAt: string | null;
  source: "marketplace" | "direct" | "walk_in";
  stage: BookingStage;
  collectedOnlinePaise: CurrencyPaise;
  collectedHotelPaise: CurrencyPaise;
  refundedPaise: CurrencyPaise;
  commissionPaise: CurrencyPaise;
  deductionsAssessed: boolean;
  deductions: DeductionBreakdown;
  deductionsTotalPaise: CurrencyPaise | null;
  netDirection: "payable" | "dues" | "zero";
  netAmountPaise: CurrencyPaise;
  remainingDuesPaise: CurrencyPaise;
  reservedBatchId: string | null;
  stale: boolean;
  explanation: string;
  issue: BookingIssue | null;
  reconciliationStatus: "matched" | "needs_review";
  journalEntries: JournalEntryRow[];
}

export interface PayoutBatch {
  id: string;
  reference: string;
  createdAt: string;
  status: "prepared" | "paid" | "released";
  amountPaise: CurrencyPaise;
  bookingIds: string[];
  bookingRefs: string[];
  bankVersionUsed: number;
  paidDate: string | null;
  method: "bank_transfer" | "upi" | "cheque" | "other" | null;
  transactionReference: string | null;
  notes: string | null;
}

export type DuesMethod = "bank_transfer" | "upi" | "cheque" | "cash" | "other";

export type ReportStatus = "awaiting_verification" | "recorded" | "rejected";

export interface OwnerReportAttachment {
  filename: string;
  mime: "image/jpeg" | "image/png" | "application/pdf";
  sizeBytes: number;
  sha256Short: string;
  previewSummary: string[];
}

export interface OwnerDuesReport {
  id: string;
  reference: string;
  submittedAt: string;
  actorName: string;
  actorEmail: string;
  amountPaise: CurrencyPaise;
  paymentDate: string;
  method: DuesMethod;
  transactionReference: string;
  note: string | null;
  attachment: OwnerReportAttachment | null;
  status: ReportStatus;
  linkedReceiptId: string | null;
  matchingReceiptId: string | null;
  unrecordableNote: string | null;
  rejectionReason: string | null;
  correctionNote: string | null;
}

export interface DuesReceiptAllocation {
  bookingId: string;
  bookingRef: string;
  appliedPaise: CurrencyPaise;
  remainingAfterPaise: CurrencyPaise;
}

export interface DuesReceiptRow {
  id: string;
  reference: string;
  paymentDate: string;
  recordedAt: string;
  method: DuesMethod;
  transactionReference: string;
  amountPaise: CurrencyPaise;
  source: "admin_direct" | "owner_report";
  linkedReportId: string | null;
  linkedReportRef: string | null;
  status: "recorded" | "corrected" | "replacement";
  replacesReceiptId: string | null;
  correctedByReceiptId: string | null;
  correctionReason: string | null;
  allocations: DuesReceiptAllocation[];
}

export type ActivityKind =
  | "collection"
  | "refund"
  | "payout"
  | "dues_receipt"
  | "dues_correction";

export interface ActivityRow {
  id: string;
  occurredAt: string;
  hotelDate: string;
  kind: ActivityKind;
  title: string;
  reference: string;
  externalRef: string | null;
  amountPaise: CurrencyPaise;
  allocatedBookingRefs: string[];
  payoutBatchId: string | null;
  linkedReportRef: string | null;
  journalRef: string;
}

export interface FinancePolicyValues {
  commissionBasisPoints: number;
  commissionBasis: "rooms" | "rooms_and_extras";
  eligibleExtraCategories: string[];
  marketplaceCommission: boolean;
  directCommission: boolean;
  walkInCommission: boolean;
  guestPaymentOptions: ("full_online" | "partial_advance" | "at_hotel")[];
  advanceType: "percentage" | "fixed";
  advanceValue: number;
  payoutDelayDays: number;
  payoutCycle: "daily" | "weekly";
  payoutWeekday: string;
  minimumPayoutPaise: CurrencyPaise;
  duesLimitType: "unlimited" | "capped";
  duesLimitPaise: CurrencyPaise | null;
  duesWarningPaise: CurrencyPaise;
  duesGraceDays: number;
}

export type PolicyOverrideMap = Partial<Record<keyof FinancePolicyValues, boolean>>;

export interface PolicyHistoryEvent {
  id: string;
  revision: number;
  createdAt: string;
  actorName: string;
  scope: "global" | "hotel";
  reason: string;
  summary: string;
}

export interface ReadinessInfo {
  status: ReadinessStatus;
  businessVerified: boolean;
  legalName: string;
  gstin: string | null;
  businessAddress: string;
  businessNote: string;
  bankVerified: boolean;
  bankHolder: string;
  bankName: string;
  ifsc: string;
  accountMasked: string;
  fullAccountForAudit: string;
  bankVersion: number;
  verifiedAt: string | null;
  blockerSummary: string | null;
}

export interface HotelFinanceProfile {
  propertyId: string;
  name: string;
  city: string;
  state: string;
  timezone: string;
  ownerName: string;
  freshness: FreshnessState;
  freshnessUpdatedAt: string;
  coverageNote: string | null;
  readiness: ReadinessInfo;
  bookings: BookingSettlementRow[];
  payoutBatches: PayoutBatch[];
  reports: OwnerDuesReport[];
  duesReceipts: DuesReceiptRow[];
  activity: ActivityRow[];
  policyOverrides: PolicyOverrideMap;
  policyValues: FinancePolicyValues;
  policyHistory: PolicyHistoryEvent[];
}

export interface QueueItem {
  id: string;
  category: QueueCategory;
  priority: number;
  propertyId: string;
  hotelName: string;
  city: string;
  recordId: string;
  recordRef: string;
  targetTab: HotelTab;
  title: string;
  detail: string;
  amountPaise: CurrencyPaise | null;
  ageHours: number;
  createdAt: string;
}

export type WorkspaceScope = "all" | "hotel";
export type AllHotelsView = "overview" | "queue" | "settings";
export type HotelTab =
  | "overview"
  | "bookings"
  | "payouts"
  | "dues"
  | "activity"
  | "settings";

export interface DerivedHotelSummary {
  readyPaise: CurrencyPaise;
  readyCount: number;
  preparedPaise: CurrencyPaise;
  preparedCount: number;
  awaitingClearancePaise: CurrencyPaise;
  awaitingHasUnassessed: boolean;
  awaitingBreakdown: {
    checkoutPaise: CurrencyPaise;
    waitingPaise: CurrencyPaise;
    deductionReviewPaise: CurrencyPaise;
    evidenceReviewPaise: CurrencyPaise;
  };
  duesPaise: CurrencyPaise;
  duesCount: number;
  pendingReportsPaise: CurrencyPaise;
  pendingReportsCount: number;
  reviewCount: number;
  updatingCount: number;
  actionableReadyPaise: CurrencyPaise;
  belowMinimumPayout: boolean;
  minimumPayoutPaise: CurrencyPaise;
}
