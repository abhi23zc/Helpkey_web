"use client";

import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { ArrowRight, FilterX, Loader2, Search } from "lucide-react";
import { useFinanceFilter, useFinanceSearch } from "./use-finance-filter";
import { HotelSelector } from "./hotel-selector";
import { apiFetch } from "@/lib/api/client";
import type {
  AdminGlobalFinancesDto,
} from "@/lib/admin-finances/service";
import type { AdminFinanceQueueDoc } from "@/lib/admin-finances/projections";
import { FinanceWorkspace } from "@/components/finance-settings/workspace";
import {
  formatInr,
  freshnessPresentation,
  queueCategoryPresentation,
  readinessBadgeTone,
} from "./format";
import {
  BTN_BASE,
  BTN_PRIMARY,
  EmptyNotice,
  ErrorNotice,
  INPUT_CLS,
  MetricCard,
  OverviewSkeleton,
  StatusBadge,
} from "./ui";

export type AllView = "overview" | "queue" | "settings";

export function AllHotelsView({
  view,
  onSetDirty,
  queueCategoryFilter,
  queueHotelFilter,
  onChangeView,
  onChangeQueueFilters,
  onOpenHotel,
}: {
  view: AllView;
  onSetDirty: (dirty: boolean) => void;
  queueCategoryFilter: string;
  queueHotelFilter: string;
  onChangeView: (view: AllView) => void;
  onChangeQueueFilters: (next: { category?: string; hotelId?: string }) => void;
  onOpenHotel: (
    propertyId: string,
    tab?: "overview" | "bookings" | "payouts" | "dues" | "activity" | "settings",
    recordId?: string | null,
    category?: string,
  ) => void;
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div role="tablist" aria-label="All hotels finance views" className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "queue", label: "Work queue" },
              { id: "settings", label: "Settings" },
            ] as const
          ).map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeView(item.id)}
                className={`inline-flex min-h-10 items-center rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-navy-900 text-white shadow-sm"
                    : "text-muted hover:bg-white hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs text-muted">
          Payables and hotel dues are tracked separately
        </span>
      </div>

      {view === "overview" && (
        <GlobalOverview
          onOpenQueue={() => onChangeView("queue")}
          onOpenHotel={onOpenHotel}
        />
      )}

      {view === "queue" && (
        <GlobalWorkQueue
          category={queueCategoryFilter}
          hotelId={queueHotelFilter}
          onChangeFilters={onChangeQueueFilters}
          onOpenHotel={onOpenHotel}
        />
      )}

      {view === "settings" && <FinanceWorkspace propertyId={null} onDirtyChange={onSetDirty} />}
    </div>
  );
}

function GlobalOverview({
  onOpenQueue,
  onOpenHotel,
}: {
  onOpenQueue: () => void;
  onOpenHotel: (
    propertyId: string,
    tab?: "overview" | "bookings" | "payouts" | "dues" | "activity" | "settings",
    recordId?: string | null,
    category?: string,
  ) => void;
}) {
  const [search, setSearch, resetFilters, querySearch] = useFinanceSearch("hotelQ");
  const [filter, setFilter] = useFinanceFilter("hotelFilter", "all");
  const [sort, setSort] = useFinanceFilter("hotelSort", "name");

  const homeQuery = useInfiniteQuery({
    queryKey: ["admin-finances", "home", { search: querySearch, filter, sort }],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const sp = new URLSearchParams({
        sort,
        filter,
        limit: "20",
        ...(querySearch ? { q: querySearch } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      return apiFetch<AdminGlobalFinancesDto>(`/api/admin/finances?${sp}`, {
        cache: "no-store",
        signal,
      });
    },
    getNextPageParam: (last) => last.directory.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  if (homeQuery.isLoading) return <OverviewSkeleton />;
  if (homeQuery.isError) {
    return (
      <ErrorNotice
        message={homeQuery.error.message}
        onRetry={() => void homeQuery.refetch()}
      />
    );
  }

  const first = homeQuery.data?.pages[0];
  if (!first) return null;

  const { totals, coverage, queuePreview } = first;
  const hotels = (homeQuery.data?.pages ?? []).flatMap((p) => p.directory.items);

  return (
    <div className="space-y-6">
      {!coverage.coverageComplete && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <strong>Partial or updating coverage:</strong>{" "}
          {coverage.staleOrIncompleteHotelsCount === 1
            ? "1 hotel is"
            : `${coverage.staleOrIncompleteHotelsCount} hotels are`}{" "}
          syncing or not yet summarized.{" "}
          {totals.excludedStaleReadyPaise > 0
            ? `${formatInr(totals.excludedStaleReadyPaise)} in unverified ready balances is excluded until sync completes.`
            : "Only fresh, verified balances appear in Ready for payout."}
        </div>
      )}

      {/* 5 Clean Global Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          emphasis="navy"
          title="Ready for payout"
          value={formatInr(totals.readyForPaymentPaise)}
          subtext="Verified balances eligible for new batches."
        />
        <MetricCard
          emphasis="gold"
          title="Prepared payouts"
          value={formatInr(totals.preparedPayoutsPaise)}
          subtext={
            totals.preparedPayoutsCount === 0
              ? "No pending batches"
              : totals.preparedPayoutsCount === 1
                ? "1 reserved batch, payment unrecorded"
                : `${totals.preparedPayoutsCount} reserved batches, payment unrecorded`
          }
        />
        <MetricCard
          title="Dues owed by hotels"
          value={formatInr(totals.duesOwedPaise)}
          subtext={
            totals.collectibleDuesBookingsCount === 0
              ? "No collectible dues"
              : totals.collectibleDuesBookingsCount === 1
                ? "1 collectible booking"
                : `${totals.collectibleDuesBookingsCount} collectible bookings`
          }
        />
        <MetricCard
          title="Owner-reported payments"
          value={formatInr(totals.pendingReportsPaise)}
          badge={
            totals.pendingReportsCount > 0 ? (
              <StatusBadge tone="gold" icon={false}>
                {totals.pendingReportsCount} pending
              </StatusBadge>
            ) : undefined
          }
          subtext={
            totals.pendingReportsCount > 0
              ? "Unverified reports; never reduces dues."
              : "No pending reports"
          }
        />
        <MetricCard
          title="Review & updating"
          value={
            totals.updatingCount + totals.staleCount > 0
              ? `${totals.reviewItemsCount} review · ${totals.updatingCount + totals.staleCount} syncing`
              : `${totals.reviewItemsCount} review`
          }
          subtext="Accounting, reports, deductions & readiness."
        />
      </div>

      {/* Priority Work Queue Preview */}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
          <div>
            <h2 className="text-base font-bold text-ink">Needs attention next</h2>
            <p className="text-xs text-muted">
              Ordered by priority: accounting issues, reported payments, deductions, prepared payouts, readiness.
            </p>
          </div>
          <button type="button" onClick={onOpenQueue} className={BTN_BASE}>
            Full work queue
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {queuePreview.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            No pending review tasks across hotels.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {queuePreview.map((item) => {
              const cat = queueCategoryPresentation(item.category);
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={cat.tone}>{cat.label}</StatusBadge>
                      <span className="text-xs font-semibold text-navy-900">
                        {item.hotelName}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-ink">{item.title}</p>
                    <p className="text-xs text-muted truncate">{item.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                    {item.amountPaise !== null && (
                      <span className="text-sm font-bold tabular-nums text-ink">
                        {formatInr(item.amountPaise)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onOpenHotel(item.propertyId, item.targetTab, item.recordId, item.category)
                      }
                      className={BTN_PRIMARY}
                    >
                      Open
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Hotel Directory */}
      <section aria-label="Hotel directory" aria-busy={homeQuery.isFetching} className="rounded-2xl border border-line bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="space-y-3 border-b border-line p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">
                Hotels ({coverage.summarizedHotelsCount})
              </h2>
              <p className="text-xs text-muted">
                Totals above reflect every hotel regardless of filters or loaded pages.
              </p>
            </div>
            <div className="flex items-center gap-3">
            {homeQuery.isFetching && <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted"><Loader2 aria-hidden="true" className="size-3.5 animate-spin" />Updating hotels…</span>}
            {(search || filter !== "all" || sort !== "name") && (
              <button
                type="button"
                onClick={() => {
                  resetFilters(["hotelQ", "hotelFilter", "hotelSort"]);
                }}
                className={BTN_BASE}
              >
                <FilterX className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 [&>*]:min-w-0">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search hotel name, city, or ID…"
                aria-label="Search hotel directory"
                className={`${INPUT_CLS} pl-9`}
                autoComplete="off"
              />
            </div>
            <div className="md:col-span-4">
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                aria-label="Filter hotels"
                className={INPUT_CLS}
              >
                <option value="all">All hotels</option>
                <option value="needs_review">Needs review</option>
                <option value="stale_updating">Sync pending / incomplete</option>
                <option value="has_ready">Has ready payout</option>
                <option value="has_dues">Has dues owed</option>
                <option value="readiness_issue">Readiness action needed</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort hotels"
                className={INPUT_CLS}
              >
                <option value="name">Sort: Hotel name</option>
                <option value="highest_payable">Sort: Highest ready</option>
                <option value="highest_dues">Sort: Highest dues</option>
                <option value="most_review">Sort: Most review items</option>
              </select>
            </div>
          </div>
        </div>

        {hotels.length === 0 ? (
          <div className="p-6">
            <EmptyNotice
              title="No matching hotels"
              description="Clear search or filter criteria to see all properties."
            />
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-[#fbfaf7] text-xs font-semibold uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3">Hotel</th>
                    <th className="px-4 py-3 text-right">Ready</th>
                    <th className="px-4 py-3 text-right">Prepared</th>
                    <th className="px-4 py-3 text-right">Dues</th>
                    <th className="px-4 py-3">Review</th>
                    <th className="px-4 py-3">Readiness</th>
                    <th className="px-4 py-3">Freshness</th>
                    <th className="px-5 py-3 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {hotels.map((h) => {
                    const fresh = freshnessPresentation(h.freshness);
                    return (
                      <tr key={h.propertyId} className="hover:bg-[#faf8f3]">
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => onOpenHotel(h.propertyId, "overview")}
                            className="text-left hover:underline"
                          >
                            <p className="font-bold text-navy-900">{h.hotelName}</p>
                            <p className="text-xs text-muted">
                              {[h.city, h.state].filter(Boolean).join(", ") || h.propertyId}
                            </p>
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          <span className="font-bold text-ink">
                            {h.coverageComplete ? formatInr(h.readyForPaymentPaise) : "Excluded"}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[#755a1a]">
                          {formatInr(h.preparedPayoutsPaise)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold tabular-nums text-ink">
                          {formatInr(h.duesPaise)}
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold tabular-nums text-ink">
                          {h.reviewItemsCount}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge tone={readinessBadgeTone(h.readinessStatus)} icon={false}>
                            {h.readinessStatus}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge tone={fresh.tone} icon={false}>
                            {fresh.label}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenHotel(h.propertyId, "overview")}
                            className={BTN_BASE}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-line lg:hidden">
              {hotels.map((h) => (
                <div key={h.propertyId} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-navy-900">{h.hotelName}</h3>
                      <p className="text-xs text-muted">
                        {[h.city, h.state].filter(Boolean).join(", ") || h.propertyId}
                      </p>
                    </div>
                    <StatusBadge tone={readinessBadgeTone(h.readinessStatus)} icon={false}>
                      {h.readinessStatus}
                    </StatusBadge>
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-[#fbfaf7] p-2.5 text-xs">
                    <div>
                      <span className="text-muted">Ready</span>
                      <p className="font-bold tabular-nums text-ink">
                        {h.coverageComplete ? formatInr(h.readyForPaymentPaise) : "Excluded"}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted">Prepared</span>
                      <p className="font-bold tabular-nums text-[#755a1a]">
                        {formatInr(h.preparedPayoutsPaise)}
                      </p>
                    </div>
                    <div>
                      <span className="text-muted">Dues</span>
                      <p className="font-bold tabular-nums text-ink">
                        {formatInr(h.duesPaise)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenHotel(h.propertyId, "overview")}
                    className={`${BTN_PRIMARY} w-full`}
                  >
                    Open hotel finances
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {!homeQuery.isPlaceholderData && homeQuery.hasNextPage && (
          <div className="border-t border-line p-4 text-center">
            <button
              type="button"
              disabled={homeQuery.isFetchingNextPage}
              onClick={() => void homeQuery.fetchNextPage()}
              className={BTN_BASE}
            >
              {homeQuery.isFetchingNextPage && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              Load more hotels
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function GlobalWorkQueue({
  category,
  hotelId,
  onChangeFilters,
  onOpenHotel,
}: {
  category: string;
  hotelId: string;
  onChangeFilters: (next: { category?: string; hotelId?: string }) => void;
  onOpenHotel: (
    propertyId: string,
    tab?: "overview" | "bookings" | "payouts" | "dues" | "activity" | "settings",
    recordId?: string | null,
    category?: string,
  ) => void;
}) {
  const queueQuery = useInfiniteQuery({
    queryKey: ["admin-finances", "queue", { category, hotelId }],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const sp = new URLSearchParams({
        category: category || "all",
        ...(hotelId ? { propertyId: hotelId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      return apiFetch<{
        items: AdminFinanceQueueDoc[];
        nextCursor: string | null;
      }>(`/api/admin/finances/queue?${sp}`, { cache: "no-store", signal });
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const items = queueQuery.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">
              Hotel
            </label>
            <HotelSelector value={hotelId} label="Filter queue hotel" allowAll onChange={(hotelId) => onChangeFilters({category, hotelId})} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">
              Task type
            </label>
            <select
              value={category}
              onChange={(e) =>
                onChangeFilters({ category: e.target.value, hotelId })
              }
              className={INPUT_CLS}
            >
              <option value="all">All task types (priority order)</option>
              <option value="accounting_evidence">1. Accounting & evidence issues</option>
              <option value="payment_report">2. Owner payment reports</option>
              <option value="deduction_assessment">3. Deduction assessments</option>
              <option value="prepared_payout">4. Prepared payouts unpaid</option>
              <option value="readiness">5. Bank & business readiness</option>
            </select>
          </div>
        </div>
      </div>

      {queueQuery.isLoading ? (
        <OverviewSkeleton />
      ) : queueQuery.isError ? (
        <ErrorNotice
          message={queueQuery.error.message}
          onRetry={() => void queueQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyNotice
          title="Work queue clear"
          description="No pending items match the current hotel and category filters."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="divide-y divide-line">
            {items.map((item) => {
              const cat = queueCategoryPresentation(item.category);
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={cat.tone}>{cat.label}</StatusBadge>
                      <span className="text-xs font-bold text-navy-900">
                        {item.hotelName}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-ink">{item.title}</p>
                    <p className="text-xs text-muted">{item.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                    {item.amountPaise !== null && (
                      <span className="text-sm font-bold tabular-nums text-ink">
                        {formatInr(item.amountPaise)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onOpenHotel(item.propertyId, item.targetTab, item.recordId, item.category)
                      }
                      className={BTN_PRIMARY}
                    >
                      Review in hotel
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {queueQuery.hasNextPage && (
            <div className="border-t border-line p-4 text-center">
              <button
                type="button"
                disabled={queueQuery.isFetchingNextPage}
                onClick={() => void queueQuery.fetchNextPage()}
                className={BTN_BASE}
              >
                Load more tasks
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
