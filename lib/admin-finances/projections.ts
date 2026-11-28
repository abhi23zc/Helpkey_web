import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { ApiException } from "../api/errors";
import { duesReportsCollection, type DuesReport } from "../dues/report-domain";
import { hash } from "../accounting/domain";
import { policySchema, resolvePolicy } from "../finance-settings/domain";
import {
  buildSearchTokens,
  ensureFreshOwnerProjections,
  ownerFinanceCollections,
  type AwaitingClearanceBreakdown,
  type OwnerFinanceBookingDoc,
  type OwnerFinanceOverviewDoc,
} from "../finances/projections";
import { readinessStatus } from "../payout-readiness/domain";
import { readinessSnapshotFromDb } from "../payout-readiness/snapshot";
import type { Payout } from "../payouts/service";

export const adminFinanceCollections = {
  hotels: "hotelAdminFinanceSummaryV1",
  queue: "hotelAdminFinanceQueueV1",
} as const;

export const ADMIN_PROJECTION_VERSION = 3;

function sameSnapshotVersion(a: FirebaseFirestore.DocumentSnapshot, b: FirebaseFirestore.DocumentSnapshot) {
  return a.exists === b.exists && (!a.exists || !!a.updateTime?.isEqual(b.updateTime!));
}

/** Publish only while the source snapshots and invalidation marker still match. */
export async function publishAdminFinanceProjection(
  db: Firestore,
  guards: FirebaseFirestore.DocumentSnapshot[],
  writes: Array<(tx: FirebaseFirestore.Transaction) => void>,
) {
  for (let i = 0; i < writes.length; i += 400) {
    const published = await db.runTransaction(async (tx) => {
      const current = await tx.getAll(...guards.map((s) => s.ref));
      if (current.some((s, j) => !sameSnapshotVersion(s, guards[j]))) return false;
      for (const apply of writes.slice(i, i + 400)) apply(tx);
      return true;
    });
    if (!published) return false;
  }
  return true;
}

export type AdminQueueCategory =
  | "accounting_evidence"
  | "payment_report"
  | "deduction_assessment"
  | "prepared_payout"
  | "readiness";

export const ADMIN_QUEUE_PRIORITY: Record<AdminQueueCategory, number> = {
  accounting_evidence: 1,
  payment_report: 2,
  deduction_assessment: 3,
  prepared_payout: 4,
  readiness: 5,
};

export type AdminHotelFreshness = "fresh" | "updating" | "stale" | "incomplete";

export type AdminHotelFinanceSummaryDoc = {
  propertyId: string;
  hotelName: string;
  normalizedHotelName: string;
  city: string;
  state: string;
  timezone: string;
  ownerId: string | null;
  propertyVersion: string;
  readyForPaymentPaise: number;
  rawReadyForPaymentPaise: number;
  readyBookingsCount: number;
  preparedPayoutsPaise: number;
  preparedPayoutsCount: number;
  awaitingClearance: AwaitingClearanceBreakdown;
  awaitingTotalKnownPaise: number;
  duesPaise: number;
  collectibleDuesBookingsCount: number;
  pendingReportsCount: number;
  pendingReportsPaise: number;
  accountingIssueCount: number;
  deductionReviewCount: number;
  readinessStatus: string;
  readinessNext: string | null;
  readinessActionRequired: boolean;
  bankVerified: boolean;
  businessVerified: boolean;
  maskedAccount: string | null;
  bankVersion: string | null;
  minimumPayoutPaise: number | null;
  belowMinimumPayout: boolean;
  reviewItemsCount: number;
  processingCount: number;
  staleCount: number;
  coverageComplete: boolean;
  freshness: AdminHotelFreshness;
  nextWaitingExpiryAt: string | null;
  nextRefreshAt: string;
  globalPolicyRevision: number;
  hotelPolicyRevision: number;
  searchTokens: string[];
  dirty: boolean;
  projectedAt: string;
  projectionVersion: number;
};

export type AdminFinanceQueueDoc = {
  id: string;
  propertyId: string;
  hotelName: string;
  city: string;
  category: AdminQueueCategory;
  categoryPriority: number;
  recordId: string;
  reference: string;
  targetTab: "bookings" | "dues" | "payouts" | "settings";
  title: string;
  detail: string;
  amountPaise: number | null;
  createdAt: string;
  projectedAt: string;
  projectionVersion: number;
};

