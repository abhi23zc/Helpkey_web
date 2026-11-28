import "server-only";
import { AggregateField, FieldPath } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb as db } from "../firebase/admin";
import { ApiException } from "../api/errors";
import { hash } from "../accounting/domain";
import { decodeCursor } from "../api/pagination";
import { authorizeFinanceAdmin } from "../finance-settings/service";
import { policySchema, resolvePolicy } from "../finance-settings/domain";
import {
  ensureFreshOwnerProjections,
  ownerFinanceCollections,
  PROJECTION_VERSION,
  syncOwnerActivityForProperty,
  type OwnerFinanceActivityDoc,
  type OwnerFinanceBookingDoc,
  type OwnerFinanceOverviewDoc,
} from "../finances/projections";
import { scanFinancePage, validFinanceDate } from "../finances/pagination";
import { readinessStatus } from "../payout-readiness/domain";
import { readinessInTransaction } from "../payout-readiness/service";
import { duesReportsCollection } from "../dues/report-domain";
import {
  adminFinanceCollections,
  ADMIN_PROJECTION_VERSION,
  ensureFreshAdminProjections,
  refreshBoundedStaleAdminSummaries,
  type AdminFinanceQueueDoc,
  type AdminHotelFinanceSummaryDoc,
  type AdminQueueCategory,
} from "./projections";
import type { Assessment } from "../payouts/deductions";
import type { Payout } from "../payouts/service";

const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !v.includes("/"));

const directorySortSchema = z.enum([
  "name",
  "highest_payable",
  "highest_dues",
  "most_review",
]);

const directoryFilterSchema = z.enum([
  "all",
  "needs_review",
  "stale_updating",
  "has_dues",
  "has_ready",
  "readiness_issue",
]);

const queueCategorySchema = z.enum([
  "all",
  "accounting_evidence",
  "payment_report",
  "deduction_assessment",
  "prepared_payout",
  "readiness",
]);

function adminCursor(raw?: string | null) {
  if (!raw) return null;
  try {
    if (raw.length > 2048) throw new Error("INVALID_CURSOR");
    return decodeCursor(raw);
  } catch {
    throw new ApiException("INVALID_CURSOR", 422, "Invalid finance pagination cursor. Refresh the list and retry.");
  }
}

export type AdminGlobalFinancesDto = {
  totals: {
    readyForPaymentPaise: number;
    excludedStaleReadyPaise: number;
    preparedPayoutsPaise: number;
    preparedPayoutsCount: number;
    duesOwedPaise: number;
    collectibleDuesBookingsCount: number;
    pendingReportsPaise: number;
    pendingReportsCount: number;
    reviewItemsCount: number;
    updatingCount: number;
    staleCount: number;
  };
  coverage: {
    totalPropertiesCount: number;
    summarizedHotelsCount: number;
    freshHotelsCount: number;
    staleOrIncompleteHotelsCount: number;
    coverageComplete: boolean;
    computedAt: string;
  };
  queuePreview: AdminFinanceQueueDoc[];
  directory: {
    items: AdminHotelFinanceSummaryDoc[];
    nextCursor: string | null;
  };
};

export type AdminHotelOverviewDto = {
  summary: AdminHotelFinanceSummaryDoc;
  hotel: {
    id: string;
    name: string;
    city: string;
    state: string;
    timezone: string;
  };
  readiness: {
    status: string;
    next: string | null;
    version: string;
    bankVersion: string;
    complete: Record<"business" | "bank" | "commercial", boolean>;
    reviewed: Record<"business" | "bank" | "commercial", boolean>;
    maskedBank: {
      holderName: string;
      maskedAccount: string;
      ifsc: string;
      bankName: string;
      version: string;
    } | null;
  };
  policySummary: {
    minimumPayoutPaise: number | null;
    payoutDelayDays: number | null;
    payoutCycle: string | null;
    payoutWeekday: string | null;
    duesWarningPaise: number | null;
    duesLimitPaise: number | null;
  };
  preparedPayouts: {
    id: string;
    reference: string;
    finalPaise: number;
    bookingsCount: number;
    createdAt: string;
  }[];
  pendingReportsSummary: {
    count: number;
    amountPaise: number;
    topReportIds: string[];
  };
  recommendedActions: {
    id: string;
    priority: number;
    category?: AdminQueueCategory;
    title: string;
    detail: string;
    tab: "bookings" | "payouts" | "dues" | "settings";
    recordId: string | null;
    tone: "rose" | "gold" | "amber" | "sky" | "emerald";
  }[];
  freshness: {
    status: AdminHotelFinanceSummaryDoc["freshness"];
    coverageComplete: boolean;
    lastUpdatedAt: string;
    processingCount: number;
    staleCount: number;
    excludedStaleReadyPaise: number;
    message: string | null;
  };
};

