import { beforeAll, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { accountingFixture } from "./helpers/accounting";
import { journalCollection, processAccounting } from "@/lib/accounting/posting";
import type { Deductions } from "@/lib/payouts/deductions";

vi.mock("@/lib/r2", () => ({
  createPrivateUploadUrl: async () => ({
    uploadUrl: "https://r2.test/upload",
    headers: {},
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }),
  createPrivateReadUrl: async (key: string) => ({
    url: `https://r2.test/read/${encodeURIComponent(key)}`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  }),
  verifyR2Object: async () => {},
  getPrivateObject: async () => new Uint8Array(),
  copyPrivateObject: async () => {},
  deletePrivateObject: async () => {},
}));

const safe = /^(127\.0\.0\.1|localhost):\d+$/.test(
  process.env.FIRESTORE_EMULATOR_HOST ?? "",
);

const zeroDeductions: Deductions = {
  commissionTax: { status: "not_applicable", reason: "Zero tax applicable" },
  statutory: { status: "not_applicable", reason: "No statutory deduction" },
  gatewayFees: { status: "not_applicable", reason: "No gateway deduction" },
  other: { status: "not_applicable", reason: "No other adjustments" },
};

describe.skipIf(!safe)(
  "Admin Finances Unified Backend (Emulator)",
  { timeout: 60000 },
  () => {
    const prefix = `adm-fin-${crypto.randomUUID().slice(0, 8)}`;
    const adminUid = `${prefix}-admin`;
    const inactiveAdminUid = `${prefix}-inactive-admin`;
    const ownerUid = `${prefix}-owner`;
    const strangerUid = `${prefix}-stranger`;

    const hotelAlpha = `${prefix}-h1`;
    const hotelBeta = `${prefix}-h2`;
    const hotelGamma = `${prefix}-h3`;

    let db: typeof import("@/lib/firebase/admin").adminDb;
    let adminProj: typeof import("@/lib/admin-finances/projections");
    let adminSvc: typeof import("@/lib/admin-finances/service");
    let payouts: typeof import("@/lib/payouts/service");
    let reports: typeof import("@/lib/dues/reports");
    let dues: typeof import("@/lib/dues/service");

    async function seedBooking(opts: {
      propertyId: string;
      bookingId: string;
      online: number;
      hotelCash: number;
      checkoutAt: string;
      delayDays?: number;
    }) {
      const f = accountingFixture(
        opts.online,
        opts.hotelCash,
        true,
        1000,
        opts.bookingId,
        opts.propertyId,
      );
      f.agreement.ownerId = ownerUid;
      if (opts.delayDays !== undefined) {
        f.agreement.terms.effective.payoutDelayDays = opts.delayDays;
      }
      f.b.actualCheckOutAt = opts.checkoutAt;
      f.b.createdAt = Timestamp.fromDate(new Date("2026-11-24T12:00:00Z"));
      if (f.proof) {
        (f.proof as unknown as { createdAt: string }).createdAt = opts.checkoutAt;
      }
      const batch = db.batch();
      batch.create(db.collection("bookings").doc(opts.bookingId), f.b);
      batch.create(
        db.collection("bookingFinanceAgreementsV1").doc(opts.bookingId),
        f.agreement,
      );
      if (f.proof) {
        batch.create(
          db
            .collection("bookingFinanceAgreementsV1")
            .doc(opts.bookingId)
            .collection("proofs")
            .doc("checkout"),
          f.proof,
        );
      }
      for (const r of f.sources.online) {
        batch.create(db.collection("paymentAttempts").doc(r.id), r);
      }
      for (const r of f.sources.property) {
        batch.create(db.collection("propertyPayments").doc(r.id), r);
      }
      await batch.commit();
      await processAccounting(db, opts.bookingId);
    }

    beforeAll(async () => {
      process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-helpkey-finance";
      delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;
      delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
      process.env.HOTEL_ACCOUNTING_START_AT = "2026-01-01T00:00:00Z";
      process.env.BACKGROUND_MODE = "legacy";

      db = (await import("@/lib/firebase/admin")).adminDb;
      adminProj = await import("@/lib/admin-finances/projections");
      adminSvc = await import("@/lib/admin-finances/service");
      payouts = await import("@/lib/payouts/service");
      reports = await import("@/lib/dues/reports");
      dues = await import("@/lib/dues/service");

      await Promise.all([
        db.collection("users").doc(adminUid).set({
          fullName: "Admin Tester",
          roles: ["admin"],
          isActive: true,
          accountStatus: "active",
        }),
        db.collection("users").doc(inactiveAdminUid).set({
          fullName: "Suspended Admin",
          roles: ["admin"],
          isActive: false,
          accountStatus: "active",
        }),
        db.collection("users").doc(ownerUid).set({
          fullName: "Hotel Owner",
          roles: ["partner"],
          isActive: true,
          accountStatus: "active",
        }),
        db.collection("users").doc(strangerUid).set({
          fullName: "Customer",
          roles: ["customer"],
          isActive: true,
          accountStatus: "active",
        }),
      ]);

      for (const [pid, name, city] of [
        [hotelAlpha, "Alpha Grand Jaipur", "Jaipur"],
        [hotelBeta, "Beta Coastal Kochi", "Kochi"],
        [hotelGamma, "Gamma Heritage Pune", "Pune"],
      ] as const) {
        await db.collection("properties").doc(pid).set({
          name,
          address: { city, state: "India", line1: "Main St", postalCode: "302001" },
          city,
          timezone: "Asia/Kolkata",
          ownerId: ownerUid,
          partnerId: ownerUid,
        });
        await db.collection("hotelFinanceSettingsV1").doc(`hotel_${pid}`).set({
          scope: "hotel",
          propertyId: pid,
          revision: 1,
          settings: {
            commissionBasisPoints: 1000,
            commissionBasis: "rooms",
            marketplaceCommission: true,
            directCommission: false,
            walkInCommission: false,
            guestPaymentOptions: ["full_online", "at_hotel"],
            payoutDelayDays: 0,
            payoutCycle: "daily",
            minimumPayoutPaise: 50000,
            duesLimit: { type: "unlimited" },
            duesWarningPaise: 500000,
            duesGraceDays: 7,
          },
        });
        await db.collection("propertyMemberships").doc(`${pid}_${ownerUid}`).set({
          propertyId: pid,
          userId: ownerUid,
          role: "owner",
          status: "active",
        });

        await seedBooking({
          propertyId: pid,
          bookingId: `${pid}-bk-init`,
          online: 210000,
          hotelCash: 0,
          checkoutAt: "2026-11-22T09:00:00.000Z",
          delayDays: 0,
        });
        await payouts.payoutCommand(adminUid, pid, {
          action: "assess",
          bookingId: `${pid}-bk-init`,
          expectedVersion: 0,
          items: zeroDeductions,
          requestId: crypto.randomUUID(),
        });
      }

      // Beta: prepare its ready payout so Ready and Prepared stay separate
      await payouts.payoutCommand(adminUid, hotelBeta, {
        action: "prepare",
        bookingIds: [`${hotelBeta}-bk-init`],
        requestId: crypto.randomUUID(),
      });

      // Gamma: add a pay-at-hotel collectible dues booking (₹200 commission dues)
      await seedBooking({
        propertyId: hotelGamma,
        bookingId: `${hotelGamma}-bk-dues`,
        online: 0,
        hotelCash: 210000,
        checkoutAt: "2026-11-22T09:00:00.000Z",
        delayDays: 0,
      });

      // Alpha: add waiting-period booking already past expiry
      await seedBooking({
        propertyId: hotelAlpha,
        bookingId: `${hotelAlpha}-bk-wait`,
        online: 210000,
        hotelCash: 0,
        checkoutAt: new Date(Date.now() - 48 * 3600_000).toISOString(),
        delayDays: 1,
      });

      await adminProj.rebuildAdminFinanceProjectionForProperty(db, hotelAlpha);
      await adminProj.rebuildAdminFinanceProjectionForProperty(db, hotelBeta);
      await adminProj.rebuildAdminFinanceProjectionForProperty(db, hotelGamma);
    }, 60000);

    it("enforces active admin-only authorization and masks bank details", async () => {
      for (const badUid of [ownerUid, strangerUid, inactiveAdminUid]) {
        await expect(adminSvc.readAdminFinancesHome(badUid)).rejects.toMatchObject({
          status: 403,
        });
        await expect(adminSvc.listAdminFinanceQueue(badUid)).rejects.toMatchObject({
          status: 403,
        });
        await expect(
          adminSvc.readAdminHotelOverview(badUid, hotelAlpha),
        ).rejects.toMatchObject({ status: 403 });
        await expect(
          adminSvc.listAdminHotelBookings(badUid, hotelAlpha),
        ).rejects.toMatchObject({ status: 403 });
        await expect(
          adminSvc.listAdminHotelActivity(badUid, hotelAlpha),
        ).rejects.toMatchObject({ status: 403 });
      }
    });

    it("computes multi-hotel totals independently of directory pagination and never nets payable/dues", async () => {
      const report = await reports.submitDuesReport(ownerUid, hotelGamma, {
        requestId: crypto.randomUUID(),
        amountPaise: 20000,
        paymentDate: "2026-11-26",
        method: "upi",
        transactionReference: `UTR-${prefix}-1`,
        notes: "Owner remittance",
      });

      await adminProj.rebuildAdminFinanceProjectionForProperty(db, hotelGamma);

      const page1 = await adminSvc.readAdminFinancesHome(adminUid, {
        limit: 2,
        sort: "name",
        q: prefix,
      });
      expect(page1.directory.items.length).toBe(2);
      expect(page1.directory.nextCursor).toBeTruthy();

      const page2 = await adminSvc.readAdminFinancesHome(adminUid, {
        limit: 2,
        sort: "name",
        q: prefix,
        cursor: page1.directory.nextCursor,
      });
      const combinedIds = [
        ...page1.directory.items,
        ...page2.directory.items,
      ].map((h) => h.propertyId);
      expect(combinedIds).toContain(hotelAlpha);
      expect(combinedIds).toContain(hotelBeta);
      expect(combinedIds).toContain(hotelGamma);

      // Totals include all 3 hotels despite limit=2 directory pagination
      expect(page1.totals.readyForPaymentPaise).toBeGreaterThanOrEqual(360000);
      expect(page1.totals.preparedPayoutsPaise).toBeGreaterThanOrEqual(180000);
      // Pending report does NOT reduce Gamma's ₹200 dues!
      expect(page1.totals.duesOwedPaise).toBeGreaterThanOrEqual(20000);
      expect(page1.totals.pendingReportsCount).toBeGreaterThanOrEqual(1);
      expect(page1.totals.pendingReportsPaise).toBeGreaterThanOrEqual(20000);

      // Priority queue direct lookup works independently & orders by priority
      const queue = await adminSvc.listAdminFinanceQueue(adminUid, {
        recordId: report.reportId,
      });
      expect(queue.directMatch?.recordId).toBe(report.reportId);
      const repIdx = queue.items.findIndex((i) => i.category === "payment_report");
      const dedIdx = queue.items.findIndex(
        (i) => i.category === "deduction_assessment",
      );
      const payIdx = queue.items.findIndex((i) => i.category === "prepared_payout");
      if (repIdx !== -1 && dedIdx !== -1) expect(repIdx).toBeLessThan(dedIdx);
      if (dedIdx !== -1 && payIdx !== -1) expect(dedIdx).toBeLessThan(payIdx);
    });

    it("excludes stale/dirty summaries from verified ready amounts until refreshed, without altering journal", async () => {
      const journalBefore = await db
        .collection(journalCollection)
        .where("propertyId", "==", hotelAlpha)
        .get();

      await db.runTransaction(async (tx) => {
        adminProj.markAdminFinanceDirty(db, tx, hotelAlpha);
      });
      const dirtySnap = await db
        .collection(adminProj.adminFinanceCollections.hotels)
        .doc(hotelAlpha)
        .get();
      expect(dirtySnap.get("dirty")).toBe(true);
      expect(dirtySnap.get("coverageComplete")).toBe(false);

      await db
        .collection("hotelOwnerFinanceBookingsV1")
        .doc(`${hotelAlpha}-bk-init`)
        .set({ isStaleOrInvalid: true }, { merge: true });
      await db
        .collection("hotelOwnerFinanceOverviewV1")
        .doc(hotelAlpha)
        .set({ staleCount: 1, dirty: true }, { merge: true });

      const rebuiltStale = await adminProj.rebuildAdminFinanceProjectionForProperty(
        db,
        hotelAlpha,
      );
      expect(rebuiltStale?.coverageComplete).toBe(false);
      expect(rebuiltStale?.readyForPaymentPaise).toBe(0);
      expect(rebuiltStale?.rawReadyForPaymentPaise).toBeGreaterThan(0);

      await db
        .collection("hotelOwnerFinanceBookingsV1")
        .doc(`${hotelAlpha}-bk-init`)
        .set({ dirty: true, isStaleOrInvalid: false }, { merge: true });
      const overview = await adminSvc.readAdminHotelOverview(adminUid, hotelAlpha);
      expect(overview.freshness.coverageComplete).toBe(true);
      expect(overview.summary.readyForPaymentPaise).toBeGreaterThan(0);

      const journalAfter = await db
        .collection(journalCollection)
        .where("propertyId", "==", hotelAlpha)
        .get();
      expect(journalAfter.size).toBe(journalBefore.size);
    });

    it("supports full owner report -> admin receipt verification & bookings/activity pagination", async () => {
      const q = await adminSvc.listAdminFinanceQueue(adminUid, {
        propertyId: hotelGamma,
        category: "payment_report",
      });
      const reportTask = q.items[0];
      expect(reportTask).toBeTruthy();

      const preview = await dues.duesCommand(adminUid, hotelGamma, {
        action: "preview_report_payment",
        reportId: reportTask.recordId,
        bookingIds: [`${hotelGamma}-bk-dues`],
        requestId: crypto.randomUUID(),
      });
      if (!("confirmation" in preview)) {
        throw new Error("Expected confirmation object");
      }

      await dues.duesCommand(adminUid, hotelGamma, {
        action: "record_report_payment",
        confirmationId: preview.confirmation.id,
        requestId: crypto.randomUUID(),
      });

      const gammaOverview = await adminSvc.readAdminHotelOverview(
        adminUid,
        hotelGamma,
      );
      expect(gammaOverview.summary.duesPaise).toBe(0);
      expect(gammaOverview.summary.pendingReportsCount).toBe(0);

      const bookingsPage = await adminSvc.listAdminHotelBookings(
        adminUid,
        hotelGamma,
        { bookingId: `${hotelGamma}-bk-dues` },
      );
      expect(bookingsPage.directBooking?.stage).toBe("dues_cleared");

      const activityPage = await adminSvc.listAdminHotelActivity(
        adminUid,
        hotelGamma,
        { typeGroup: "dues_receipts" },
      );
      expect(activityPage.items.length).toBeGreaterThanOrEqual(1);
    });
    it("preserves numeric ordering across directory and queue continuation cursors", async () => {
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (let i = 0; i < 4; i++) {
        const page = await adminSvc.readAdminFinancesHome(adminUid, { q: prefix, sort: "highest_payable", limit: 1, cursor });
        for (const row of page.directory.items) { expect(seen.has(row.propertyId)).toBe(false); seen.add(row.propertyId); }
        cursor = page.directory.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toEqual(new Set([hotelAlpha, hotelBeta, hotelGamma]));
      const queueIds = new Set<string>();
      cursor = null;
      for (let i = 0; i < 15; i++) {
        const page = await adminSvc.listAdminFinanceQueue(adminUid, { propertyId: hotelAlpha, limit: 1, cursor });
        for (const row of page.items) { expect(queueIds.has(row.id)).toBe(false); queueIds.add(row.id); }
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      const expected = await db.collection(adminProj.adminFinanceCollections.queue).where("propertyId", "==", hotelAlpha).get();
      expect(queueIds.size).toBe(expected.size);
    });

    it("does not publish a stale snapshot over a concurrent invalidation", async () => {
      const ref = db.collection(adminProj.adminFinanceCollections.hotels).doc(hotelAlpha);
      const before = await ref.get();
      await db.runTransaction(async (tx) => { adminProj.markAdminFinanceDirty(db, tx, hotelAlpha); });
      expect(await adminProj.publishAdminFinanceProjection(db, [before], [(tx) => { tx.set(ref, before.data()!); }])).toBe(false);
      expect((await ref.get()).get("dirty")).toBe(true);
      await adminProj.rebuildAdminFinanceProjectionForProperty(db, hotelAlpha);
    });

    it("serializes concurrent refreshes instead of failing the operator", async () => {
      await db.runTransaction(async (tx) => {
        adminProj.markAdminFinanceDirty(db, tx, hotelAlpha);
      });
      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          adminProj.ensureFreshAdminProjections(db, hotelAlpha),
        ),
      );
      expect(results.every((row) => row && row.dirty === false)).toBe(true);
      const summary = await db
        .collection(adminProj.adminFinanceCollections.hotels)
        .doc(hotelAlpha)
        .get();
      expect(summary.get("dirty")).toBe(false);
    });

    it("saves a no-show decision once and refreshes concurrent finance reads", async () => {
      const bookingId = `${hotelGamma}-no-show`;
      await seedBooking({ propertyId: hotelGamma, bookingId, online: 210000,
        hotelCash: 0, checkoutAt: "2026-11-24T10:00:00Z", delayDays: 0 });
      await db.collection("bookings").doc(bookingId).update({
        bookingStatus: "no_show", actualCheckOutAt: null,
      });
      await db.collection("bookingFinanceAgreementsV1").doc(bookingId)
        .collection("proofs").doc("checkout").delete();
      await processAccounting(db, bookingId);
      const { accountingCommand } = await import("@/lib/accounting/service");
      const command = { action: "resolve_exception", bookingId,
        decision: "release_to_hotel", note: "Non-refundable sample no-show",
        requestId: crypto.randomUUID() };
      const result = await accountingCommand(adminUid, hotelGamma, command);
      const stateRef = db.collection("hotelAccountingStateV1").doc(bookingId);
      const saved = await stateRef.get();
      expect(saved.get("settlementResolution.decision")).toBe("release_to_hotel");
      expect(await accountingCommand(adminUid, hotelGamma, command)).toEqual(result);
      expect((await stateRef.get()).get("settlementResolution.resolvedAt").isEqual(
        saved.get("settlementResolution.resolvedAt"),
      )).toBe(true);
      await processAccounting(db, bookingId);
      const rows = await Promise.all(Array.from({ length: 5 }, () =>
        adminProj.ensureFreshAdminProjections(db, hotelGamma)));
      expect(rows.every((row) => row && !row.dirty)).toBe(true);
    });

    it("invalidates verified summaries atomically when authoritative booking data changes", async () => {
      await adminProj.rebuildAdminFinanceProjectionForProperty(db, hotelAlpha);
      await db.runTransaction(async (tx) => {
        const ref = db.collection("bookings").doc(`${hotelAlpha}-bk-init`);
        await tx.get(ref);
        tx.update(ref, { internalNote: "Source changed before accounting worker" });
      });
      const summary = await db.collection(adminProj.adminFinanceCollections.hotels).doc(hotelAlpha).get();
      expect(summary.get("dirty")).toBe(true);
      expect(summary.get("coverageComplete")).toBe(false);
    });

    it("rejects malformed limits and reversed date ranges", async () => {
      await expect(adminSvc.listAdminFinanceQueue(adminUid, { limit: NaN })).rejects.toBeTruthy();
      await expect(adminSvc.listAdminHotelBookings(adminUid, hotelGamma, { from: "2026-11-30", to: "2026-11-01" })).rejects.toMatchObject({status: 422});
    });

    it("continues initializing hotels beyond the first directory bootstrap page", async () => {
      const ids = Array.from({length: 18}, (_, i) => `${prefix}-new-${String(i).padStart(2, "0")}`);
      const batch = db.batch();
      for (const id of ids) batch.set(db.collection("properties").doc(id), {name: `New hotel ${id}`, timezone: "Asia/Kolkata"});
      await batch.commit();
      await db.collection("backfillCheckpoints").doc("admin_finance_sweep").set({lastId: `${prefix}-new-`});
      for (let i = 0; i < 9; i++) await adminProj.refreshBoundedStaleAdminSummaries(db, new Date(), 4);
      const docs = await db.getAll(...ids.map((id) => db.collection(adminProj.adminFinanceCollections.hotels).doc(id)));
      expect(docs.every((d) => d.get("hotelName")?.startsWith("New hotel"))).toBe(true);
    });

    it("opens payment reports beyond the first 100 and rejects cross-hotel IDs", async () => {
      const sample = (await db.collection("hotelDuesReportsV1").where("propertyId", "==", hotelGamma).limit(1).get()).docs[0].data();
      const batch = db.batch();
      for (let i = 0; i < 105; i++) {
        const id = `${prefix}-page-report-${i}`;
        batch.set(db.collection("hotelDuesReportsV1").doc(id), {...sample, id, submittedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()});
      }
      await batch.commit();
      const first = await dues.readDues(adminUid, hotelGamma);
      expect(first.nextReportsCursor).toBeTruthy();
      const second = await dues.readDues(adminUid, hotelGamma, false, null, first.nextReportsCursor);
      expect(second.reports.length).toBeGreaterThan(0);
      const oldestId = `${prefix}-page-report-0`;
      expect(first.reports.some((r) => r.id === oldestId)).toBe(false);
      const direct = await dues.readDues(adminUid, hotelGamma, false, null, null, oldestId);
      expect(direct.reports.some((r) => r.id === oldestId)).toBe(true);
      await expect(dues.readDues(adminUid, hotelAlpha, false, null, null, oldestId)).rejects.toMatchObject({status: 404});
    });

    it("excludes expired ready snapshots even beyond the bounded refresh budget", async () => {
      const sample = (await db.collection(adminProj.adminFinanceCollections.hotels).doc(hotelBeta).get()).data()!;
      const ids = Array.from({length: 25}, (_, i) => `zzzz-${prefix}-expired-${String(i).padStart(2, "0")}`);
      const batch = db.batch();
      for (const id of ids) {
        batch.set(db.collection("properties").doc(id), {name: id});
        batch.set(db.collection(adminProj.adminFinanceCollections.hotels).doc(id), {...sample,
          propertyId: id, hotelName: id, normalizedHotelName: id, searchTokens: ["zzzz", id],
          dirty: false, coverageComplete: true, freshness: "fresh", rawReadyForPaymentPaise: 1_000_000_000,
          readyForPaymentPaise: 1_000_000_000, nextWaitingExpiryAt: "2020-01-01T00:00:00Z", nextRefreshAt: "2020-01-01T00:00:00Z"});
      }
      await batch.commit();
      const result = await adminSvc.readAdminFinancesHome(adminUid, {q: ids.at(-1)});
      expect(result.totals.readyForPaymentPaise).toBeLessThan(1_000_000_000);
      expect(result.directory.items[0]?.readyForPaymentPaise).toBe(0);
      expect(result.directory.items[0]?.coverageComplete).toBe(false);
      const cleanup = db.batch();
      for (const id of ids) { cleanup.delete(db.collection("properties").doc(id)); cleanup.delete(db.collection(adminProj.adminFinanceCollections.hotels).doc(id)); }
      await cleanup.commit();
    });

    it("deletes more than one batch of queue items for a removed hotel", async () => {
      const id = `${prefix}-removed`;
      for (let offset = 0; offset < 501; offset += 400) {
        const batch = db.batch();
        for (let i = offset; i < Math.min(offset + 400, 501); i++) batch.set(db.collection(adminProj.adminFinanceCollections.queue).doc(`${id}-${i}`), {propertyId: id});
        await batch.commit();
      }
      expect(await adminProj.rebuildAdminFinanceProjectionForProperty(db, id)).toBeNull();
      expect((await db.collection(adminProj.adminFinanceCollections.queue).where("propertyId", "==", id).get()).empty).toBe(true);
    });
  },
);