const normalizeName = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLocaleLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

/**
 * Transaction-safe invalidation marker (writes only, zero reads).
 * Marks the admin summary doc dirty and excludes it from verified ready totals
 * until refreshed cleanly. Never touches any financial journal records.
 */
export function markAdminFinanceDirty(
  db: Firestore,
  writer: {
    set(
      ref: FirebaseFirestore.DocumentReference,
      data: FirebaseFirestore.DocumentData,
      options?: FirebaseFirestore.SetOptions,
    ): unknown;
  },
  propertyId: string,
) {
  if (!propertyId) return;
  writer.set(
    db.collection(adminFinanceCollections.hotels).doc(propertyId),
    {
      propertyId,
      dirty: true,
      coverageComplete: false,
      freshness: "stale",
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

/** True when a rebuild lost the publication race against another writer. */
function isFinanceUpdating(error: unknown): error is ApiException {
  return error instanceof ApiException && error.code === "FINANCE_UPDATING";
}

// One rebuild per property per process. A finance page refetches several
// endpoints at once after every command; without this each request starts its
// own full rebuild, they invalidate each other's publication guard, and the
// losers surface a 503 to the operator.
const rebuildsInFlight = new WeakMap<
  Firestore,
  Map<string, Promise<AdminHotelFinanceSummaryDoc | null>>
>();

/**
 * Rebuilds `hotelAdminFinanceSummaryV1/{propertyId}` and deterministic
 * `hotelAdminFinanceQueueV1` tasks for a hotel from existing projections and
 * authoritative booking/payout/dues/readiness/settings docs. Never alters journal.
 */
export function rebuildAdminFinanceProjectionForProperty(
  db: Firestore,
  propertyId: string,
  now = new Date(),
): Promise<AdminHotelFinanceSummaryDoc | null> {
  let inFlight = rebuildsInFlight.get(db);
  if (!inFlight) {
    inFlight = new Map();
    rebuildsInFlight.set(db, inFlight);
  }
  const pending = inFlight.get(propertyId);
  if (pending) return pending;

  const run = rebuildAdminFinanceProjectionWithRetry(db, propertyId, now);
  inFlight.set(propertyId, run);
  const release = () => {
    if (inFlight.get(propertyId) === run) inFlight.delete(propertyId);
  };
  run.then(release, release);
  return run;
}

/**
 * Recomputes a bounded number of times when another process (worker or web
 * instance) published first. Retrying with fresh reads keeps the result
 * authoritative instead of failing the request outright.
 */
async function rebuildAdminFinanceProjectionWithRetry(
  db: Firestore,
  propertyId: string,
  now: Date,
): Promise<AdminHotelFinanceSummaryDoc | null> {
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await rebuildAdminFinanceProjectionOnce(
        db,
        propertyId,
        attempt === 1 ? now : new Date(),
      );
    } catch (error) {
      if (!isFinanceUpdating(error) || attempt >= maxAttempts) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, 60 * attempt + Math.random() * 90),
      );
    }
  }
}