export type AdminBookingRowDto = OwnerFinanceBookingDoc & {
  assessmentComplete: boolean;
  assessmentUpdatedAt: string | null;
  accountingLastError: string | null;
  accountingReasons: string[];
  hasMissingServiceTerms: boolean;
  reservationPayoutId: string | null;
  reservationStatus: string | null;
};

async function computeGlobalAggregates(nowIso: string) {
  const col = db.collection(adminFinanceCollections.hotels);
  const globalRevision = Number((await db.collection("hotelFinanceSettingsV1").doc("global").get()).get("revision") ?? 0);

  const [
    totalPropertiesAgg,
    allSummaryAggA,
    allSummaryAggB,
    freshSummaryAgg,
    staleSummaryAgg,
    incompleteCountAgg,
  ] = await Promise.all([
    db.collection("properties").count().get(),
    col
      .aggregate({
        count: AggregateField.count(),
        preparedPaise: AggregateField.sum("preparedPayoutsPaise"),
        preparedCount: AggregateField.sum("preparedPayoutsCount"),
        duesPaise: AggregateField.sum("duesPaise"),
        duesBookingsCount: AggregateField.sum("collectibleDuesBookingsCount"),
      })
      .get(),
    col
      .aggregate({
        pendingReportsPaise: AggregateField.sum("pendingReportsPaise"),
        pendingReportsCount: AggregateField.sum("pendingReportsCount"),
        reviewItemsCount: AggregateField.sum("reviewItemsCount"),
        processingCount: AggregateField.sum("processingCount"),
        staleCount: AggregateField.sum("staleCount"),
      })
      .get(),
    col
      .where("coverageComplete", "==", true)
      .where("freshness", "==", "fresh")
      .where("projectionVersion", "==", ADMIN_PROJECTION_VERSION)
      .where("globalPolicyRevision", "==", globalRevision)
      .where("nextRefreshAt", ">", nowIso)
      .aggregate({
        count: AggregateField.count(),
        readyForPaymentPaise: AggregateField.sum("readyForPaymentPaise"),
      })
      .get(),
    col
      .aggregate({
        count: AggregateField.count(),
        excludedRawReadyPaise: AggregateField.sum("rawReadyForPaymentPaise"),
      })
      .get(),
    col.where("dirty", "==", true).count().get(),
  ]);

  const totalPropertiesCount = Number(totalPropertiesAgg.data().count ?? 0);
  const allData = { ...allSummaryAggA.data(), ...allSummaryAggB.data() };
  const freshData = freshSummaryAgg.data();
  const staleData = staleSummaryAgg.data();

  const summarizedHotelsCount = Number(allData.count ?? 0);
  const freshHotelsCount = Number(freshData.count ?? 0);
  const dirtyCount = Number(incompleteCountAgg.data().count ?? 0);

  return {
    totals: {
      readyForPaymentPaise: Number(freshData.readyForPaymentPaise ?? 0),
      excludedStaleReadyPaise: Math.max(0, Number(staleData.excludedRawReadyPaise ?? 0) - Number(freshData.readyForPaymentPaise ?? 0)),
      preparedPayoutsPaise: Number(allData.preparedPaise ?? 0),
      preparedPayoutsCount: Number(allData.preparedCount ?? 0),
      duesOwedPaise: Number(allData.duesPaise ?? 0),
      collectibleDuesBookingsCount: Number(allData.duesBookingsCount ?? 0),
      pendingReportsPaise: Number(allData.pendingReportsPaise ?? 0),
      pendingReportsCount: Number(allData.pendingReportsCount ?? 0),
      reviewItemsCount: Number(allData.reviewItemsCount ?? 0),
      updatingCount: Number(allData.processingCount ?? 0),
      staleCount: Number(allData.staleCount ?? 0),
    },
    coverage: {
      totalPropertiesCount,
      summarizedHotelsCount,
      freshHotelsCount,
      staleOrIncompleteHotelsCount: Math.max(0, totalPropertiesCount - freshHotelsCount),
      coverageComplete:
        summarizedHotelsCount >= totalPropertiesCount &&
        freshHotelsCount === totalPropertiesCount &&
        dirtyCount === 0,
      computedAt: nowIso,
    },
  };
}

