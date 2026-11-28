/** Live UI harness exercising production AdminShell + AdminFinancesWorkspace. */
import { build, type Plugin } from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const nextShimPlugin: Plugin = {
  name: "next-browser-shims",
  setup(b) {
    b.onResolve({ filter: /^@\/components\/auth\/auth-provider$/ }, () => ({
      path: "auth-provider",
      namespace: "auth-shim",
    }));
    b.onLoad({ filter: /.*/, namespace: "auth-shim" }, () => ({
      contents: `
        export function useAuth() {
          return {
            appUser: { uid: "admin-1", fullName: "Finance Ops", roles: ["admin"] },
            loading: false,
          };
        }
      `,
      loader: "jsx",
      resolveDir: process.cwd(),
    }));
    b.onResolve({ filter: /^next\/(navigation|link)$/ }, (args) => ({
      path: args.path,
      namespace: "next-shim",
    }));
    b.onLoad({ filter: /.*/, namespace: "next-shim" }, (args) => {
      if (args.path === "next/link") {
        return {
          contents: `
            import React from "react";
            export default function Link({ href, children, onClick, ...rest }) {
              return React.createElement("a", {
                href: typeof href === "string" ? href : String(href),
                onClick: (e) => {
                  onClick?.(e);
                  if (!e.defaultPrevented && typeof href === "string" && href.startsWith("/")) {
                    e.preventDefault();
                    window.history.pushState({}, "", href);
                    window.dispatchEvent(new Event("popstate"));
                  }
                },
                ...rest,
              }, children);
            }
          `,
          loader: "jsx",
          resolveDir: process.cwd(),
        };
      }
      return {
        contents: `
          import { useSyncExternalStore } from "react";
          // Mirror Next's native-history integration for this isolated UI fixture.
          for (const method of ["pushState", "replaceState"]) {
            const original = window.history[method].bind(window.history);
            window.history[method] = (...args) => {
              original(...args);
              window.dispatchEvent(new Event("finance-history-change"));
            };
          }
          function subscribe(cb) {
            window.addEventListener("popstate", cb);
            window.addEventListener("finance-history-change", cb);
            return () => {
              window.removeEventListener("popstate", cb);
              window.removeEventListener("finance-history-change", cb);
            };
          }
          export function usePathname() {
            return useSyncExternalStore(subscribe, () => window.location.pathname, () => "/admin/finances");
          }
          export function useSearchParams() {
            const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
            return new URLSearchParams(search);
          }
          export function useRouter() {
            return {
              push(url) { window.history.pushState({}, "", url); window.dispatchEvent(new Event("popstate")); },
              replace(url) { window.history.replaceState({}, "", url); window.dispatchEvent(new Event("popstate")); },
              back() { window.history.back(); },
            };
          }
        `,
        loader: "jsx",
        resolveDir: process.cwd(),
      };
    });
  },
};

