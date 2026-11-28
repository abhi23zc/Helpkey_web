import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildUnifiedAdminFinanceUrl,
  buildLegacyAdminFinanceUrl,
  isAdminUnifiedFinancesEnabled,
} from "@/lib/admin-finances/rollout";
import { ADMIN_QUEUE_PRIORITY } from "@/lib/admin-finances/projections";

describe("Admin Finances rollout & redirects", () => {
  it("retains hotel and record context when rolling unified links back to legacy pages", () => {
    expect(buildLegacyAdminFinanceUrl({propertyId: "hotel", tab: "payouts", payoutId: "batch"})).toBe("/admin/payouts?propertyId=hotel&payoutId=batch");
    expect(buildLegacyAdminFinanceUrl({view: "settings"})).toBe("/admin/finance-settings");
    expect(buildLegacyAdminFinanceUrl({propertyId: "hotel", tab: "settings"})).toBe("/admin/properties/hotel/payout-readiness?propertyId=hotel");
  });
  it("supports server-side rollout switch for clean rollback", () => {
    const prev = process.env.ADMIN_UNIFIED_FINANCES;
    try {
      delete process.env.ADMIN_UNIFIED_FINANCES;
      expect(isAdminUnifiedFinancesEnabled()).toBe(true);
      process.env.ADMIN_UNIFIED_FINANCES = "1";
      expect(isAdminUnifiedFinancesEnabled()).toBe(true);
      process.env.ADMIN_UNIFIED_FINANCES = "0";
      expect(isAdminUnifiedFinancesEnabled()).toBe(false);
      process.env.ADMIN_UNIFIED_FINANCES = "false";
      expect(isAdminUnifiedFinancesEnabled()).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.ADMIN_UNIFIED_FINANCES;
      else process.env.ADMIN_UNIFIED_FINANCES = prev;
    }
  });

  it("maps legacy admin finance URLs while preserving hotel and record IDs", () => {
    expect(
      buildUnifiedAdminFinanceUrl("accounting", {
        propertyId: "prop-1",
        bookingId: "bk-9",
      }),
    ).toBe("/admin/finances?propertyId=prop-1&tab=bookings&bookingId=bk-9");

    expect(
      buildUnifiedAdminFinanceUrl("payouts", {
        propertyId: "prop-1",
        payoutId: "pay-2",
      }),
    ).toBe("/admin/finances?propertyId=prop-1&tab=payouts&payoutId=pay-2");

    expect(
      buildUnifiedAdminFinanceUrl("dues", {
        propertyId: "prop-1",
        reportId: "rep-4",
        paymentId: "rec-7",
      }),
    ).toBe(
      "/admin/finances?propertyId=prop-1&tab=dues&reportId=rep-4&paymentId=rec-7",
    );

    expect(
      buildUnifiedAdminFinanceUrl("finance-settings", { propertyId: "prop-1" }),
    ).toBe("/admin/finances?propertyId=prop-1&tab=settings");

    expect(buildUnifiedAdminFinanceUrl("finance-settings")).toBe(
      "/admin/finances?view=settings",
    );

    expect(
      buildUnifiedAdminFinanceUrl("readiness", { propertyId: "prop-1" }),
    ).toBe("/admin/finances?propertyId=prop-1&tab=settings");

    expect(buildUnifiedAdminFinanceUrl("dues")).toBe(
      "/admin/finances?view=queue&category=payment_report",
    );
  });

  it("keeps queue categories ordered from accounting/evidence to readiness", () => {
    expect(ADMIN_QUEUE_PRIORITY.accounting_evidence).toBeLessThan(
      ADMIN_QUEUE_PRIORITY.payment_report,
    );
    expect(ADMIN_QUEUE_PRIORITY.payment_report).toBeLessThan(
      ADMIN_QUEUE_PRIORITY.deduction_assessment,
    );
    expect(ADMIN_QUEUE_PRIORITY.deduction_assessment).toBeLessThan(
      ADMIN_QUEUE_PRIORITY.prepared_payout,
    );
    expect(ADMIN_QUEUE_PRIORITY.prepared_payout).toBeLessThan(
      ADMIN_QUEUE_PRIORITY.readiness,
    );
  });

  it("declares composite and aggregate indexes for admin summaries and queue", () => {
    const raw = JSON.parse(
      readFileSync(path.resolve("firestore.indexes.json"), "utf8"),
    ) as {
      indexes: {
        collectionGroup: string;
        fields: { fieldPath: string; order?: string; arrayConfig?: string }[];
      }[];
    };

    const summaryIndexes = raw.indexes.filter(
      (i) => i.collectionGroup === "hotelAdminFinanceSummaryV1",
    );
    const queueIndexes = raw.indexes.filter(
      (i) => i.collectionGroup === "hotelAdminFinanceQueueV1",
    );

    expect(summaryIndexes.length).toBeGreaterThanOrEqual(10);
    expect(
      summaryIndexes.some((i) =>
        i.fields.some((f) => f.fieldPath === "readyForPaymentPaise"),
      ),
    ).toBe(true);
    expect(
      summaryIndexes.some((i) =>
        i.fields.some((f) => f.fieldPath === "rawReadyForPaymentPaise"),
      ),
    ).toBe(true);
    expect(queueIndexes.length).toBeGreaterThanOrEqual(4);
  });
  it("includes every sum field in global aggregate indexes, including expiry-safe verified totals", () => {
    const {indexes} = JSON.parse(readFileSync(path.resolve("firestore.indexes.json"), "utf8"));
    for (const fields of [
      ["collectibleDuesBookingsCount", "duesPaise", "preparedPayoutsCount", "preparedPayoutsPaise"],
      ["pendingReportsCount", "pendingReportsPaise", "processingCount", "reviewItemsCount", "staleCount"],
      ["coverageComplete", "freshness", "globalPolicyRevision", "projectionVersion", "nextRefreshAt", "readyForPaymentPaise"],
    ]) expect(indexes.some((i: {collectionGroup: string; fields: {fieldPath: string}[]}) =>
      i.collectionGroup === "hotelAdminFinanceSummaryV1" && JSON.stringify(i.fields.map((f) => f.fieldPath)) === JSON.stringify(fields))).toBe(true);
  });

});