async function readAdminFinanceDirectory(params: { q?: string | null; filter?: string | null; sort?: string | null; cursor?: string | null; limit?: number }, nowIso: string) {
  const sort = directorySortSchema.parse(params.sort || "name");
  const filter = directoryFilterSchema.parse(params.filter || "all");
  const search = String(params.q ?? "")
    .trim()
    .toLowerCase();
  const limit = z.number().int().min(1).max(50).parse(params.limit ?? 20);

  const fingerprint = hash({ scope: "admin_directory", sort, filter, search });
  const cursor = adminCursor(params.cursor);
  if (cursor && cursor.values[0] !== fingerprint) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid directory pagination cursor.");
  }

  let dirQuery: FirebaseFirestore.Query = db.collection(adminFinanceCollections.hotels);

  if (search) {
    const firstToken =
      search.split(/[^a-z0-9]+/).filter(Boolean)[0] ?? search.slice(0, 20);
    if (firstToken.length >= 2) {
      dirQuery = dirQuery.where(
        "searchTokens",
        "array-contains",
        firstToken.slice(0, 16),
      );
    }
  }

  if (sort === "highest_payable") {
    dirQuery = dirQuery
      .orderBy("readyForPaymentPaise", "desc")
      .orderBy(FieldPath.documentId(), "asc");
  } else if (sort === "highest_dues") {
    dirQuery = dirQuery
      .orderBy("duesPaise", "desc")
      .orderBy(FieldPath.documentId(), "asc");
  } else if (sort === "most_review") {
    dirQuery = dirQuery
      .orderBy("reviewItemsCount", "desc")
      .orderBy(FieldPath.documentId(), "asc");
  } else {
    dirQuery = dirQuery
      .orderBy("normalizedHotelName", "asc")
      .orderBy(FieldPath.documentId(), "asc");
  }

  const sortValues = (row: AdminHotelFinanceSummaryDoc) => {
    if (sort === "highest_payable") return [row.readyForPaymentPaise];
    if (sort === "highest_dues") return [row.duesPaise];
    if (sort === "most_review") return [row.reviewItemsCount];
    return [row.normalizedHotelName];
  };

  const globalRevision = Number((await db.collection("hotelFinanceSettingsV1").doc("global").get()).get("revision") ?? 0);
  const verified = (row: AdminHotelFinanceSummaryDoc) => row.coverageComplete && !row.dirty &&
    row.freshness === "fresh" && row.projectionVersion === ADMIN_PROJECTION_VERSION &&
    row.globalPolicyRevision === globalRevision && (row.nextRefreshAt ?? "") > nowIso;
  const matches = (row: AdminHotelFinanceSummaryDoc) => {
    if (search) {
      const hay =
        `${row.hotelName} ${row.city} ${row.state} ${row.propertyId} ${row.maskedAccount ?? ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    switch (filter) {
      case "needs_review":
        return row.reviewItemsCount > 0;
      case "stale_updating":
        return !verified(row);
      case "has_dues":
        return row.duesPaise > 0;
      case "has_ready":
        return row.readyForPaymentPaise > 0 && verified(row);
      case "readiness_issue":
        return row.readinessActionRequired;
      default:
        return true;
    }
  };

  const directory = await scanFinancePage<AdminHotelFinanceSummaryDoc>({
      query: dirQuery,
      cursor,
      fingerprint,
      limit,
      matches,
      sortValues,
      maxExamined: 150,
    });
  return { ...directory, items: directory.items.map((row): AdminHotelFinanceSummaryDoc => verified(row) ? row : {
      ...row, readyForPaymentPaise: 0, coverageComplete: false,
      freshness: row.freshness === "updating" ? "updating" : "stale",
    }) };
}

export async function listAdminFinanceHotels(uid: string, params: {q?: string | null; cursor?: string | null}) {
  await authorizeFinanceAdmin(uid);
  const directory = await readAdminFinanceDirectory({...params, limit: 50}, new Date().toISOString());
  return {items: directory.items.map((h) => ({propertyId: h.propertyId, hotelName: h.hotelName})), nextCursor: directory.nextCursor};
}

export async function readAdminFinancesHome(
  uid: string,
  params: {
    q?: string | null;
    filter?: string | null;
    sort?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<AdminGlobalFinancesDto> {
  await authorizeFinanceAdmin(uid);

  const now = new Date();
  const nowIso = now.toISOString();

  // Bounded refresh for any dirty or waiting-period-expired summaries
  await refreshBoundedStaleAdminSummaries(db, now, 10);

  // If summaries have not been initialized at all yet (e.g. fresh environment),
  // bootstrap up to 15 properties safely without scanning unbounded datasets.
  const existingOne = await db
    .collection(adminFinanceCollections.hotels)
    .limit(1)
    .get();
  if (existingOne.empty) {
    const props = await db
      .collection("properties")
      .orderBy("__name__")
      .limit(15)
      .select()
      .get();
    for (const p of props.docs) {
      await ensureFreshAdminProjections(db, p.id, now);
    }
  }

  const [{ totals, coverage }, queuePreviewSnap, directory] = await Promise.all([
    computeGlobalAggregates(nowIso),
    db
      .collection(adminFinanceCollections.queue)
      .orderBy("categoryPriority", "asc")
      .orderBy("createdAt", "asc")
      .orderBy(FieldPath.documentId(), "asc")
      .limit(5)
      .get(),
    readAdminFinanceDirectory(params, nowIso),
  ]);

  return {
    totals,
    coverage,
    queuePreview: queuePreviewSnap.docs.map(
      (d) => d.data() as AdminFinanceQueueDoc,
    ),
    directory,
  };
}

export async function listAdminFinanceQueue(
  uid: string,
  params: {
    propertyId?: string | null;
    category?: string | null;
    recordId?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<{
  items: AdminFinanceQueueDoc[];
  nextCursor: string | null;
  directMatch: AdminFinanceQueueDoc | null;
}> {
  await authorizeFinanceAdmin(uid);

  const propertyId = params.propertyId?.trim() || null;
  if (propertyId) idSchema.parse(propertyId);
  if (propertyId) await ensureFreshAdminProjections(db, propertyId);
  else await refreshBoundedStaleAdminSummaries(db, new Date(), 10);

  const category = queueCategorySchema.parse(params.category || "all");
  const limit = z.number().int().min(1).max(50).parse(params.limit ?? 25);

  const fingerprint = hash({ scope: "admin_queue", propertyId, category });
  const cursor = adminCursor(params.cursor);
  if (cursor && cursor.values[0] !== fingerprint) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid queue cursor.");
  }

  let query: FirebaseFirestore.Query = db.collection(adminFinanceCollections.queue);
  if (propertyId) query = query.where("propertyId", "==", propertyId);
  if (category !== "all") {
    query = query
      .where("category", "==", category as AdminQueueCategory)
      .orderBy("createdAt", "asc")
      .orderBy(FieldPath.documentId(), "asc");
  } else {
    query = query
      .orderBy("categoryPriority", "asc")
      .orderBy("createdAt", "asc")
      .orderBy(FieldPath.documentId(), "asc");
  }

  const page = await scanFinancePage<AdminFinanceQueueDoc>({
    query,
    cursor,
    fingerprint,
    limit,
    matches: () => true,
    sortValues: (row) =>
      category !== "all"
        ? [row.createdAt]
        : [row.categoryPriority, row.createdAt],
    maxExamined: 150,
  });

  let directMatch: AdminFinanceQueueDoc | null = null;
  const recordId = params.recordId?.trim();
  if (recordId) {
    idSchema.parse(recordId);
    directMatch = page.items.find((item) => item.recordId === recordId || item.id === recordId) ?? null;
    if (!directMatch) {
      let lookup: FirebaseFirestore.Query = db
        .collection(adminFinanceCollections.queue)
        .where("recordId", "==", recordId)
        .limit(1);
      if (propertyId) lookup = lookup.where("propertyId", "==", propertyId);
      if (category !== "all") lookup = lookup.where("category", "==", category);
      const snap = await lookup.get();
      if (!snap.empty) {
        directMatch = snap.docs[0].data() as AdminFinanceQueueDoc;
      }
    }
  }

  return {
    items: page.items,
    nextCursor: page.nextCursor,
    directMatch,
  };
}

export async function readAdminHotelOverview(
  uid: string,
  propertyId: string,
): Promise<AdminHotelOverviewDto> {
  idSchema.parse(propertyId);
  await authorizeFinanceAdmin(uid);

  const now = new Date();
  const summary = await ensureFreshAdminProjections(db, propertyId, now);
  if (!summary) {
    throw new ApiException("NOT_FOUND", 404, "Property not found.");
  }

  const [
    readinessState,
    preparedSnap,
    reportsSnap,
    globalPolicySnap,
    hotelPolicySnap,
    queueSnap,
  ] = await Promise.all([
    db.runTransaction((tx) => readinessInTransaction(tx, propertyId)),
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
      .orderBy("categoryPriority", "asc")
      .orderBy("createdAt", "asc")
      .orderBy(FieldPath.documentId(), "asc")
      .limit(12)
      .get(),
  ]);

  const globalPolicy = policySchema.parse(globalPolicySnap.get("settings") ?? {});
  const hotelPolicy = policySchema.parse(hotelPolicySnap.get("settings") ?? {});
  const effective = resolvePolicy(globalPolicy, hotelPolicy).effective;

  const rStatus = readinessStatus(readinessState.complete, readinessState.reviewed);
  const preparedPayouts = preparedSnap.docs
    .map((d) => d.data() as Payout)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => ({
      id: p.id,
      reference: p.reference,
      finalPaise: p.finalPaise,
      bookingsCount: p.bookings.length,
      createdAt: p.createdAt,
    }));

  const pendingReports = reportsSnap.docs.map((d) => ({
    id: d.id,
    amountPaise: Number(d.get("amountPaise") ?? 0),
  }));

  const recommendedActions: AdminHotelOverviewDto["recommendedActions"] = queueSnap.docs.map(
    (doc) => {
      const q = doc.data() as AdminFinanceQueueDoc;
      return {
        id: q.id,
        priority: q.categoryPriority,
        category: q.category,
        title: q.title,
        detail: q.detail,
        tab: q.targetTab,
        recordId: q.recordId,
        tone:
          q.categoryPriority === 1
            ? "rose"
            : q.categoryPriority === 2
              ? "gold"
              : q.categoryPriority === 3
                ? "amber"
                : q.categoryPriority === 4
                  ? "sky"
                  : "emerald",
      };
    },
  );

  if (
    summary.coverageComplete &&
    summary.readyForPaymentPaise > 0 &&
    !summary.belowMinimumPayout &&
    !summary.readinessActionRequired &&
    preparedPayouts.length === 0
  ) {
    recommendedActions.push({
      id: `act_prepare_${propertyId}`,
      priority: 4,
      title: `Prepare payout batch (${summary.readyBookingsCount} ready bookings)`,
      detail: "Eligible balance meets the minimum payout threshold and bank readiness is verified.",
      tab: "payouts",
      recordId: null,
      tone: "emerald",
    });
  }

  return {
    summary,
    hotel: {
      id: summary.propertyId,
      name: summary.hotelName,
      city: summary.city,
      state: summary.state,
      timezone: summary.timezone,
    },
    readiness: {
      ...rStatus,
      version: readinessState.version,
      bankVersion: readinessState.bankVersion,
      complete: readinessState.complete,
      reviewed: readinessState.reviewed,
      maskedBank: readinessState.masked,
    },
    policySummary: {
      minimumPayoutPaise:
        typeof effective.minimumPayoutPaise === "number"
          ? effective.minimumPayoutPaise
          : null,
      payoutDelayDays:
        typeof effective.payoutDelayDays === "number"
          ? effective.payoutDelayDays
          : null,
      payoutCycle: effective.payoutCycle ?? null,
      payoutWeekday: effective.payoutWeekday ?? null,
      duesWarningPaise:
        typeof effective.duesWarningPaise === "number"
          ? effective.duesWarningPaise
          : null,
      duesLimitPaise:
        effective.duesLimit?.type === "limited"
          ? effective.duesLimit.amountPaise
          : null,
    },
    preparedPayouts,
    pendingReportsSummary: {
      count: pendingReports.length,
      amountPaise: pendingReports.reduce((s, r) => s + r.amountPaise, 0),
      topReportIds: pendingReports.slice(0, 5).map((r) => r.id),
    },
    recommendedActions,
    freshness: {
      status: summary.freshness,
      coverageComplete: summary.coverageComplete,
      lastUpdatedAt: summary.projectedAt,
      processingCount: summary.processingCount,
      staleCount: summary.staleCount,
      excludedStaleReadyPaise: summary.coverageComplete
        ? 0
        : summary.rawReadyForPaymentPaise,
      message: !summary.coverageComplete
        ? "Some booking projections are updating or stale and are excluded from verified ready totals."
        : null,
    },
  };
}

async function enrichAdminBookingRows(
  rows: OwnerFinanceBookingDoc[],
): Promise<AdminBookingRowDto[]> {
  if (rows.length === 0) return [];
  const refs = rows.map((r) => r.bookingId);
  const [stateSnaps, assessmentSnaps, reservationSnaps, bookingSnaps] =
    await Promise.all([
      db.getAll(
        ...refs.map((id) => db.collection("hotelAccountingStateV1").doc(id)),
      ),
      db.getAll(
        ...refs.map((id) => db.collection("hotelPayoutAssessmentsV1").doc(id)),
      ),
      db.getAll(
        ...refs.map((id) => db.collection("hotelPayoutReservationsV1").doc(id)),
      ),
      db.getAll(...refs.map((id) => db.collection("bookings").doc(id))),
    ]);

  return rows.map((row, idx) => {
    const state = stateSnaps[idx]?.data();
    const assessment = assessmentSnaps[idx]?.data() as Assessment | undefined;
    const reservation = reservationSnaps[idx]?.data();
    const booking = bookingSnaps[idx]?.data();

    const customizations = Array.isArray(booking?.customizations)
      ? booking.customizations
      : [];
    const hasMissingServiceTerms =
      row.stage === "awaiting_evidence_review" && customizations.length > 0;

    return {
      ...row,
      ...(row.dirty || row.isProcessing ? {
        stage: "processing" as const,
        filterGroup: "awaiting" as const,
        isProcessing: true,
        readyForPaymentPaise: 0,
        ownerSummary: "Accounting is updating. Last recorded amounts are not verified for a new payout.",
      } : {}),
      assessmentComplete: Boolean(
        assessment &&
          Object.values(assessment.items ?? {}).every(
            (v) => v && v.status !== "unknown",
          ),
      ),
      assessmentUpdatedAt: assessment?.assessedAt ?? null,
      accountingLastError:
        typeof state?.lastError === "string" ? state.lastError : null,
      accountingReasons: Array.isArray(state?.reasons)
        ? state.reasons.map(String)
        : [],
      hasMissingServiceTerms,
      reservationPayoutId:
        typeof reservation?.payoutId === "string" ? reservation.payoutId : null,
      reservationStatus:
        typeof reservation?.status === "string" ? reservation.status : null,
    };
  });
}

export async function listAdminHotelBookings(
  uid: string,
  propertyId: string,
  params: {
    q?: string | null;
    stage?: string | null;
    from?: string | null;
    to?: string | null;
    bookingId?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<{
  timezone: string;
  items: AdminBookingRowDto[];
  nextCursor: string | null;
  directBooking: AdminBookingRowDto | null;
}> {
  idSchema.parse(propertyId);
  await authorizeFinanceAdmin(uid);

  const now = new Date();
  await ensureFreshAdminProjections(db, propertyId, now);

  const propertySnap = await db.collection("properties").doc(propertyId).get();
  if (!propertySnap.exists) {
    throw new ApiException("NOT_FOUND", 404, "Property not found.");
  }
  const timezone = String(propertySnap.get("timezone") || "Asia/Kolkata");

  const search = String(params.q ?? "")
    .trim()
    .toLowerCase();
  const stage = (params.stage || "all").trim();
  const from = params.from?.trim() || null;
  const to = params.to?.trim() || null;
  if (from && !validFinanceDate(from)) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid from date.");
  }
  if (to && !validFinanceDate(to)) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid to date.");
  }
  if (from && to && from > to) throw new ApiException("VALIDATION_ERROR", 422, "From date must not be after to date.");
  const limit = z.number().int().min(1).max(50).parse(params.limit ?? 25);

  const fingerprint = hash({
    scope: "admin_bookings",
    propertyId,
    search,
    stage,
    from,
    to,
  });
  const cursor = adminCursor(params.cursor);
  if (cursor && cursor.values[0] !== fingerprint) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid bookings cursor.");
  }

  let query: FirebaseFirestore.Query = db
    .collection(ownerFinanceCollections.bookings)
    .where("propertyId", "==", propertyId);

  if (search) {
    const token = search.split(/[^a-z0-9]+/).filter(Boolean)[0] ?? search.slice(0, 16);
    if (token.length >= 2) {
      query = query.where("searchTokens", "array-contains", token.slice(0, 16));
    }
  }
  query = query.orderBy("sortAt", "desc").orderBy(FieldPath.documentId(), "desc");

  const page = await scanFinancePage<OwnerFinanceBookingDoc>({
    query,
    cursor,
    fingerprint,
    limit,
    matches: (row) => {
      if (row.projectionVersion !== PROJECTION_VERSION) return false;
      if (search) {
        const hay =
          `${row.reference} ${row.bookingId} ${row.payoutReference ?? ""}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      if (from && row.relevantDate < from) return false;
      if (to && row.relevantDate > to) return false;
      if (stage === "issues") {
        return (
          row.isStaleOrInvalid ||
          row.stage === "awaiting_evidence_review" ||
          row.stage === "awaiting_deduction_review" ||
          row.stage === "processing"
        );
      }
      if (stage !== "all" && row.filterGroup !== stage && row.stage !== stage) {
        return false;
      }
      return true;
    },
    sortValues: (row) => [row.sortAt],
    maxExamined: 200,
  });

  const enrichedItems = await enrichAdminBookingRows(page.items);

  let directBooking: AdminBookingRowDto | null = null;
  const bookingId = params.bookingId?.trim();
  if (bookingId) {
    idSchema.parse(bookingId);
    directBooking =
      enrichedItems.find((b) => b.bookingId === bookingId) ?? null;
    if (!directBooking) {
      const snap = await db
        .collection(ownerFinanceCollections.bookings)
        .doc(bookingId)
        .get();
      if (snap.exists && snap.get("propertyId") === propertyId) {
        const enriched = await enrichAdminBookingRows([
          snap.data() as OwnerFinanceBookingDoc,
        ]);
        directBooking = enriched[0] ?? null;
      }
    }
  }

  return {
    timezone,
    items: enrichedItems,
    nextCursor: page.nextCursor,
    directBooking,
  };
}