async function main() {
  const bundle = await build({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
        import { AdminShell } from "@/components/admin/dashboard/admin-shell";
        import { AdminFinancesWorkspace } from "@/components/admin-finances/admin-finances-workspace";

        const client = new QueryClient({
          defaultOptions: { queries: { retry: false } },
        });
        createRoot(document.getElementById("root")).render(
          <QueryClientProvider client={client}>
            <AdminShell adminName="Finance Ops" unifiedFinances>
              <AdminFinancesWorkspace />
            </AdminShell>
          </QueryClientProvider>
        );
      `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    plugins: [nextShimPlugin],
    define: { "process.env.NODE_ENV": '"test"' },
  });

  const css = await postcss([tailwind()]).process(
    await readFile("app/globals.css", "utf8"),
    { from: path.resolve("app/globals.css") },
  );

  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin Finances Live UI</title><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>';

  // Stateful mock backend matching exact API contracts
  let failHomeOnce = false;
  let royalDuesPaise = 45000;
  let royalPreparedPaise = 90000;
  let royalReadyPaise = 140000;
  let reportStatus: "awaiting_verification" | "recorded" | "rejected" =
    "awaiting_verification";
  let receiptStatus: "Received" | "Corrected" = "Received";
  let payoutStatus: "Prepared" | "Paid" = "Prepared";
  let bookingDedAssessed = false;
  let delayHotel1Ms = 0;

  const summaries = () => [
    {
      propertyId: "prop-royal",
      hotelName: "Royal Courtyard",
      normalizedHotelName: "royal courtyard",
      city: "Jaipur",
      state: "Rajasthan",
      timezone: "Asia/Kolkata",
      ownerId: "owner-1",
      readyForPaymentPaise: royalReadyPaise,
      rawReadyForPaymentPaise: royalReadyPaise,
      readyBookingsCount: bookingDedAssessed ? 2 : 1,
      preparedPayoutsPaise: royalPreparedPaise,
      preparedPayoutsCount: payoutStatus === "Prepared" ? 1 : 0,
      awaitingClearance: {
        checkoutPaise: 0,
        waitingPeriodPaise: 50000,
        deductionReviewPaise: bookingDedAssessed ? 0 : 85000,
        deductionReviewBeforeAssessment: !bookingDedAssessed,
        evidenceReviewPaise: 0,
        evidenceReviewUnknownCount: 0,
        totalKnownPaise: bookingDedAssessed ? 50000 : 135000,
      },
      awaitingTotalKnownPaise: bookingDedAssessed ? 50000 : 135000,
      duesPaise: royalDuesPaise,
      collectibleDuesBookingsCount: royalDuesPaise > 0 ? 1 : 0,
      pendingReportsCount: reportStatus === "awaiting_verification" ? 1 : 0,
      pendingReportsPaise: reportStatus === "awaiting_verification" ? 45000 : 0,
      accountingIssueCount: 0,
      deductionReviewCount: bookingDedAssessed ? 0 : 1,
      readinessStatus: "Ready for payouts",
      readinessNext: null,
      readinessActionRequired: false,
      bankVerified: true,
      businessVerified: true,
      maskedAccount: "•••• 4821",
      bankVersion: "v3",
      minimumPayoutPaise: 50000,
      belowMinimumPayout: false,
      reviewItemsCount:
        (reportStatus === "awaiting_verification" ? 1 : 0) +
        (bookingDedAssessed ? 0 : 1),
      processingCount: 0,
      staleCount: 0,
      coverageComplete: true,
      freshness: "fresh",
      nextWaitingExpiryAt: null,
      globalPolicyRevision: 1,
      hotelPolicyRevision: 1,
      searchTokens: ["royal", "courtyard", "jaipur"],
      dirty: false,
      projectedAt: "2026-11-27T15:00:00Z",
      projectionVersion: 1,
    },
    {
      propertyId: "prop-azure",
      hotelName: "Azure Marina Suites",
      normalizedHotelName: "azure marina suites",
      city: "Kochi",
      state: "Kerala",
      timezone: "Asia/Kolkata",
      ownerId: "owner-2",
      readyForPaymentPaise: 0,
      rawReadyForPaymentPaise: 32000,
      readyBookingsCount: 0,
      preparedPayoutsPaise: 0,
      preparedPayoutsCount: 0,
      awaitingClearance: {
        checkoutPaise: 0,
        waitingPeriodPaise: 0,
        deductionReviewPaise: 0,
        deductionReviewBeforeAssessment: false,
        evidenceReviewPaise: 0,
        evidenceReviewUnknownCount: 0,
        totalKnownPaise: 0,
      },
      awaitingTotalKnownPaise: 0,
      duesPaise: 0,
      collectibleDuesBookingsCount: 0,
      pendingReportsCount: 0,
      pendingReportsPaise: 0,
      accountingIssueCount: 0,
      deductionReviewCount: 0,
      readinessStatus: "Needs admin review",
      readinessNext: "bank",
      readinessActionRequired: true,
      bankVerified: false,
      businessVerified: true,
      maskedAccount: "•••• 9104",
      bankVersion: "v1",
      minimumPayoutPaise: 50000,
      belowMinimumPayout: false,
      reviewItemsCount: 1,
      processingCount: 1,
      staleCount: 1,
      coverageComplete: false,
      freshness: "stale",
      nextWaitingExpiryAt: null,
      globalPolicyRevision: 1,
      hotelPolicyRevision: 1,
      searchTokens: ["azure", "marina", "kochi"],
      dirty: false,
      projectedAt: "2026-11-27T14:55:00Z",
      projectionVersion: 1,
    },
  ];

  const queueItems = () =>
    [
      ...(reportStatus === "awaiting_verification"
        ? [
            {
              id: "q-rep-1",
              propertyId: "prop-royal",
              hotelName: "Royal Courtyard",
              city: "Jaipur",
              category: "payment_report",
              categoryPriority: 2,
              recordId: "rep-1",
              reference: "HKD-REP-01",
              targetTab: "dues",
              title: "Owner payment report awaiting verification · HKD-REP-01",
              detail: "UPI (UTR-4500) · Submitted 2026-11-26",
              amountPaise: 45000,
              createdAt: "2026-11-26T10:00:00Z",
              projectedAt: "2026-11-27T15:00:00Z",
              projectionVersion: 1,
            },
          ]
        : []),
      ...(!bookingDedAssessed
        ? [
            {
              id: "q-ded-1",
              propertyId: "prop-royal",
              hotelName: "Royal Courtyard",
              city: "Jaipur",
              category: "deduction_assessment",
              categoryPriority: 3,
              recordId: "bk-ded-1",
              reference: "HK-DED-1",
              targetTab: "payouts",
              title: "Assess deductions · HK-DED-1",
              detail: "Amount before unassessed deductions.",
              amountPaise: 85000,
              createdAt: "2026-11-26T12:00:00Z",
              projectedAt: "2026-11-27T15:00:00Z",
              projectionVersion: 1,
            },
          ]
        : []),
      ...(payoutStatus === "Prepared"
        ? [
            {
              id: "q-pay-1",
              propertyId: "prop-royal",
              hotelName: "Royal Courtyard",
              city: "Jaipur",
              category: "prepared_payout",
              categoryPriority: 4,
              recordId: "pay-1",
              reference: "HKP-PREP-01",
              targetTab: "payouts",
              title: "Record prepared payout · HKP-PREP-01",
              detail: "1 booking reserved · payment not yet recorded.",
              amountPaise: 90000,
              createdAt: "2026-11-26T14:00:00Z",
              projectedAt: "2026-11-27T15:00:00Z",
              projectionVersion: 1,
            },
          ]
        : []),
    ];

  const port = Number(process.env.PORT || 3018);
  createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    const p = reqUrl.pathname;
    if (p === "/app.js") {
      res.setHeader("Content-Type", "text/javascript");
      res.end(bundle.outputFiles[0].contents);
      return;
    }
    if (p === "/app.css") {
      res.setHeader("Content-Type", "text/css");
      res.end(css.css);
      return;
    }
    if (p === "/api/test/fail-once") {
      failHomeOnce = true;
      res.end("ok");
      return;
    }
    if (p === "/api/test/delay-royal") {
      delayHotel1Ms = Number(reqUrl.searchParams.get("ms") || "0");
      res.end("ok");
      return;
    }
    if (p === "/api/notifications") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ items: [], unreadCount: 0 }));
      return;
    }

    const sendJson = (obj: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(obj));
    };

    if (p === "/api/admin/finances/hotels") return sendJson({items: summaries().map((h) => ({propertyId: h.propertyId, hotelName: h.hotelName})), nextCursor: null});

    if (p === "/api/admin/finances") {
      if (failHomeOnce && reqUrl.searchParams.has("sort")) {
        failHomeOnce = false;
        return sendJson({ error: { message: "Temporary projection read error" } }, 503);
      }
      const q = (reqUrl.searchParams.get("q") || "").toLowerCase();
      const list = summaries().filter(h => `${h.hotelName} ${h.city} ${h.propertyId}`.toLowerCase().includes(q));
      const cursor = reqUrl.searchParams.get("cursor");
      const limit = Number(reqUrl.searchParams.get("limit") || "20");
      const pageItems =
        limit === 1 ? list.slice(cursor ? 1 : 0, cursor ? 2 : 1) : list;
      return sendJson({
        totals: {
          readyForPaymentPaise: royalReadyPaise,
          excludedStaleReadyPaise: 32000,
          preparedPayoutsPaise: royalPreparedPaise,
          preparedPayoutsCount: payoutStatus === "Prepared" ? 1 : 0,
          duesOwedPaise: royalDuesPaise,
          collectibleDuesBookingsCount: royalDuesPaise > 0 ? 1 : 0,
          pendingReportsPaise: reportStatus === "awaiting_verification" ? 45000 : 0,
          pendingReportsCount: reportStatus === "awaiting_verification" ? 1 : 0,
          reviewItemsCount: 2,
          updatingCount: 1,
          staleCount: 1,
        },
        coverage: {
          totalPropertiesCount: 2,
          summarizedHotelsCount: 2,
          freshHotelsCount: 1,
          staleOrIncompleteHotelsCount: 1,
          coverageComplete: false,
          computedAt: "2026-11-27T15:00:00Z",
        },
        queuePreview: queueItems().slice(0, 5),
        directory: {
          items: pageItems,
          nextCursor: limit === 1 && !cursor ? "page2" : null,
        },
      });
    }

    if (p === "/api/admin/finances/queue") {
      const cat = reqUrl.searchParams.get("category") || "all";
      const pid = reqUrl.searchParams.get("propertyId");
      const items = queueItems().filter(
        (i) => (cat === "all" || i.category === cat) && (!pid || i.propertyId === pid),
      );
      return sendJson({ items, nextCursor: null, directMatch: null });
    }

    if (p.startsWith("/api/admin/finances/properties/prop-royal")) {
      if (delayHotel1Ms > 0) {
        await new Promise((r) => setTimeout(r, delayHotel1Ms));
      }
      if (p.endsWith("/bookings")) {
        return sendJson({
          timezone: "Asia/Kolkata",
          items: [
            {
              bookingId: "bk-ded-1",
              propertyId: "prop-royal",
              reference: "HK-DED-1",
              bookingStatus: "checked_out",
              relevantDate: "2026-11-24",
              sortAt: "2026-11-24T12:00:00Z",
              checkoutAt: "2026-11-24T10:00:00Z",
              eligibleAt: "2026-11-25T10:00:00Z",
              waitingPeriodPending: false,
              firstDuesRecordedAt: null,
              stage: bookingDedAssessed ? "ready_for_payment" : "awaiting_deduction_review",
              filterGroup: bookingDedAssessed ? "ready" : "awaiting",
              direction: "payable",
              awaitingClearanceCategory: bookingDedAssessed ? null : "deduction_review",
              awaitingClearanceAmountPaise: bookingDedAssessed ? null : 85000,
              beforeUnassessedDeductions: !bookingDedAssessed,
              readyForPaymentPaise: bookingDedAssessed ? 85000 : 0,
              reservedPaise: 0,
              duesPaise: 0,
              payoutId: null,
              payoutReference: null,
              includedInAccounting: true,
              isProcessing: false,
              isStaleOrInvalid: false,
              amounts: {
                onlineCollectedPaise: 100000,
                hotelCollectedPaise: 0,
                commissionPaise: 15000,
                grossPayablePaise: 85000,
                deductionsPaise: bookingDedAssessed ? 0 : null,
                finalPayablePaise: bookingDedAssessed ? 85000 : null,
                duesPaise: 0,
                guestOutstandingPaise: 0,
                pendingOnlinePaise: 0,
                pendingHotelPaise: 0,
                reviewOnlinePaise: 0,
                reviewHotelPaise: 0,
              },
              ownerSummary: bookingDedAssessed
                ? "Deductions reviewed and ready for payout."
                : "Pending deduction review before final payable calculation.",
              pendingReasons: bookingDedAssessed
                ? []
                : ["Helpkey is reviewing final settlement deductions."],
              searchTokens: ["hk-ded-1"],
              dirty: false,
              projectedAt: "2026-11-27T15:00:00Z",
              projectionVersion: 1,
              assessmentComplete: bookingDedAssessed,
              assessmentUpdatedAt: null,
              accountingLastError: null,
              accountingReasons: [],
              hasMissingServiceTerms: false,
              reservationPayoutId: null,
              reservationStatus: null,
            },
          ],
          nextCursor: null,
          directBooking: null,
        });
      }
      if (p.endsWith("/activity")) {
        return sendJson({
          timezone: "Asia/Kolkata",
          items: [
            {
              docId: "act-1",
              id: "act-1",
              propertyId: "prop-royal",
              type: "payout",
              typeGroup: "payouts",
              title: "Hotel payout recorded",
              purpose: "Settled batch",
              amountPaise: 120000,
              occurredAt: "2026-11-20T12:00:00Z",
              localDate: "2026-11-20",
              sortAt: "2026-11-20T12:00:00Z",
              direction: "out",
              status: "Paid",
              bookingId: "bk-old",
              bookingIds: ["bk-old"],
              bookingReferences: [{ bookingId: "bk-old", reference: "HK-OLD-1" }],
              payoutId: "pay-old",
              payoutReference: "HKP-OLD-1",
              statementAvailable: true,
              receiptId: null,
              receiptReference: null,
              paymentMethod: "bank_transfer",
              transactionReference: "UTR-OLD-1",
              correctionReason: null,
              replacesReceiptId: null,
              replacedByReceiptId: null,
              searchTokens: ["hkp-old-1"],
              projectedAt: "2026-11-27T15:00:00Z",
              projectionVersion: 1,
              statementUrl: "/api/admin/payouts/pay-old/statement?propertyId=prop-royal",
            },
          ],
          nextCursor: null,
          directActivity: null,
        });
      }
      const s = summaries()[0];
      return sendJson({
        summary: s,
        hotel: {
          id: "prop-royal",
          name: "Royal Courtyard",
          city: "Jaipur",
          state: "Rajasthan",
          timezone: "Asia/Kolkata",
        },
        readiness: {
          status: "Ready for payouts",
          next: null,
          version: "v-1",
          bankVersion: "b-3",
          complete: { business: true, bank: true, commercial: true },
          reviewed: { business: true, bank: true, commercial: true },
          maskedBank: {
            holderName: "Royal Courtyard Pvt Ltd",
            maskedAccount: "•••• 4821",
            ifsc: "HDFC0000514",
            bankName: "HDFC Bank",
            version: "b-3",
          },
        },
        policySummary: {
          minimumPayoutPaise: 50000,
          payoutDelayDays: 2,
          payoutCycle: "weekly",
          payoutWeekday: "friday",
          duesWarningPaise: 1500000,
          duesLimitPaise: 2500000,
        },
        preparedPayouts:
          payoutStatus === "Prepared"
            ? [
                {
                  id: "pay-1",
                  reference: "HKP-PREP-01",
                  finalPaise: 90000,
                  bookingsCount: 1,
                  createdAt: "2026-11-26T14:00:00Z",
                },
              ]
            : [],
        pendingReportsSummary: {
          count: reportStatus === "awaiting_verification" ? 1 : 0,
          amountPaise: reportStatus === "awaiting_verification" ? 45000 : 0,
          topReportIds: ["rep-1"],
        },
        recommendedActions: queueItems().map((q) => ({
          id: q.id,
          priority: q.categoryPriority,
          title: q.title,
          detail: q.detail,
          tab: q.targetTab,
          recordId: q.recordId,
          tone: "gold",
        })),
        freshness: {
          status: "fresh",
          coverageComplete: true,
          lastUpdatedAt: "2026-11-27T15:00:00Z",
          processingCount: 0,
          staleCount: 0,
          excludedStaleReadyPaise: 0,
          message: null,
        },
      });
    }

    if (p.startsWith("/api/admin/finances/properties/prop-azure")) {
      if (p.endsWith("/bookings") || p.endsWith("/activity")) {
        return sendJson({
          timezone: "Asia/Kolkata",
          items: [],
          nextCursor: null,
          directBooking: null,
          directActivity: null,
        });
      }
      const s = summaries()[1];
      return sendJson({
        summary: s,
        hotel: {
          id: "prop-azure",
          name: "Azure Marina Suites",
          city: "Kochi",
          state: "Kerala",
          timezone: "Asia/Kolkata",
        },
        readiness: {
          status: "Needs admin review",
          next: "bank",
          version: "v-az-1",
          bankVersion: "b-az-1",
          complete: { business: true, bank: true, commercial: true },
          reviewed: { business: true, bank: false, commercial: true },
          maskedBank: {
            holderName: "Azure Coastal Stays LLP",
            maskedAccount: "•••• 9104",
            ifsc: "FDRL0001024",
            bankName: "Federal Bank",
            version: "b-az-1",
          },
        },
        policySummary: {
          minimumPayoutPaise: 50000,
          payoutDelayDays: 2,
          payoutCycle: "daily",
          payoutWeekday: null,
          duesWarningPaise: 1500000,
          duesLimitPaise: 2500000,
        },
        preparedPayouts: [],
        pendingReportsSummary: { count: 0, amountPaise: 0, topReportIds: [] },
        recommendedActions: [],
        freshness: {
          status: "stale",
          coverageComplete: false,
          lastUpdatedAt: "2026-11-27T14:55:00Z",
          processingCount: 1,
          staleCount: 1,
          excludedStaleReadyPaise: 32000,
          message: "Some booking projections are stale.",
        },
      });
    }

    if (p === "/api/admin/payouts") {
      return sendJson({
        hotel: { id: "prop-royal", name: "Royal Courtyard" },
        readiness: { status: "Ready for payouts", next: null, href: "/admin/finances?propertyId=prop-royal&tab=settings" },
        policy: { minimumPayoutPaise: 50000 },
        due: { date: "2026-11-27" },
        positions: [
          {
            bookingId: "bk-ded-1",
            reference: "HK-DED-1",
            fingerprint: bookingDedAssessed ? "fp-ded-done" : "fp-ded-1",
            eligible: bookingDedAssessed,
            baseReasons: [],
            grossPaise: 85000,
            deductionsPaise: bookingDedAssessed ? 0 : null,
            finalPaise: bookingDedAssessed ? 85000 : null,
            checkoutAt: "2026-11-24T10:00:00Z",
            assessment: null,
            reservation: null,
          },
        ],
        payouts: [
          {
            id: "pay-1",
            reference: "HKP-PREP-01",
            propertyId: "prop-royal",
            hotelName: "Royal Courtyard",
            status: payoutStatus,
            bookings: [{ bookingId: "bk-prep-1", reference: "HK-PREP-1" }],
            grossPaise: 90000,
            deductionsPaise: 0,
            finalPaise: 90000,
            createdAt: "2026-11-26T14:00:00Z",
            bankAcknowledgementRequired: payoutStatus === "Prepared",
            currentBankVersion: "b".repeat(64),
            currentBank: {
              holderName: "Royal Courtyard Pvt Ltd",
              maskedAccount: "•••• 4821",
              ifsc: "HDFC0000514",
              bankName: "HDFC Bank",
              version: "b".repeat(64),
            },
            reviewWarnings: [],
            payment:
              payoutStatus === "Paid"
                ? {
                    paymentDate: "2026-11-27",
                    method: "bank_transfer",
                    reference: "UTR-PAY-1",
                    notes: "",
                  }
                : undefined,
            history: [],
          },
        ],
        totals: {},
      });
    }

    if (p === "/api/admin/payouts/commands" && req.method === "POST") {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (body.action === "assess") {
          bookingDedAssessed = true;
          royalReadyPaise += 85000;
        }
        if (body.action === "pay") {
          payoutStatus = "Paid";
          royalPreparedPaise = 0;
        }
        sendJson({ ok: true });
      });
      return;
    }

    if (p === "/api/admin/dues") {
      return sendJson({
        hotel: { id: "prop-royal", name: "Royal Courtyard", timezone: "Asia/Kolkata" },
        totals: {
          outstandingPaise: royalDuesPaise,
          paymentsReceivedPaise: reportStatus === "recorded" ? 45000 : 0,
          bookingsNeedingAttention: 0,
          pendingReportsCount: reportStatus === "awaiting_verification" ? 1 : 0,
        },
        outstanding:
          royalDuesPaise > 0
            ? [
                {
                  bookingId: "bk-dues-1",
                  reference: "HK-DUES-1",
                  duesPaise: royalDuesPaise,
                  firstRecordedAt: "2026-11-22T10:00:00Z",
                  collectible: true,
                  reasons: [],
                },
              ]
            : [],
        attention: [],
        payments:
          reportStatus === "recorded"
            ? [
                {
                  id: "rec-1",
                  reference: "HKD-REC-01",
                  amountPaise: 45000,
                  paymentDate: "2026-11-26",
                  method: "upi",
                  transactionReference: "UTR-4500",
                  status: receiptStatus,
                  allocations: [{ bookingId: "bk-dues-1", reference: "HK-DUES-1", amountPaise: 45000 }],
                  correction: receiptStatus === "Corrected" ? { reason: "Wrong date" } : null,
                },
              ]
            : [],
        reports: [
          {
            id: "rep-1",
            reference: "HKD-REP-01",
            propertyId: "prop-royal",
            hotelName: "Royal Courtyard",
            ownerId: "owner-1",
            amountPaise: 45000,
            paymentDate: "2026-11-26",
            method: "upi",
            transactionReference: "UTR-4500",
            normalizedReference: "UTR4500",
            notes: "Settling commission",
            attachment: {
              objectKey: "proof/rep-1.jpg",
              fileName: "upi-proof.jpg",
              mimeType: "image/jpeg",
              sizeBytes: 12000,
              checksum: "a".repeat(64),
              uploadedAt: "2026-11-26T10:00:00Z",
            },
            status: reportStatus,
            requestId: "req-1",
            submittedAt: "2026-11-26T10:00:00Z",
            updatedAt: "2026-11-26T10:00:00Z",
            withdrawnAt: null,
            withdrawnBy: null,
            reviewedAt: null,
            reviewedBy: null,
            rejectionReason: null,
            unrecordableReason: null,
            linkedReceiptId: reportStatus === "recorded" ? "rec-1" : null,
            linkedReceiptReference: reportStatus === "recorded" ? "HKD-REC-01" : null,
            linkedMode: reportStatus === "recorded" ? "created" : null,
            searchTokens: [],
            linkedReceipt:
              reportStatus === "recorded"
                ? {
                    id: "rec-1",
                    reference: "HKD-REC-01",
                    amountPaise: 45000,
                    paymentDate: "2026-11-26",
                    recordedAt: "2026-11-27T10:00:00Z",
                    status: receiptStatus,
                    correction: receiptStatus === "Corrected" ? { reason: "Wrong date" } : null,
                    replacedBy: null,
                    replacement: null,
                  }
                : null,
            matchingReceipts: [],
          },
        ],
        nextReportsCursor: null,
        pendingReportsCount: reportStatus === "awaiting_verification" ? 1 : 0,
        policy: { duesLimit: null, duesWarningPaise: 1500000, duesGraceDays: 7 },
        warnings: [],
      });
    }

    if (p === "/api/admin/dues/reports/rep-1/attachment") {
      return sendJson({
        url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='40'><rect width='120' height='40' fill='%230a1f3c'/><text x='10' y='25' fill='white' font-size='12'>PROOF</text></svg>",
      });
    }

    if (p === "/api/admin/dues/commands" && req.method === "POST") {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (body.action === "preview_report_payment") {
          return sendJson({
            confirmation: {
              id: "conf-rep-1",
              propertyId: "prop-royal",
              actorId: "admin-1",
              hotelName: "Royal Courtyard",
              createdAt: "2026-11-27T10:00:00Z",
              expiresAt: "2099-01-01T00:00:00Z",
              snapshots: [],
              allocations: [
                {
                  bookingId: "bk-dues-1",
                  reference: "HK-DUES-1",
                  amountPaise: 45000,
                  beforePaise: 45000,
                  afterPaise: 0,
                  firstRecordedAt: "2026-11-22T10:00:00Z",
                  evidenceFingerprint: "fp-1",
                },
              ],
              kind: "report_payment",
              reportId: "rep-1",
              reportReference: "HKD-REP-01",
              reportFingerprint: "rfp",
              payment: {
                bookingIds: ["bk-dues-1"],
                amountPaise: 45000,
                paymentDate: "2026-11-26",
                method: "upi",
                transactionReference: "UTR-4500",
                notes: "",
              },
              maximumPaise: 45000,
            },
          });
        }
        if (body.action === "record_report_payment") {
          reportStatus = "recorded";
          royalDuesPaise = 0;
          return sendJson({ reportId: "rep-1", paymentId: "rec-1", status: "Recorded" });
        }
        if (body.action === "preview_correction") {
          return sendJson({
            confirmation: {
              id: "conf-cor-1",
              propertyId: "prop-royal",
              actorId: "admin-1",
              hotelName: "Royal Courtyard",
              createdAt: "2026-11-27T10:00:00Z",
              expiresAt: "2099-01-01T00:00:00Z",
              snapshots: [],
              allocations: [
                {
                  bookingId: "bk-dues-1",
                  reference: "HK-DUES-1",
                  amountPaise: 45000,
                  beforePaise: 0,
                  afterPaise: 45000,
                  firstRecordedAt: "2026-11-22T10:00:00Z",
                  evidenceFingerprint: "fp-1",
                },
              ],
              kind: "correction",
              paymentId: "rec-1",
              reason: body.reason,
              receiptFingerprint: "rcfp",
              amountPaise: 45000,
            },
          });
        }
        if (body.action === "correct_payment") {
          receiptStatus = "Corrected";
          royalDuesPaise = 45000;
          return sendJson({ paymentId: "rec-1", status: "Corrected" });
        }
        return sendJson({ error: "UNKNOWN_ACTION" }, 400);
      });
      return;
    }

    if (p.includes("/finance-settings") || p.includes("/payout-readiness")) {
      return sendJson({
        effective: { commissionBasisPoints: 1200, payoutDelayDays: 2, minimumPayoutPaise: 50000 },
        provenance: {},
        stored: {},
        global: { commissionBasisPoints: 1200, payoutDelayDays: 2, minimumPayoutPaise: 50000 },
        revision: 1,
        globalRevision: 1,
        events: [],
        propertyId: "prop-royal",
        hotelName: "Royal Courtyard",
        status: "Ready for payouts",
        next: null,
        version: "v-1",
        bankVersion: "b-3",
        complete: { business: true, bank: true, commercial: true },
        reviewed: { business: true, bank: true, commercial: true },
        maskedBank: {
          holderName: "Royal Courtyard Pvt Ltd",
          maskedAccount: "•••• 4821",
          ifsc: "HDFC0000514",
          bankName: "HDFC Bank",
          version: "b-3",
        },
        commercial: { values: {}, complete: true },
        business: null,
        history: {},
      });
    }

    res.setHeader("Content-Type", "text/html");
    res.end(html);
  }).listen(port, "127.0.0.1", () => {
    console.log(`Admin Finances Live UI Harness at http://127.0.0.1:${port}/admin/finances`);
  });
}

void main();
