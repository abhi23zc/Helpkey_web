"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, WalletCards } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import type {
  AdminHotelOverviewDto,
} from "@/lib/admin-finances/service";
import {
  formatDateTime,
  formatInr,
  freshnessPresentation,
  readinessBadgeTone,
} from "./format";
import {
  BTN_BASE,
  FinanceNavigationContext,
  ErrorNotice,
  MetricCard,
  OverviewSkeleton,
  StatusBadge,
  UnsavedChangesDialog,
} from "./ui";
import { HotelSelector } from "./hotel-selector";
import { AllHotelsView, type AllView } from "./all-hotels";
import {
  HotelActivityTab,
  HotelBookingsTab,
  HotelOverviewTab,
  type HotelSubTab,
} from "./hotel-bookings-activity";
import {
  HotelDuesTab,
  HotelPayoutsTab,
  HotelSettingsTab,
} from "./hotel-payouts-dues";

const HOTEL_TABS: { id: HotelSubTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "bookings", label: "Bookings" },
  { id: "payouts", label: "Payouts" },
  { id: "dues", label: "Dues" },
  { id: "activity", label: "Activity" },
  { id: "settings", label: "Settings" },
];

export function AdminFinancesWorkspace() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const client = useQueryClient();

  const propertyId = searchParams.get("propertyId")?.trim() || "";
  const viewParam = searchParams.get("view");
  const allView: AllView =
    viewParam === "queue" || viewParam === "settings" ? viewParam : "overview";
  const tabParam = searchParams.get("tab");
  const hotelTab: HotelSubTab =
    tabParam === "bookings" ||
    tabParam === "payouts" ||
    tabParam === "dues" ||
    tabParam === "activity" ||
    tabParam === "settings"
      ? tabParam
      : "overview";

  const bookingId = searchParams.get("bookingId");
  const payoutId = searchParams.get("payoutId");
  const reportId = searchParams.get("reportId");
  const paymentId = searchParams.get("paymentId");
  const activityId = searchParams.get("activityId");
  const queueCategory = searchParams.get("category") ?? "all";
  const queueHotelId = searchParams.get("queueHotelId") ?? "";

  const [dirty, setDirty] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const pendingNav = useRef<(() => void) | null>(null);

  const navigateParams = useCallback(
    (entries: Record<string, string | null | undefined>, replace = false) => {
      const sp = new URLSearchParams(searchParams.toString());
      for (const key of ["propertyId", "tab", "view", "bookingId", "payoutId", "reportId", "paymentId", "activityId", "category", "queueHotelId"]) sp.delete(key);
      for (const [k, v] of Object.entries(entries)) {
        if (v) sp.set(k, v);
      }
      const qs = sp.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      if (replace) router.replace(target);
      else router.push(target);
    },
    [pathname, router, searchParams],
  );

  const guarded = useCallback(
    (fn: () => void) => {
      if (dirty) {
        pendingNav.current = fn;
        setConfirmOpen(true);
        return;
      }
      fn();
    },
    [dirty],
  );

  const hotelOverviewQuery = useQuery({
    queryKey: ["admin-finances", "hotel-overview", propertyId],
    enabled: Boolean(propertyId),
    queryFn: ({ signal }) =>
      apiFetch<AdminHotelOverviewDto>(
        `/api/admin/finances/properties/${encodeURIComponent(propertyId)}`,
        { cache: "no-store", signal },
      ),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const overview = hotelOverviewQuery.data;

  function openHotel(
    pid: string,
    tab: HotelSubTab = "overview",
    recordId?: string | null,
    category?: string,
  ) {
    guarded(() => {
      const recordParams: Record<string, string | null | undefined> = {
        propertyId: pid,
        tab,
      };
      if (recordId) {
        if (tab === "bookings") recordParams.bookingId = recordId;
        else if (tab === "payouts") {
          if (category === "deduction_assessment") recordParams.bookingId = recordId;
          else recordParams.payoutId = recordId;
        }
        else if (tab === "dues") recordParams.reportId = recordId;
        else if (tab === "activity") recordParams.activityId = recordId;
      }
      navigateParams(recordParams);
    });
  }

  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const currentUrl = window.location.href;
    const currentState = window.history.state;
    const back = (event: PopStateEvent) => {
      if (!event.isTrusted) return;
      if (window.confirm("Discard unsaved finance edits and leave this view?")) {
        setDirty(false);
        return;
      }
      event.stopImmediatePropagation();
      window.history.pushState(currentState, "", currentUrl);
    };
    window.addEventListener("beforeunload", unload);
    window.addEventListener("popstate", back, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("popstate", back, true);
    };
  }, [dirty, pathname, searchParams]);

  return (
    <FinanceNavigationContext.Provider value={guarded}>
    <div className="min-w-0 space-y-6 pb-10 [overflow-wrap:anywhere]"
      onChangeCapture={(e) => { if ((e.target as HTMLElement).closest('[role="dialog"]')) setDirty(true); }}
      onClickCapture={(e) => {
        const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
        if (!dirty || !link || link.target === "_blank" || link.download || e.metaKey || e.ctrlKey) return;
        if (link.origin !== window.location.origin) return;
        e.preventDefault(); e.stopPropagation(); guarded(() => router.push(link.href));
      }}>

      {!propertyId && (
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 max-w-full">
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-[28px] [overflow-wrap:anywhere]">
              <WalletCards className="h-6 w-6 shrink-0 text-gold-600" />
              <span>Finances</span>
            </h1>
            <p className="mt-1 text-xs text-muted">
              Payouts, dues, review tasks, and global defaults
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              void client.invalidateQueries({ queryKey: ["admin-finances"] })
            }
            className={BTN_BASE}
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </header>
      )}

      {!propertyId ? (
        <AllHotelsView
          view={allView}
          onSetDirty={setDirty}
          queueCategoryFilter={queueCategory}
          queueHotelFilter={queueHotelId}
          onChangeView={(nextView) =>
            guarded(() => navigateParams({ view: nextView }))
          }
          onChangeQueueFilters={(next) =>
            navigateParams(
              {
                view: "queue",
                category: next.category !== "all" ? next.category : undefined,
                queueHotelId: next.hotelId || undefined,
              },
              true,
            )
          }
          onOpenHotel={(pid, tab, recId, category) => openHotel(pid, tab, recId, category)}
        />
      ) : hotelOverviewQuery.isLoading ? (
        <OverviewSkeleton />
      ) : hotelOverviewQuery.isError && !overview ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => guarded(() => navigateParams({ view: "overview" }))}
            className={BTN_BASE}
          >
            <ArrowLeft className="h-4 w-4" />
            All hotels
          </button>
          <ErrorNotice
            message={hotelOverviewQuery.error.message}
            onRetry={() => void hotelOverviewQuery.refetch()}
          />
        </div>
      ) : overview ? (
        <div key={propertyId} className="space-y-6">
          {/* Unified Single-Hotel Header */}
          <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    guarded(() => navigateParams({ view: "overview" }))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-navy-900 transition hover:bg-ivory-100"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  All hotels
                </button>
                <button
                  type="button"
                  onClick={() =>
                    guarded(() => navigateParams({ propertyId, tab: "settings" }))
                  }
                  title="Open readiness and hotel settings"
                  className="rounded-full transition hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-gold-500/40"
                >
                  <StatusBadge tone={readinessBadgeTone(overview.readiness.status)}>
                    {overview.readiness.status}
                  </StatusBadge>
                </button>
                <StatusBadge
                  tone={freshnessPresentation(overview.freshness.status).tone}
                >
                  {freshnessPresentation(overview.freshness.status).label}
                </StatusBadge>
              </div>
              <div className="min-w-0">
                <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-[28px] [overflow-wrap:anywhere]">
                  <WalletCards className="h-6 w-6 shrink-0 text-gold-600" />
                  <span>{overview.hotel.name}</span>
                </h1>
                <p className="mt-1 text-xs text-muted">
                  {[overview.hotel.city, overview.hotel.state].filter(Boolean).join(", ") ||
                    overview.hotel.id}{" "}
                  · Updated{" "}
                  {formatDateTime(overview.freshness.lastUpdatedAt, overview.hotel.timezone)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <HotelSelector
                value={propertyId}
                name={overview.hotel.name}
                label="Switch hotel"
                onChange={(nextId) =>
                  guarded(() => navigateParams({ propertyId: nextId, tab: hotelTab }))
                }
              />
              <button
                type="button"
                onClick={() =>
                  void client.invalidateQueries({ queryKey: ["admin-finances"] })
                }
                className={BTN_BASE}
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </button>
            </div>
          </header>

          {hotelOverviewQuery.isError && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <p>Totals could not be refreshed. Showing the last loaded amounts; refresh before preparing a payout.</p>
              <button type="button" className={BTN_BASE} onClick={() => void hotelOverviewQuery.refetch()}>
                Retry totals
              </button>
            </div>
          )}

          {overview.freshness.message && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              {overview.freshness.message}{" "}
              {overview.freshness.excludedStaleReadyPaise > 0 && (
                <strong>
                  Excluded unverified ready total:{" "}
                  {formatInr(overview.freshness.excludedStaleReadyPaise)}.
                </strong>
              )}
            </div>
          )}

          {/* Hotel 4-card Balance Summary Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 [&>*]:min-w-0">
            <MetricCard
              emphasis="navy"
              title="Ready for payout"
              value={
                overview.freshness.coverageComplete
                  ? formatInr(overview.summary.readyForPaymentPaise)
                  : "Excluded"
              }
              subtext={
                !overview.freshness.coverageComplete
                  ? "Sync pending — excluded from actionable payouts."
                  : overview.summary.belowMinimumPayout
                    ? `Below ${formatInr(overview.summary.minimumPayoutPaise)} minimum payout.`
                    : overview.summary.readyBookingsCount === 0
                      ? "No bookings ready"
                      : overview.summary.readyBookingsCount === 1
                        ? "1 booking ready"
                        : `${overview.summary.readyBookingsCount} bookings ready`
              }
            />
            <MetricCard
              emphasis="gold"
              title="Prepared · unpaid"
              value={formatInr(overview.summary.preparedPayoutsPaise)}
              subtext={
                overview.summary.preparedPayoutsCount === 0
                  ? "No pending batches"
                  : overview.summary.preparedPayoutsCount === 1
                    ? "1 batch awaiting payment"
                    : `${overview.summary.preparedPayoutsCount} batches awaiting payment`
              }
            />
            <MetricCard
              title="Awaiting clearance"
              value={formatInr(overview.summary.awaitingTotalKnownPaise)}
              badge={
                overview.summary.awaitingClearance.deductionReviewBeforeAssessment ? (
                  <StatusBadge tone="amber" icon={false}>
                    Before deductions
                  </StatusBadge>
                ) : undefined
              }
              subtext="Checkout, waiting period, deductions, or evidence checks."
            />
            <MetricCard
              title="Hotel owes Helpkey"
              value={formatInr(overview.summary.duesPaise)}
              badge={
                overview.pendingReportsSummary.count > 0 ? (
                  <StatusBadge tone="gold" icon={false}>
                    {overview.pendingReportsSummary.count} report pending
                  </StatusBadge>
                ) : undefined
              }
              subtext={
                overview.pendingReportsSummary.count > 0
                  ? `${formatInr(overview.pendingReportsSummary.amountPaise)} reported unverified.`
                  : overview.summary.collectibleDuesBookingsCount === 0
                    ? "No collectible dues"
                    : overview.summary.collectibleDuesBookingsCount === 1
                      ? "1 collectible booking"
                      : `${overview.summary.collectibleDuesBookingsCount} collectible bookings`
              }
            />
          </div>

          {/* Hotel Subtabs */}
          <div className="border-b border-line pb-2">
            <nav
              role="tablist"
              aria-label={`${overview.hotel.name} tabs`}
              className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
            >
              {HOTEL_TABS.map((t) => {
                const active = hotelTab === t.id;
                const badgeCount =
                  t.id === "dues"
                    ? overview.pendingReportsSummary.count
                    : t.id === "payouts"
                      ? overview.summary.preparedPayoutsCount +
                        overview.summary.deductionReviewCount
                      : t.id === "bookings"
                        ? overview.summary.accountingIssueCount
                        : 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() =>
                      guarded(() => navigateParams({ propertyId, tab: t.id }))
                    }
                    className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      active
                        ? "bg-navy-900 text-white shadow-sm"
                        : "text-muted hover:bg-white hover:text-ink"
                    }`}
                  >
                    <span>{t.label}</span>
                    {badgeCount > 0 && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                          active
                            ? "bg-gold-500 text-navy-950"
                            : "bg-gold-100 text-[#755a1a]"
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {hotelTab === "overview" && (
            <HotelOverviewTab
              overview={overview}
              onNavigateTab={(tab, recId, category) => openHotel(propertyId, tab, recId, category)}
            />
          )}

          {hotelTab === "bookings" && (
            <HotelBookingsTab
              key={propertyId}
              propertyId={propertyId}
              onSetDirty={setDirty}
              selectedBookingId={bookingId}
              onSelectBooking={(id) =>
                navigateParams({
                  propertyId,
                  tab: "bookings",
                  bookingId: id ?? undefined,
                })
              }
              onJumpToPayouts={() =>
                guarded(() => navigateParams({ propertyId, tab: "payouts" }))
              }
            />
          )}

          {hotelTab === "payouts" && (
            <HotelPayoutsTab
              propertyId={propertyId}
              selectedPayoutId={payoutId}
              selectedBookingId={bookingId}
              onSelectBooking={(id) => navigateParams({propertyId, tab: "payouts", bookingId: id})}
              onSelectPayout={(id) =>
                navigateParams({
                  propertyId,
                  tab: "payouts",
                  payoutId: id ?? undefined,
                })
              }
              onSetDirty={setDirty}
            />
          )}

          {hotelTab === "dues" && (
            <HotelDuesTab
              propertyId={propertyId}
              selectedReportId={reportId}
              selectedPaymentId={paymentId}
              onSelectReport={(id) =>
                navigateParams({
                  propertyId,
                  tab: "dues",
                  reportId: id ?? undefined,
                })
              }
              onSelectPayment={(id) =>
                navigateParams({
                  propertyId,
                  tab: "dues",
                  paymentId: id ?? undefined,
                })
              }
              onSetDirty={setDirty}
            />
          )}

          {hotelTab === "activity" && (
            <HotelActivityTab
              propertyId={propertyId}
              selectedActivityId={activityId}
              onSelectActivity={(id) =>
                navigateParams({
                  propertyId,
                  tab: "activity",
                  activityId: id ?? undefined,
                })
              }
            />
          )}

          {hotelTab === "settings" && (
            <HotelSettingsTab propertyId={propertyId} onSetDirty={setDirty} />
          )}
        </div>
      ) : null}

      <UnsavedChangesDialog
        open={confirmOpen}
        onStay={() => {
          pendingNav.current = null;
          setConfirmOpen(false);
        }}
        onDiscard={() => {
          setDirty(false);
          setConfirmOpen(false);
          const fn = pendingNav.current;
          pendingNav.current = null;
          fn?.();
        }}
      />
    </div>
    </FinanceNavigationContext.Provider>
  );
}