export async function listAdminHotelActivity(
  uid: string,
  propertyId: string,
  params: {
    q?: string | null;
    typeGroup?: string | null;
    from?: string | null;
    to?: string | null;
    activityId?: string | null;
    cursor?: string | null;
    limit?: number;
  } = {},
): Promise<{
  timezone: string;
  items: (OwnerFinanceActivityDoc & { statementUrl: string | null })[];
  nextCursor: string | null;
  directActivity: (OwnerFinanceActivityDoc & { statementUrl: string | null }) | null;
}> {
  idSchema.parse(propertyId);
  await authorizeFinanceAdmin(uid);

  const now = new Date();
  await ensureFreshOwnerProjections(db, propertyId, now);
  const overviewSnap = await db
    .collection(ownerFinanceCollections.overview)
    .doc(propertyId)
    .get();
  const overview = overviewSnap.data() as OwnerFinanceOverviewDoc | undefined;
  if (overview?.activityDirty) {
    await syncOwnerActivityForProperty(db, propertyId, now);
  }

  const propertySnap = await db.collection("properties").doc(propertyId).get();
  if (!propertySnap.exists) {
    throw new ApiException("NOT_FOUND", 404, "Property not found.");
  }
  const timezone = String(propertySnap.get("timezone") || "Asia/Kolkata");

  const search = String(params.q ?? "")
    .trim()
    .toLowerCase();
  const typeGroup = (params.typeGroup || "all").trim();
  const from = params.from?.trim() || null;
  const to = params.to?.trim() || null;
  if (from && !validFinanceDate(from)) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid from date.");
  }
  if (to && !validFinanceDate(to)) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid to date.");
  }
  if (from && to && from > to) throw new ApiException("VALIDATION_ERROR", 422, "From date must not be after to date.");
  const limit = z.number().int().min(1).max(50).parse(params.limit ?? 25);

  const fingerprint = hash({
    scope: "admin_activity",
    propertyId,
    search,
    typeGroup,
    from,
    to,
  });
  const cursor = adminCursor(params.cursor);
  if (cursor && cursor.values[0] !== fingerprint) {
    throw new ApiException("VALIDATION_ERROR", 422, "Invalid activity cursor.");
  }

  let query: FirebaseFirestore.Query = db
    .collection(ownerFinanceCollections.activity)
    .where("propertyId", "==", propertyId);
  if (search) {
    const token = search.split(/[^a-z0-9]+/).filter(Boolean)[0] ?? search.slice(0, 16);
    if (token.length >= 2) {
      query = query.where("searchTokens", "array-contains", token.slice(0, 16));
    }
  }
  query = query.orderBy("sortAt", "desc").orderBy(FieldPath.documentId(), "desc");

  const page = await scanFinancePage<OwnerFinanceActivityDoc>({
    query,
    cursor,
    fingerprint,
    limit,
    matches: (row) => {
      if (from && row.localDate < from) return false;
      if (to && row.localDate > to) return false;
      if (typeGroup !== "all" && row.typeGroup !== typeGroup) return false;
      if (search) {
        const hay = [
          row.id,
          row.payoutReference,
          row.receiptReference,
          row.transactionReference,
          ...row.bookingReferences.flatMap((b) => [b.bookingId, b.reference]),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    },
    sortValues: (row) => [row.sortAt],
    maxExamined: 200,
  });

  const withStatements = page.items.map((row) => ({
    ...row,
    statementUrl: row.payoutId
      ? `/api/admin/payouts/${encodeURIComponent(row.payoutId)}/statement?propertyId=${encodeURIComponent(propertyId)}`
      : null,
  }));

  let directActivity: (OwnerFinanceActivityDoc & { statementUrl: string | null }) | null = null;
  const activityId = params.activityId?.trim();
  if (activityId) {
    idSchema.parse(activityId);
    directActivity =
      withStatements.find(
        (a) =>
          a.id === activityId ||
          a.docId === activityId ||
          a.payoutId === activityId ||
          a.receiptId === activityId,
      ) ?? null;
    if (!directActivity) {
      const snap = await db
        .collection(ownerFinanceCollections.activity)
        .doc(hash([propertyId, activityId]))
        .get();
      if (snap.exists && snap.get("propertyId") === propertyId) {
        const row = snap.data() as OwnerFinanceActivityDoc;
        directActivity = {
          ...row,
          statementUrl: row.payoutId
            ? `/api/admin/payouts/${encodeURIComponent(row.payoutId)}/statement?propertyId=${encodeURIComponent(propertyId)}`
            : null,
        };
      }
    }
  }

  return {
    timezone,
    items: withStatements,
    nextCursor: page.nextCursor,
    directActivity,
  };
}