async function rebuildAdminFinanceProjectionOnce(
  db: Firestore,
  propertyId: string,
  now = new Date(),
): Promise<AdminHotelFinanceSummaryDoc | null> {
  const propertySnap = await db.collection("properties").doc(propertyId).get();
  if (!propertySnap.exists) {
    // Property removed: remove summary & any lingering queue docs cleanly.
    const existingQueue = await db
      .collection(adminFinanceCollections.queue)
      .where("propertyId", "==", propertyId)
      .select()
      .get();
    const deletes = [...existingQueue.docs.map((q) => (tx: FirebaseFirestore.Transaction) => { tx.delete(q.ref); }),
      (tx: FirebaseFirestore.Transaction) => { tx.delete(db.collection(adminFinanceCollections.hotels).doc(propertyId)); }];
    await publishAdminFinanceProjection(db, [propertySnap], deletes);
    return null;
  }

  await ensureFreshOwnerProjections(db, propertyId, now);
  const summaryRef = db.collection(adminFinanceCollections.hotels).doc(propertyId);
  const publicationMarker = await summaryRef.get();
  const ownerOverviewSnap = await db.collection(ownerFinanceCollections.overview).doc(propertyId).get();
  const ownerOverview = ownerOverviewSnap.data() as OwnerFinanceOverviewDoc;

  const nowIso = now.toISOString();
  const [
    bookingsSnap,
    payoutsSnap,
    reportsSnap,
    globalPolicySnap,
    hotelPolicySnap,
    existingQueueSnap,
    readinessState,
  ] = await Promise.all([
    db
      .collection(ownerFinanceCollections.bookings)
      .where("propertyId", "==", propertyId)
      .get(),
    db
      .collection("hotelPayoutsV1")
      .where("propertyId", "==", propertyId)
      .where("status", "==", "Prepared")
      .get(),
    db
      .collection(duesReportsCollection)
      .where("propertyId", "==", propertyId)
      .where("status", "==", "awaiting_verification")
      .get(),
    db.collection("hotelFinanceSettingsV1").doc("global").get(),
    db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`).get(),
    db
      .collection(adminFinanceCollections.queue)
      .where("propertyId", "==", propertyId)
      .select()
      .get(),
    db.runTransaction((tx) => readinessSnapshotFromDb(db, tx, propertyId)),
  ]);

  const hotelName = String(propertySnap.get("name") || propertyId);
  const city = String(
    propertySnap.get("address")?.city ?? propertySnap.get("city") ?? "",
  );
  const state = String(
    propertySnap.get("address")?.state ?? propertySnap.get("state") ?? "",
  );
  const timezone = String(propertySnap.get("timezone") || "Asia/Kolkata");
  const ownerId =
    String(propertySnap.get("ownerId") || propertySnap.get("partnerId") || "") ||
    null;

  const globalPolicy = policySchema.parse(globalPolicySnap.get("settings") ?? {});
  const hotelPolicy = policySchema.parse(hotelPolicySnap.get("settings") ?? {});
  const resolvedPolicy = resolvePolicy(globalPolicy, hotelPolicy).effective;
  const minimumPayoutPaise =
    typeof resolvedPolicy.minimumPayoutPaise === "number"
      ? resolvedPolicy.minimumPayoutPaise
      : null;

  const rStatus = readinessStatus(readinessState.complete, readinessState.reviewed);
  const readinessActionRequired = rStatus.status !== "Ready for payouts";

  const bookingDocs = bookingsSnap.docs.map(
    (d) => d.data() as OwnerFinanceBookingDoc,
  );
  const preparedPayouts = payoutsSnap.docs.map((d) => d.data() as Payout);
  const pendingReports = reportsSnap.docs.map(
    (d) => d.data() as DuesReport,
  );

  const accountingIssueBookings = bookingDocs.filter(
    (b) => b.stage === "awaiting_evidence_review" || b.isStaleOrInvalid,
  );
  const deductionReviewBookings = bookingDocs.filter(
    (b) => b.stage === "awaiting_deduction_review",
  );

  const pendingReportsPaise = pendingReports.reduce(
    (sum, r) => sum + Number(r.amountPaise || 0),
    0,
  );

  const coverageComplete =
    !ownerOverview.dirty &&
    ownerOverview.processingCount === 0 &&
    ownerOverview.staleCount === 0 &&
    !bookingDocs.some((b) => b.dirty || b.isProcessing || b.isStaleOrInvalid);

  const freshness: AdminHotelFreshness = bookingDocs.some((b) => b.dirty || b.isProcessing) || ownerOverview.processingCount > 0
    ? "updating"
    : !coverageComplete
      ? "stale"
      : "fresh";

  // Critical invariant: stale, updating, or incomplete projections CANNOT appear as verified ready balances.
  const rawReadyForPaymentPaise = ownerOverview.readyForPaymentPaise;
  const readyForPaymentPaise = coverageComplete ? rawReadyForPaymentPaise : 0;
  const belowMinimumPayout =
    coverageComplete &&
    minimumPayoutPaise !== null &&
    readyForPaymentPaise > 0 &&
    readyForPaymentPaise < minimumPayoutPaise;

  const reviewItemsCount =
    accountingIssueBookings.length +
    pendingReports.length +
    deductionReviewBookings.length +
    preparedPayouts.length +
    (readinessActionRequired ? 1 : 0);

  const summaryDoc: AdminHotelFinanceSummaryDoc = {
    propertyId,
    hotelName,
    normalizedHotelName: normalizeName(hotelName),
    city,
    state,
    timezone,
    ownerId,
    propertyVersion: propertySnap.updateTime!.toDate().toISOString(),
    readyForPaymentPaise,
    rawReadyForPaymentPaise,
    readyBookingsCount: ownerOverview.readyBookingsCount,
    preparedPayoutsPaise: ownerOverview.preparedPayoutsPaise,
    preparedPayoutsCount: ownerOverview.preparedPayoutsCount,
    awaitingClearance: ownerOverview.awaitingClearance,
    awaitingTotalKnownPaise: ownerOverview.awaitingClearance.totalKnownPaise,
    duesPaise: ownerOverview.youOweHelpkeyPaise,
    collectibleDuesBookingsCount: ownerOverview.collectibleDuesBookingsCount,
    pendingReportsCount: pendingReports.length,
    pendingReportsPaise,
    accountingIssueCount: accountingIssueBookings.length,
    deductionReviewCount: deductionReviewBookings.length,
    readinessStatus: rStatus.status,
    readinessNext: rStatus.next,
    readinessActionRequired,
    bankVerified:
      readinessState.complete.bank && readinessState.reviewed.bank,
    businessVerified:
      readinessState.complete.business && readinessState.reviewed.business,
    maskedAccount: readinessState.masked?.maskedAccount ?? null,
    bankVersion: readinessState.bankVersion,
    minimumPayoutPaise,
    belowMinimumPayout,
    reviewItemsCount,
    processingCount: ownerOverview.processingCount,
    staleCount: ownerOverview.staleCount,
    coverageComplete,
    freshness,
    nextWaitingExpiryAt: ownerOverview.nextWaitingExpiryAt,
    nextRefreshAt: ownerOverview.nextWaitingExpiryAt ?? "9999-12-31T23:59:59.999Z",
    globalPolicyRevision: Number(globalPolicySnap.get("revision") ?? 0),
    hotelPolicyRevision: Number(hotelPolicySnap.get("revision") ?? 0),
    searchTokens: buildSearchTokens([
      propertyId,
      hotelName,
      city,
      state,
      readinessState.masked?.maskedAccount ?? null,
    ]),
    dirty: !coverageComplete,
    projectedAt: nowIso,
    projectionVersion: ADMIN_PROJECTION_VERSION,
  };

  // Build deterministic queue items across the 5 priority categories
  const queueDocs: AdminFinanceQueueDoc[] = [];

  for (const b of accountingIssueBookings) {
    const id = `q_${hash([propertyId, "ev", b.bookingId]).slice(0, 20)}`;
    queueDocs.push({
      id,
      propertyId,
      hotelName,
      city,
      category: "accounting_evidence",
      categoryPriority: ADMIN_QUEUE_PRIORITY.accounting_evidence,
      recordId: b.bookingId,
      reference: b.reference,
      targetTab: "bookings",
      title:
        b.bookingStatus === "no_show"
          ? `No-show review · ${b.reference}`
          : b.bookingStatus === "cancelled"
            ? `Cancellation review · ${b.reference}`
            : `Settlement review · ${b.reference}`,
      detail: b.ownerSummary || "Booking requires accounting verification before settlement.",
      amountPaise: b.awaitingClearanceAmountPaise,
      createdAt: b.sortAt || b.checkoutAt || nowIso,
      projectedAt: nowIso,
      projectionVersion: ADMIN_PROJECTION_VERSION,
    });
  }

  for (const rep of pendingReports) {
    const id = `q_${hash([propertyId, "rep", rep.id]).slice(0, 20)}`;
    queueDocs.push({
      id,
      propertyId,
      hotelName,
      city,
      category: "payment_report",
      categoryPriority: ADMIN_QUEUE_PRIORITY.payment_report,
      recordId: rep.id,
      reference: rep.reference,
      targetTab: "dues",
      title: `Owner payment report awaiting verification · ${rep.reference}`,
      detail: `${rep.method.replaceAll("_", " ").toUpperCase()} (${rep.transactionReference}) · Submitted ${rep.paymentDate}`,
      amountPaise: rep.amountPaise,
      createdAt: rep.submittedAt || nowIso,
      projectedAt: nowIso,
      projectionVersion: ADMIN_PROJECTION_VERSION,
    });
  }

  for (const b of deductionReviewBookings) {
    const id = `q_${hash([propertyId, "ded", b.bookingId]).slice(0, 20)}`;
    queueDocs.push({
      id,
      propertyId,
      hotelName,
      city,
      category: "deduction_assessment",
      categoryPriority: ADMIN_QUEUE_PRIORITY.deduction_assessment,
      recordId: b.bookingId,
      reference: b.reference,
      targetTab: "payouts",
      title: `Assess deductions · ${b.reference}`,
      detail: "Amount before unassessed deductions. Confirm statutory, tax, gateway, and other deductions.",
      amountPaise: b.awaitingClearanceAmountPaise,
      createdAt: b.checkoutAt || b.sortAt || nowIso,
      projectedAt: nowIso,
      projectionVersion: ADMIN_PROJECTION_VERSION,
    });
  }

  for (const p of preparedPayouts) {
    const id = `q_${hash([propertyId, "pay", p.id]).slice(0, 20)}`;
    queueDocs.push({
      id,
      propertyId,
      hotelName,
      city,
      category: "prepared_payout",
      categoryPriority: ADMIN_QUEUE_PRIORITY.prepared_payout,
      recordId: p.id,
      reference: p.reference,
      targetTab: "payouts",
      title: `Record prepared payout · ${p.reference}`,
      detail: `${p.bookings.length} booking(s) reserved · payment not yet recorded.`,
      amountPaise: p.finalPaise,
      createdAt: p.createdAt || nowIso,
      projectedAt: nowIso,
      projectionVersion: ADMIN_PROJECTION_VERSION,
    });
  }

  if (readinessActionRequired) {
    const id = `q_${hash([propertyId, "rdy"]).slice(0, 20)}`;
    queueDocs.push({
      id,
      propertyId,
      hotelName,
      city,
      category: "readiness",
      categoryPriority: ADMIN_QUEUE_PRIORITY.readiness,
      recordId: propertyId,
      reference: readinessState.masked?.maskedAccount ?? hotelName,
      targetTab: "settings",
      title: `Readiness check · ${rStatus.status}`,
      detail: `Review ${rStatus.next ?? "bank & business"} payout readiness details.`,
      amountPaise: null,
      createdAt: propertySnap.get("updatedAt")?.toDate?.()?.toISOString?.() ?? nowIso,
      projectedAt: nowIso,
      projectionVersion: ADMIN_PROJECTION_VERSION,
    });
  }

  const nextQueueIds = new Set(queueDocs.map((q) => q.id));
  const writes: Array<(batch: FirebaseFirestore.Transaction) => void> = [];

  for (const q of queueDocs) {
    writes.push((batch) =>
      batch.set(db.collection(adminFinanceCollections.queue).doc(q.id), q),
    );
  }
  for (const existing of existingQueueSnap.docs) {
    if (!nextQueueIds.has(existing.id)) {
      writes.push((batch) => batch.delete(existing.ref));
    }
  }

  // Publish the clean summary last. Every chunk observes the same invalidation
  // marker, so a concurrent financial command cannot be erased by this rebuild.
  const guardSnaps = [publicationMarker, ownerOverviewSnap, propertySnap, globalPolicySnap, hotelPolicySnap,
    readinessState.bank, readinessState.reviews, readinessState.invoice,
    ...(readinessState.profile ? [readinessState.profile] : [])];
  writes.push((tx) => tx.set(summaryRef, summaryDoc));
  if (!await publishAdminFinanceProjection(db, guardSnaps, writes)) {
    await db.runTransaction(async (tx) => { markAdminFinanceDirty(db, tx, propertyId); });
    throw new ApiException("FINANCE_UPDATING", 503, "Hotel finances changed during refresh. Please retry shortly.");
  }

  return summaryDoc;
}

/**
 * Ensures the admin summary & queue for a property reflect waiting-period
 * expiry and any dirty/missing state without scanning unrelated hotels.
 */
export async function ensureFreshAdminProjections(
  db: Firestore,
  propertyId: string,
  now = new Date(),
): Promise<AdminHotelFinanceSummaryDoc | null> {
  const nowIso = now.toISOString();
  const [summarySnap, globalSnap, propertySnap] = await Promise.all([
    db.collection(adminFinanceCollections.hotels).doc(propertyId).get(),
    db.collection("hotelFinanceSettingsV1").doc("global").get(),
    db.collection("properties").doc(propertyId).get(),
  ]);
  const summary = summarySnap.data() as AdminHotelFinanceSummaryDoc | undefined;
  const globalRev = Number(globalSnap.get("revision") ?? 0);

  const expiredWaiting =
    summary?.nextWaitingExpiryAt != null &&
    summary.nextWaitingExpiryAt <= nowIso;
  const policyStale =
    summary != null && summary.globalPolicyRevision !== globalRev;

  if (
    !summarySnap.exists ||
    !summary ||
    (summary.projectionVersion ?? 0) < ADMIN_PROJECTION_VERSION ||
    summary.dirty ||
    expiredWaiting ||
    policyStale ||
    !propertySnap.exists ||
    summary.propertyVersion !== propertySnap.updateTime?.toDate().toISOString() ||
    now.getTime() - Date.parse(summary.projectedAt) >= 5 * 60_000
  ) {
    try {
      return await rebuildAdminFinanceProjectionForProperty(db, propertyId, now);
    } catch (error) {
      if (!isFinanceUpdating(error) || !summary) throw error;
      // A concurrent writer republished while we were rebuilding. Reads must
      // not fail because of that: the stored summary is already marked dirty by
      // the failed publish, so surface it as updating and keep verified ready
      // totals excluded until the next successful rebuild.
      return {
        ...summary,
        dirty: true,
        coverageComplete: false,
        freshness: "updating",
        readyForPaymentPaise: 0,
        belowMinimumPayout: false,
      };
    }
  }

  return summary;
}

/**
 * Bounded background sweep: refreshes expired waiting periods and dirty hotel
 * admin summaries (up to `limit` hotels per pass) for all-hotels views.
 */
export async function refreshBoundedStaleAdminSummaries(
  db: Firestore,
  now = new Date(),
  limit = 15,
): Promise<number> {
  const nowIso = now.toISOString();
  const [dirtySnap, expiredSnap] = await Promise.all([
    db
      .collection(adminFinanceCollections.hotels)
      .where("dirty", "==", true)
      .limit(limit)
      .get(),
    db
      .collection(adminFinanceCollections.hotels)
      .where("nextWaitingExpiryAt", ">", "")
      .where("nextWaitingExpiryAt", "<=", nowIso)
      .limit(limit)
      .get(),
  ]);

  // Rotate through properties as well as known dirty summaries. This discovers
  // newly added hotels and policy/identity changes without a full request-time scan.
  const checkpointRef = db.collection("backfillCheckpoints").doc("admin_finance_sweep");
  const checkpoint = await checkpointRef.get();
  let propertiesQuery = db.collection("properties").orderBy("__name__").limit(Math.max(1, Math.floor(limit / 2)));
  if (checkpoint.get("lastId")) propertiesQuery = propertiesQuery.startAfter(checkpoint.get("lastId"));
  const properties = await propertiesQuery.select().get();
  let summaryQuery = db.collection(adminFinanceCollections.hotels).orderBy("__name__").limit(1);
  if (checkpoint.get("summaryLastId")) summaryQuery = summaryQuery.startAfter(checkpoint.get("summaryLastId"));
  const summaries = await summaryQuery.select().get();
  const ids = [
    ...new Set([
      ...properties.docs.map((d) => d.id),
      ...summaries.docs.map((d) => d.id),
      ...dirtySnap.docs.map((d) => d.id),
      ...expiredSnap.docs.map((d) => d.id),
    ]),
  ].slice(0, limit);

  for (const id of ids) {
    try {
      await ensureFreshAdminProjections(db, id, now);
    } catch (error) {
      console.error(JSON.stringify({ event: "admin_finances.refresh_failed", propertyId: id,
        message: error instanceof Error ? error.message : "Unknown projection error" }));
    }
  }
  await checkpointRef.set({ lastId: properties.docs.at(-1)?.id ?? null, summaryLastId: summaries.docs.at(-1)?.id ?? null });
  return ids.length;
}
