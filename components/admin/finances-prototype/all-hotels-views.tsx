"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Building2,
  FilterX,
  History,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import type {
  AllHotelsView,
  FinancePolicyValues,
  HotelFinanceProfile,
  HotelTab,
  PolicyHistoryEvent,
  QueueCategory,
  QueueItem,
} from "./types";
import { computeHotelSummary } from "./fixtures";
import {
  formatAge,
  formatDateTime,
  formatInr,
  freshnessMeta,
  queueCategoryMeta,
  readinessMeta,
} from "./format";
import {
  BTN_BASE,
  BTN_PRIMARY,
  EmptyState,
  INPUT_CLS,
  MetricCard,
  StatusBadge,
  ToneIcon,
} from "./shared-ui";

type DirectorySort = "name" | "highest_payable" | "highest_dues" | "most_review";
type DirectoryFilter =
  | "all"
  | "needs_review"
  | "stale_updating"
  | "has_dues"
  | "has_ready"
  | "readiness_issue";

export function AllHotelsViews({
  activeView,
  onChangeView,
  hotels,
  queue,
  globalPolicy,
  globalHistory,
  onSaveGlobalPolicy,
  onOpenHotel,
  onSetSettingsDirty,
}: {
  activeView: AllHotelsView;
  onChangeView: (view: AllHotelsView) => void;
  hotels: HotelFinanceProfile[];
  queue: QueueItem[];
  globalPolicy: FinancePolicyValues;
  globalHistory: PolicyHistoryEvent[];
  onSaveGlobalPolicy: (next: FinancePolicyValues, reason: string) => void;
  onOpenHotel: (
    propertyId: string,
    tab?: HotelTab,
    recordId?: string | null,
  ) => void;
  onSetSettingsDirty: (dirty: boolean) => void;
}) {
  const globalTotals = useMemo(() => {
    let readyPaise = 0;
    let preparedPaise = 0;
    let duesPaise = 0;
    let pendingReportsPaise = 0;
    let pendingReportsCount = 0;
    let reviewCount = 0;
    let updatingCount = 0;
    let excludedStalePaise = 0;

    for (const h of hotels) {
      const s = computeHotelSummary(h);
      if (h.freshness === "fresh") {
        readyPaise += s.readyPaise;
      } else {
        excludedStalePaise += h.bookings
          .filter((b) => b.stage === "ready_for_payment")
          .reduce((sum, b) => sum + b.netAmountPaise, 0);
      }
      preparedPaise += s.preparedPaise;
      duesPaise += s.duesPaise;
      pendingReportsPaise += s.pendingReportsPaise;
      pendingReportsCount += s.pendingReportsCount;
      reviewCount += s.reviewCount;
      updatingCount += s.updatingCount;
    }
    return {
      readyPaise,
      preparedPaise,
      duesPaise,
      pendingReportsPaise,
      pendingReportsCount,
      reviewCount,
      updatingCount,
      excludedStalePaise,
    };
  }, [hotels]);

  return (
    <div className="space-y-6">
      {/* Sub-navigation across all hotels */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e2da] pb-3">
        <div role="tablist" aria-label="All-hotels workspace views" className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "overview", label: "Overview" },
              {
                id: "queue",
                label: `Work queue`,
                badge: queue.length,
              },
              { id: "settings", label: "Settings" },
            ] as const
          ).map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeView(item.id)}
                className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-[#0a1f3c] text-white shadow-sm"
                    : "border border-transparent text-[#5b6472] hover:border-[#e6e2da] hover:bg-white hover:text-[#111827]"
                }`}
              >
                <span>{item.label}</span>
                {"badge" in item && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                      active
                        ? "bg-[#d8b46a] text-[#06142b]"
                        : "bg-[#fbf3df] text-[#755a1a]"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-[#5b6472]">
          Balances below reflect complete coverage across{" "}
          <strong className="text-[#111827]">{hotels.length} hotels</strong> ·
          Never netted across payable and dues
        </p>
      </div>

      {activeView === "overview" && (
        <GlobalOverviewContent
          hotels={hotels}
          queue={queue}
          totals={globalTotals}
          onChangeView={onChangeView}
          onOpenHotel={onOpenHotel}
        />
      )}

      {activeView === "queue" && (
        <GlobalWorkQueueContent
          hotels={hotels}
          queue={queue}
          onOpenHotel={onOpenHotel}
        />
      )}

      {activeView === "settings" && (
        <GlobalSettingsContent
          policy={globalPolicy}
          history={globalHistory}
          onSave={onSaveGlobalPolicy}
          onSetDirty={onSetSettingsDirty}
        />
      )}
    </div>
  );
}

function GlobalOverviewContent({
  hotels,
  queue,
  totals,
  onChangeView,
  onOpenHotel,
}: {
  hotels: HotelFinanceProfile[];
  queue: QueueItem[];
  totals: {
    readyPaise: number;
    preparedPaise: number;
    duesPaise: number;
    pendingReportsPaise: number;
    pendingReportsCount: number;
    reviewCount: number;
    updatingCount: number;
    excludedStalePaise: number;
  };
  onChangeView: (view: AllHotelsView) => void;
  onOpenHotel: (
    propertyId: string,
    tab?: HotelTab,
    recordId?: string | null,
  ) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<DirectoryFilter>("all");
  const [sort, setSort] = useState<DirectorySort>("name");
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const enrichedHotels = useMemo(
    () =>
      hotels.map((hotel) => ({
        hotel,
        summary: computeHotelSummary(hotel),
      })),
    [hotels],
  );

  const filteredHotels = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedHotels
      .filter(({ hotel, summary }) => {
        if (q) {
          const hay =
            `${hotel.name} ${hotel.city} ${hotel.propertyId} ${hotel.ownerName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        switch (filter) {
          case "needs_review":
            return summary.reviewCount > 0;
          case "stale_updating":
            return hotel.freshness !== "fresh" || summary.updatingCount > 0;
          case "has_dues":
            return summary.duesPaise > 0;
          case "has_ready":
            return summary.readyPaise > 0;
          case "readiness_issue":
            return hotel.readiness.status !== "ready";
          default:
            return true;
        }
      })
      .sort((a, b) => {
        if (sort === "highest_payable") {
          return b.summary.readyPaise - a.summary.readyPaise || a.hotel.name.localeCompare(b.hotel.name);
        }
        if (sort === "highest_dues") {
          return b.summary.duesPaise - a.summary.duesPaise || a.hotel.name.localeCompare(b.hotel.name);
        }
        if (sort === "most_review") {
          return (
            b.summary.reviewCount +
            b.summary.updatingCount -
            (a.summary.reviewCount + a.summary.updatingCount) ||
            a.hotel.name.localeCompare(b.hotel.name)
          );
        }
        return a.hotel.name.localeCompare(b.hotel.name);
      });
  }, [enrichedHotels, search, filter, sort]);

  const totalPages = Math.max(1, Math.ceil(filteredHotels.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleHotels = filteredHotels.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  const previewQueue = queue.slice(0, 5);

  return (
    <div className="space-y-6">
      {/* 5 Separate Global Overview Cards */}
      <section aria-label="Global finance totals">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <MetricCard
            highlight="navy"
            title="Ready for payout"
            value={formatInr(totals.readyPaise)}
            subtext={
              totals.excludedStalePaise > 0
                ? `Verified balances available for new preparation. Excludes ${formatInr(totals.excludedStalePaise)} in stale records.`
                : "Verified balances eligible for new payout batches across fresh hotels."
            }
            onClick={() => setFilter("has_ready")}
            actionLabel="Filter ready hotels"
          />
          <MetricCard
            highlight="gold"
            title="Prepared payouts"
            value={formatInr(totals.preparedPaise)}
            subtext="Already reserved in batches; payment not yet recorded. Separate from ready amounts."
            onClick={() => onChangeView("queue")}
            actionLabel="View prepared tasks"
          />
          <MetricCard
            title="Dues owed by hotels"
            value={formatInr(totals.duesPaise)}
            subtext="Verified collectible commission dues. Unverified owner reports never reduce dues."
            onClick={() => setFilter("has_dues")}
            actionLabel="Filter hotels with dues"
          />
          <MetricCard
            title="Owner-reported payments"
            value={`${totals.pendingReportsCount} · ${formatInr(totals.pendingReportsPaise)}`}
            badge={<StatusBadge tone="gold">Unverified</StatusBadge>}
            subtext="Remittances reported by owners awaiting admin verification and booking allocation."
            onClick={() => onChangeView("queue")}
            actionLabel="Verify reports"
          />
          <MetricCard
            title="Review & updating"
            value={`${totals.reviewCount} review · ${totals.updatingCount} updating`}
            badge={
              totals.updatingCount > 0 ? (
                <StatusBadge tone="amber">Stale excluded</StatusBadge>
              ) : undefined
            }
            subtext="Accounting/evidence issues, deduction assessments, readiness checks, and lagging records."
            onClick={() => onChangeView("queue")}
            actionLabel="Open queue"
          />
        </div>
      </section>

      {/* Priority Work Queue Preview */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e2da] pb-3.5">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              Priority work queue preview
            </h2>
            <p className="text-xs text-[#5b6472]">
              Ordered by urgency: accounting/evidence issues → owner payment reports → deduction reviews → prepared payouts → readiness. Oldest first per category.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChangeView("queue")}
            className={BTN_BASE}
          >
            View all {queue.length} tasks
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-[#e6e2da]">
          {previewQueue.map((item) => {
            const cat = queueCategoryMeta(item.category);
            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={cat.tone} icon={<ToneIcon tone={cat.tone} />}>
                      {cat.shortLabel}
                    </StatusBadge>
                    <span className="text-xs font-semibold text-[#0a1f3c]">
                      {item.hotelName}
                    </span>
                    <span className="text-xs text-[#5b6472]">
                      · {formatAge(item.ageHours)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#111827]">
                    {item.title}
                  </p>
                  <p className="text-xs text-[#5b6472]">{item.detail}</p>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                  {item.amountPaise !== null && (
                    <span className="text-sm font-bold tabular-nums text-[#111827]">
                      {formatInr(item.amountPaise)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onOpenHotel(item.propertyId, item.targetTab, item.recordId)
                    }
                    className={BTN_PRIMARY}
                  >
                    Open in hotel
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Searchable Hotel Directory */}
      <section className="rounded-2xl border border-[#e6e2da] bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="space-y-3 border-b border-[#e6e2da] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#111827]">
                Hotel directory
              </h2>
              <p className="text-xs text-[#5b6472]">
                Global totals above always include all {hotels.length} properties, independent of filters or table page.
              </p>
            </div>
            {(search || filter !== "all" || sort !== "name") && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                  setSort("name");
                  setPage(1);
                }}
                className={BTN_BASE}
              >
                <FilterX className="h-3.5 w-3.5" />
                Reset filters
              </button>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search hotel name, city, owner, or property ID…"
                aria-label="Search hotel directory"
                className={`${INPUT_CLS} pl-9`}
              />
            </div>
            <div className="md:col-span-4">
              <select
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value as DirectoryFilter);
                  setPage(1);
                }}
                aria-label="Filter directory"
                className={INPUT_CLS}
              >
                <option value="all">All hotels ({hotels.length})</option>
                <option value="needs_review">Has review items</option>
                <option value="stale_updating">Stale / updating coverage</option>
                <option value="has_ready">Has ready payout</option>
                <option value="has_dues">Has outstanding dues</option>
                <option value="readiness_issue">Bank / business action needed</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as DirectorySort)}
                aria-label="Sort directory"
                className={INPUT_CLS}
              >
                <option value="name">Sort: Hotel name (A–Z)</option>
                <option value="highest_payable">Sort: Highest ready payable</option>
                <option value="highest_dues">Sort: Highest dues</option>
                <option value="most_review">Sort: Most review items</option>
              </select>
            </div>
          </div>
        </div>

        {visibleHotels.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching hotels"
              description="Try clearing your search term or status filter to see all hotels."
            />
          </div>
        ) : (
          <>
            {/* Desktop compact white table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#e6e2da] bg-[#fbfaf7] text-xs font-semibold uppercase tracking-wide text-[#5b6472]">
                  <tr>
                    <th className="px-5 py-3">Hotel</th>
                    <th className="px-4 py-3 text-right">Ready payout</th>
                    <th className="px-4 py-3 text-right">Prepared</th>
                    <th className="px-4 py-3 text-right">Hotel dues</th>
                    <th className="px-4 py-3">Reviews & updating</th>
                    <th className="px-4 py-3">Bank readiness</th>
                    <th className="px-4 py-3">Freshness</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6e2da]">
                  {visibleHotels.map(({ hotel, summary }) => {
                    const readyMeta = readinessMeta(hotel.readiness.status);
                    const fresh = freshnessMeta(hotel.freshness);
                    return (
                      <tr
                        key={hotel.propertyId}
                        className="transition hover:bg-[#faf8f3]"
                      >
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => onOpenHotel(hotel.propertyId, "overview")}
                            className="text-left group"
                          >
                            <p className="font-bold text-[#0a1f3c] group-hover:underline">
                              {hotel.name}
                            </p>
                            <p className="text-xs text-[#5b6472]">
                              {hotel.city}, {hotel.state} · {hotel.ownerName}
                            </p>
                          </button>
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          <span className="font-bold text-[#111827]">
                            {hotel.freshness === "fresh"
                              ? formatInr(summary.readyPaise)
                              : "Excluded"}
                          </span>
                          {summary.belowMinimumPayout && hotel.freshness === "fresh" && (
                            <p className="text-[11px] font-medium text-[#755a1a]">
                              Below {formatInr(summary.minimumPayoutPaise)} min
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums text-[#755a1a]">
                          {formatInr(summary.preparedPaise)}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums">
                          <span className="font-bold text-[#111827]">
                            {formatInr(summary.duesPaise)}
                          </span>
                          {summary.pendingReportsCount > 0 && (
                            <p className="text-[11px] font-medium text-[#755a1a]">
                              +{summary.pendingReportsCount} report pending
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <span className="font-semibold text-[#111827] tabular-nums">
                            {summary.reviewCount} review
                          </span>
                          {summary.updatingCount > 0 && (
                            <span className="ml-1.5 font-semibold text-amber-800">
                              · {summary.updatingCount} updating
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            tone={readyMeta.tone}
                            icon={<ToneIcon tone={readyMeta.tone} />}
                          >
                            {readyMeta.label}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            tone={fresh.tone}
                            icon={<ToneIcon tone={fresh.tone} />}
                          >
                            {fresh.label}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenHotel(hotel.propertyId, "overview")}
                            className={BTN_BASE}
                          >
                            Open
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet stacked cards */}
            <div className="divide-y divide-[#e6e2da] lg:hidden">
              {visibleHotels.map(({ hotel, summary }) => {
                const readyMeta = readinessMeta(hotel.readiness.status);
                const fresh = freshnessMeta(hotel.freshness);
                return (
                  <div key={hotel.propertyId} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-[#0a1f3c]">{hotel.name}</h3>
                        <p className="text-xs text-[#5b6472]">
                          {hotel.city}, {hotel.state} · {hotel.ownerName}
                        </p>
                      </div>
                      <StatusBadge tone={fresh.tone}>{fresh.label}</StatusBadge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-3 text-xs">
                      <div>
                        <span className="text-[#5b6472]">Ready payout</span>
                        <p className="font-bold text-[#111827] tabular-nums">
                          {hotel.freshness === "fresh"
                            ? formatInr(summary.readyPaise)
                            : "Excluded (stale)"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#5b6472]">Prepared unpaid</span>
                        <p className="font-bold text-[#755a1a] tabular-nums">
                          {formatInr(summary.preparedPaise)}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#5b6472]">Dues owed</span>
                        <p className="font-bold text-[#111827] tabular-nums">
                          {formatInr(summary.duesPaise)}
                        </p>
                      </div>
                      <div>
                        <span className="text-[#5b6472]">Review / updating</span>
                        <p className="font-semibold text-[#111827] tabular-nums">
                          {summary.reviewCount} / {summary.updatingCount}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusBadge tone={readyMeta.tone}>{readyMeta.label}</StatusBadge>
                      <button
                        type="button"
                        onClick={() => onOpenHotel(hotel.propertyId, "overview")}
                        className={BTN_PRIMARY}
                      >
                        Open hotel finances
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Directory Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6e2da] px-4 py-3 sm:px-5">
          <p className="text-xs text-[#5b6472]">
            Showing{" "}
            <strong className="text-[#111827]">
              {filteredHotels.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredHotels.length)}
            </strong>{" "}
            of <strong className="text-[#111827]">{filteredHotels.length}</strong>{" "}
            filtered hotels (Page {safePage} of {totalPages})
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={BTN_BASE}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className={BTN_BASE}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function GlobalWorkQueueContent({
  hotels,
  queue,
  onOpenHotel,
}: {
  hotels: HotelFinanceProfile[];
  queue: QueueItem[];
  onOpenHotel: (
    propertyId: string,
    tab?: HotelTab,
    recordId?: string | null,
  ) => void;
}) {
  const [hotelFilter, setHotelFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | QueueCategory>("all");

  const filtered = useMemo(
    () =>
      queue.filter((item) => {
        if (hotelFilter !== "all" && item.propertyId !== hotelFilter) return false;
        if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
        return true;
      }),
    [queue, hotelFilter, categoryFilter],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#e6e2da] bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <h2 className="text-base font-bold text-[#111827]">
              Cross-hotel work queue
            </h2>
            <p className="text-xs text-[#5b6472]">
              Opening any task sets that hotel’s context first before you inspect or act on its records.
            </p>
          </div>
          {(hotelFilter !== "all" || categoryFilter !== "all") && (
            <button
              type="button"
              onClick={() => {
                setHotelFilter("all");
                setCategoryFilter("all");
              }}
              className={BTN_BASE}
            >
              <FilterX className="h-3.5 w-3.5" />
              Clear filters
            </button>
          )}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5b6472]">
              Filter by hotel
            </label>
            <select
              value={hotelFilter}
              onChange={(e) => setHotelFilter(e.target.value)}
              className={INPUT_CLS}
            >
              <option value="all">All hotels</option>
              {hotels.map((h) => (
                <option key={h.propertyId} value={h.propertyId}>
                  {h.name} ({h.city})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#5b6472]">
              Filter by task type
            </label>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as "all" | QueueCategory)
              }
              className={INPUT_CLS}
            >
              <option value="all">All task types ({queue.length})</option>
              <option value="accounting_evidence">1. Accounting & evidence issues</option>
              <option value="payment_report">2. Owner payment reports</option>
              <option value="deduction_assessment">3. Deduction assessments</option>
              <option value="prepared_payout">4. Prepared payouts awaiting recording</option>
              <option value="readiness">5. Readiness issues</option>
            </select>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No pending queue items for this filter"
          description="All filtered categories are up to date."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e2da] bg-white shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
          <div className="divide-y divide-[#e6e2da]">
            {filtered.map((item) => {
              const cat = queueCategoryMeta(item.category);
              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={cat.tone} icon={<ToneIcon tone={cat.tone} />}>
                        #{cat.priority} · {cat.label}
                      </StatusBadge>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0a1f3c]">
                        <Building2 className="h-3.5 w-3.5 text-[#c6973e]" />
                        {item.hotelName} · {item.city}
                      </span>
                      <span className="text-xs text-[#5b6472]">
                        Age: {formatAge(item.ageHours)}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#111827]">{item.title}</p>
                    <p className="text-xs text-[#5b6472]">{item.detail}</p>
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                    <div className="text-right">
                      <p className="text-xs font-medium text-[#5b6472]">
                        Ref: {item.recordRef}
                      </p>
                      {item.amountPaise !== null && (
                        <p className="text-sm font-bold tabular-nums text-[#111827]">
                          {formatInr(item.amountPaise)}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenHotel(item.propertyId, item.targetTab, item.recordId)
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
        </div>
      )}
    </div>
  );
}

function GlobalSettingsContent({
  policy,
  history,
  onSave,
  onSetDirty,
}: {
  policy: FinancePolicyValues;
  history: PolicyHistoryEvent[];
  onSave: (next: FinancePolicyValues, reason: string) => void;
  onSetDirty: (dirty: boolean) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<FinancePolicyValues>(policy);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  function startEdit() {
    setDraft(policy);
    setReason("");
    setError("");
    setEditing(true);
    onSetDirty(true);
  }

  function cancelEdit() {
    setEditing(false);
    setError("");
    onSetDirty(false);
  }

  function submit() {
    if (reason.trim().length < 5) {
      setError("Provide a short audit reason (at least 5 characters) before saving global defaults.");
      return;
    }
    onSave(draft, reason.trim());
    setEditing(false);
    setError("");
    onSetDirty(false);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e6e2da] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#c6973e]" />
              <h2 className="text-base font-bold text-[#111827]">
                Global finance defaults
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#5b6472]">
              Inherited by every hotel unless a property override exists in that hotel’s Settings tab.
            </p>
          </div>
          {!editing ? (
            <button type="button" onClick={startEdit} className={BTN_PRIMARY}>
              Edit global defaults
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={cancelEdit} className={BTN_BASE}>
                Cancel
              </button>
              <button type="button" onClick={submit} className={BTN_PRIMARY}>
                Save global defaults
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          {/* Commission */}
          <div className="space-y-3 rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0a1f3c]">
              Commission rules
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[#5b6472]">
                Marketplace commission (%)
              </label>
              {editing ? (
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={100}
                  value={draft.commissionBasisPoints / 100}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      commissionBasisPoints: Math.round(Number(e.target.value || 0) * 100),
                    }))
                  }
                  className={`${INPUT_CLS} mt-1`}
                />
              ) : (
                <p className="mt-1 text-sm font-bold text-[#111827]">
                  {(policy.commissionBasisPoints / 100).toFixed(2)}%
                </p>
              )}
            </div>
            <div>
              <span className="block text-xs font-semibold text-[#5b6472]">
                Commission applies to
              </span>
              <p className="mt-1 text-sm font-medium text-[#111827]">
                {policy.commissionBasis === "rooms"
                  ? "Room charges only (pre-tax)"
                  : "Rooms & eligible extras (pre-tax)"}
              </p>
            </div>
            <div className="text-xs text-[#5b6472]">
              Marketplace: <strong className="text-[#111827]">{policy.marketplaceCommission ? "Applies" : "No"}</strong> · Direct:{" "}
              <strong className="text-[#111827]">{policy.directCommission ? "Applies" : "No"}</strong> · Walk-in:{" "}
              <strong className="text-[#111827]">{policy.walkInCommission ? "Applies" : "No"}</strong>
            </div>
          </div>

          {/* Payouts */}
          <div className="space-y-3 rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0a1f3c]">
              Payout eligibility & schedule
            </h3>
            <div>
              <label className="block text-xs font-semibold text-[#5b6472]">
                Waiting period after checkout (days)
              </label>
              {editing ? (
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={draft.payoutDelayDays}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      payoutDelayDays: Number(e.target.value || 0),
                    }))
                  }
                  className={`${INPUT_CLS} mt-1`}
                />
              ) : (
                <p className="mt-1 text-sm font-bold text-[#111827]">
                  {policy.payoutDelayDays} days
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5b6472]">
                Minimum payout threshold (INR)
              </label>
              {editing ? (
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={draft.minimumPayoutPaise / 100}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      minimumPayoutPaise: Math.round(Number(e.target.value || 0) * 100),
                    }))
                  }
                  className={`${INPUT_CLS} mt-1`}
                />
              ) : (
                <p className="mt-1 text-sm font-bold text-[#111827] tabular-nums">
                  {formatInr(policy.minimumPayoutPaise)}
                </p>
              )}
            </div>
            <p className="text-xs text-[#5b6472]">
              Suggested cycle: <strong className="text-[#111827]">{policy.payoutCycle}</strong> ({policy.payoutWeekday}) · Advisory only (manual batches)
            </p>
          </div>

          {/* Dues */}
          <div className="space-y-3 rounded-xl border border-[#e6e2da] bg-[#fbfaf7] p-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#0a1f3c]">
              Hotel dues tracking
            </h3>
            <div>
              <span className="block text-xs font-semibold text-[#5b6472]">
                Dues cap & warning threshold
              </span>
              <p className="mt-1 text-sm font-bold text-[#111827] tabular-nums">
                Limit {policy.duesLimitPaise ? formatInr(policy.duesLimitPaise) : "Unlimited"} · Warn at {formatInr(policy.duesWarningPaise)}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5b6472]">
                Grace period (days)
              </label>
              {editing ? (
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={draft.duesGraceDays}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      duesGraceDays: Number(e.target.value || 0),
                    }))
                  }
                  className={`${INPUT_CLS} mt-1`}
                />
              ) : (
                <p className="mt-1 text-sm font-bold text-[#111827]">
                  {policy.duesGraceDays} days
                </p>
              )}
            </div>
            <p className="text-xs text-[#5b6472]">
              Tracking policy only — does not auto-collect or restrict bookings.
            </p>
          </div>
        </div>

        {editing && (
          <div className="mt-4 rounded-xl border border-[#e5c983] bg-[#fdfaf2] p-4">
            <label className="block text-xs font-bold text-[#755a1a]">
              Audit reason for global change (required)
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why global defaults are changing…"
              className={`${INPUT_CLS} mt-1.5`}
            />
          </div>
        )}
      </div>

      {/* Global Change History */}
      <div className="rounded-2xl border border-[#e6e2da] bg-white p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)]">
        <div className="flex items-center gap-2 border-b border-[#e6e2da] pb-3">
          <History className="h-4 w-4 text-[#c6973e]" />
          <h3 className="text-sm font-bold text-[#111827]">
            Global defaults change history
          </h3>
        </div>
        <div className="divide-y divide-[#e6e2da]">
          {history.map((ev) => (
            <div key={ev.id} className="py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-[#0a1f3c]">
                  Revision #{ev.revision} · {ev.actorName}
                </span>
                <span className="text-[#5b6472]">{formatDateTime(ev.createdAt)}</span>
              </div>
              <p className="mt-1 font-semibold text-[#111827]">{ev.summary}</p>
              <p className="mt-0.5 text-[#5b6472]">Reason: {ev.reason}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
