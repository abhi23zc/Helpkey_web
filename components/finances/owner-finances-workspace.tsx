"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  FilterX,
  History,
  Info,
  Landmark,
  Loader2,
  Paperclip,
  Printer,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { BankDetailsModal } from "@/components/payouts/bank-details-modal";
import type {
  OwnerActivityRowDto,
  OwnerBookingRowDto,
  OwnerFinancesOverviewDto,
} from "@/lib/finances/service";
import type { OwnerDuesReportDto } from "@/lib/dues/report-domain";
import {
  bookingStatusPresentation,
  formatCurrency,
  formatHotelDate,
  formatHotelDateTime,
  formatMethod,
  reportStatusPresentation,
  stagePresentation,
} from "./format";
import {
  ActivityDetailDrawer,
  BookingSettlementDetailDrawer,
  ReportDetailDrawer,
} from "./detail-drawers";
import {
  ReportPaymentDrawer,
  type ReportDraftSeed,
} from "./report-payment-drawer";

type Tab = "bookings" | "payments" | "reports";

type PaginatedBookings = {
  timezone: string;
  items: OwnerBookingRowDto[];
  nextCursor: string | null;
};

type PaginatedActivity = {
  timezone: string;
  items: OwnerActivityRowDto[];
  nextCursor: string | null;
};

type PaymentSummary = { onlinePaise: number; hotelPaise: number; refundsPaise: number; payoutsPaise: number; methods: Record<string, number> };

type PaginatedReports = {
  items: OwnerDuesReportDto[];
  nextCursor: string | null;
};

function StageIcon({
  kind,
}: {
  kind: ReturnType<typeof stagePresentation>["icon"];
}) {
  switch (kind) {
    case "ready":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    case "prepared":
      return <Clock3 className="h-3.5 w-3.5 shrink-0" />;
    case "paid":
      return <History className="h-3.5 w-3.5 shrink-0" />;
    case "dues":
      return <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />;
    case "waiting":
      return <Clock3 className="h-3.5 w-3.5 shrink-0" />;
    case "review":
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
    case "historical":
      return <FileText className="h-3.5 w-3.5 shrink-0" />;
  }
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading hotel finances">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3 w-28 rounded bg-slate-200" />
          <div className="h-8 w-52 rounded bg-slate-200" />
        </div>
        <div className="h-11 w-32 rounded-xl bg-slate-200" />
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-44 rounded-2xl border border-slate-200/80 bg-white p-5"
          >
            <div className="h-4 w-32 rounded bg-slate-200" />
            <div className="mt-4 h-8 w-36 rounded bg-slate-200" />
            <div className="mt-4 h-4 w-48 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="h-24 rounded-2xl border border-slate-200/80 bg-white p-5" />
    </div>
  );
}

export function OwnerFinancesWorkspace({
  propertyId,
}: {
  propertyId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();

  const tab: Tab = (() => {
    const raw = searchParams.get("tab");
    if (raw === "payments" || raw === "reports") return raw;
    return "bookings";
  })();

  const statusFilter = searchParams.get("status") || "all";
  const awaitingCategoryFilter =
    searchParams.get("awaitingCategory") || "all";
  const directionFilter = searchParams.get("direction") || "all";
  const typeFilter = searchParams.get("type") || "all";
  const paymentStatusFilter = searchParams.get("paymentStatus") || "all";
  const reportStatusFilter = searchParams.get("reportStatus") || "all";
  const qParam = searchParams.get("q") || "";
  const fromParam = searchParams.get("from") || "";
  const toParam = searchParams.get("to") || "";

  const selectedBookingId = searchParams.get("bookingId");
  const selectedActivityId = searchParams.get("activityId");
  const selectedReportId = searchParams.get("reportId");
  const actionParam = searchParams.get("action");

  const [searchDraft, setSearchDraft] = useState<string | null>(null);
  const [fromDraft, setFromDraft] = useState<string | null>(null);
  const [toDraft, setToDraft] = useState<string | null>(null);
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [reportSeed, setReportSeed] = useState<ReportDraftSeed | null>(null);
  const [bannerNotice, setBannerNotice] = useState("");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [showStatusFilters, setShowStatusFilters] = useState(false);
  const [bankModalOpen, setBankModalOpen] = useState(false);

  const searchInput = searchDraft ?? qParam;
  const fromInput = fromDraft ?? fromParam;
  const toInput = toDraft ?? toParam;
  const effectiveReportSheetOpen = reportSheetOpen || actionParam === "report";

  const updateUrl = useCallback(
    (
      patch: Record<string, string | null | undefined>,
      mode: "push" | "replace" = "push",
    ) => {
      const next = new URLSearchParams(searchParams.toString());
      next.set("propertyId", propertyId);
      for (const [k, v] of Object.entries(patch)) {
        if (!v || v === "all") next.delete(k);
        else next.set(k, v);
      }
      const target = `${pathname}?${next.toString()}`;
      if (mode === "push") router.push(target, { scroll: false });
      else router.replace(target, { scroll: false });
    },
    [pathname, propertyId, router, searchParams],
  );

  // Clear stale detail selections when switching properties.
  useEffect(() => {
    const urlProp = searchParams.get("propertyId");
    if (urlProp && urlProp !== propertyId) {
      updateUrl({
        bookingId: null,
        activityId: null,
        reportId: null,
        action: null,
      }, "replace");
    }
  }, [propertyId, searchParams, updateUrl]);

  const overviewQuery = useQuery({
    queryKey: ["owner-finances-overview", propertyId],
    queryFn: () =>
      apiFetch<OwnerFinancesOverviewDto>(
        `/api/partner/properties/${encodeURIComponent(propertyId)}/finances`,
        { cache: "no-store" },
      ),
    retry: false,
    refetchInterval: 30_000,
  });

  useEffect(() => {
    if (tab !== "payments" || fromParam || toParam || searchParams.has("period") || searchParams.has("type") || selectedActivityId || !overviewQuery.data) return;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: overviewQuery.data.hotel.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    updateUrl({ from: today, to: today, period: "today" }, "replace");
  }, [tab, fromParam, toParam, searchParams, selectedActivityId, overviewQuery.data, updateUrl]);

  const paymentSummaryQuery = useQuery({
    queryKey: ["owner-payment-summary", propertyId, fromParam, toParam],
    enabled: tab === "payments" && ((!fromParam && !toParam) || (!!fromParam && !!toParam && fromParam <= toParam)),
    queryFn: () => {
      const params = new URLSearchParams({ summary: "true" });
      if (fromParam && toParam) { params.set("from", fromParam); params.set("to", toParam); }
      return apiFetch<PaymentSummary>(`/api/partner/properties/${encodeURIComponent(propertyId)}/finances/activity?${params}`, { cache: "no-store" });
    },
    refetchInterval: 30_000,
  });

  const validDatePair =
    (!fromParam && !toParam) ||
    (!!fromParam && !!toParam && fromParam <= toParam);

  const bookingsQuery = useInfiniteQuery({
    queryKey: [
      "owner-finances-bookings",
      propertyId,
      statusFilter,
      awaitingCategoryFilter,
      directionFilter,
      qParam,
      fromParam,
      toParam,
    ],
    enabled: validDatePair && (tab === "bookings" || !!selectedBookingId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        status: statusFilter,
        awaitingCategory: awaitingCategoryFilter,
        direction: directionFilter,
        limit: "20",
      });
      if (qParam) params.set("q", qParam);
      if (fromParam && toParam) {
        params.set("from", fromParam);
        params.set("to", toParam);
      }
      if (pageParam) params.set("cursor", pageParam);
      return apiFetch<PaginatedBookings>(
        `/api/partner/properties/${encodeURIComponent(propertyId)}/finances/bookings?${params.toString()}`,
        { cache: "no-store" },
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
    refetchInterval: 30_000,
  });

  const activityQuery = useInfiniteQuery({
    queryKey: [
      "owner-finances-activity",
      propertyId,
      typeFilter,
      paymentStatusFilter,
      qParam,
      fromParam,
      toParam,
    ],
    enabled: validDatePair && (tab === "payments" || !!selectedActivityId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        type: typeFilter,
        status: paymentStatusFilter,
        limit: "20",
      });
      if (qParam) params.set("q", qParam);
      if (fromParam && toParam) {
        params.set("from", fromParam);
        params.set("to", toParam);
      }
      if (pageParam) params.set("cursor", pageParam);
      return apiFetch<PaginatedActivity>(
        `/api/partner/properties/${encodeURIComponent(propertyId)}/finances/activity?${params.toString()}`,
        { cache: "no-store" },
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
    refetchInterval: 30_000,
  });

  const reportsQuery = useInfiniteQuery({
    queryKey: [
      "owner-finances-reports",
      propertyId,
      reportStatusFilter,
      qParam,
      fromParam,
      toParam,
    ],
    enabled: validDatePair && (tab === "reports" || !!selectedReportId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        status: reportStatusFilter,
        limit: "20",
      });
      if (qParam) params.set("q", qParam);
      if (fromParam && toParam) {
        params.set("from", fromParam);
        params.set("to", toParam);
      }
      if (pageParam) params.set("cursor", pageParam);
      return apiFetch<PaginatedReports>(
        `/api/partner/properties/${encodeURIComponent(propertyId)}/finances/reports?${params.toString()}`,
        { cache: "no-store" },
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
    refetchInterval: 30_000,
  });

  const bookingItems = useMemo(
    () => bookingsQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [bookingsQuery.data],
  );
  const activityItems = useMemo(
    () => activityQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [activityQuery.data],
  );
  const reportItems = useMemo(
    () => reportsQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [reportsQuery.data],
  );

  // Deep links must work even when the selected item is outside the loaded page.
  const detailKind = selectedReportId ? "reports" : selectedActivityId ? "activity" : "bookings";
  const detailId = selectedReportId || selectedActivityId || selectedBookingId;
  const detailQuery = useQuery({
    queryKey: ["owner-finances-detail", propertyId, detailKind, detailId],
    enabled: !!detailId,
    retry: false,
    refetchInterval: 30_000,
    queryFn: () => apiFetch<{ items: (OwnerBookingRowDto | OwnerActivityRowDto | OwnerDuesReportDto)[] }>(
      `/api/partner/properties/${encodeURIComponent(propertyId)}/finances/${detailKind}?${new URLSearchParams({ detailId: detailId!, limit: "1" })}`,
      { cache: "no-store" },
    ),
  });
  const selectedBooking = selectedBookingId && detailKind === "bookings"
    ? (detailQuery.data?.items[0] as OwnerBookingRowDto | undefined) ?? bookingItems.find((b) => b.bookingId === selectedBookingId) ?? null
    : null;
  const selectedActivity = selectedActivityId && detailKind === "activity"
    ? (detailQuery.data?.items[0] as OwnerActivityRowDto | undefined) ?? activityItems.find((a) => a.id === selectedActivityId) ?? null
    : null;
  const selectedReport = selectedReportId && detailKind === "reports"
    ? (detailQuery.data?.items[0] as OwnerDuesReportDto | undefined) ?? reportItems.find((r) => r.id === selectedReportId) ?? null
    : null;

  const pendingReports = useMemo(
    () => reportItems.filter((r) => r.status === "awaiting_verification"),
    [reportItems],
  );
  const outcomeReports = useMemo(
    () => reportItems.filter((r) => r.status !== "awaiting_verification"),
    [reportItems],
  );

  const hasActiveFilters =
    !!qParam ||
    !!fromParam ||
    !!toParam ||
    statusFilter !== "all" ||
    awaitingCategoryFilter !== "all" ||
    directionFilter !== "all" ||
    typeFilter !== "all" ||
    paymentStatusFilter !== "all" ||
    reportStatusFilter !== "all";

  function clearAllFilters() {
    setSearchDraft(null);
    setFromDraft(null);
    setToDraft(null);
    updateUrl({
      status: null,
      awaitingCategory: null,
      direction: null,
      type: null,
      reportStatus: null,
      paymentStatus: null,
      q: null,
      from: null,
      to: null,
    });
  }

  function applySearchAndDates(e?: React.FormEvent) {
    e?.preventDefault();
    const hasPartialDate =
      (!!fromInput && !toInput) || (!fromInput && !!toInput);
    if (hasPartialDate) return;
    if (fromInput && toInput && fromInput > toInput) return;
    setSearchDraft(null);
    setFromDraft(null);
    setToDraft(null);
    updateUrl({
      q: searchInput.trim() || null,
      from: fromInput || null,
      to: toInput || null,
      period: tab === "payments" ? (fromInput ? "range" : "all_time") : null,
      activityId: null,
    });
  }

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["owner-payment-summary", propertyId] }),
      queryClient.invalidateQueries({ queryKey: ["owner-finances-detail", propertyId] }),
      queryClient.invalidateQueries({
        queryKey: ["owner-finances-overview", propertyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["owner-finances-bookings", propertyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["owner-finances-activity", propertyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["owner-finances-reports", propertyId],
      }),
    ]);
  }

  const overview = overviewQuery.data;
  const timezone = overview?.hotel.timezone ?? "Asia/Kolkata";

  if (overviewQuery.isPending) {
    return (
      <section className="mx-auto max-w-7xl px-1 py-2 sm:px-2">
        <OverviewSkeleton />
      </section>
    );
  }

  if (overviewQuery.error || !overview) {
    return (
      <section
        role="alert"
        className="mx-auto max-w-3xl rounded-2xl border border-rose-200 bg-white p-6 shadow-xs"
      >
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
          <div className="space-y-3">
            <h2 className="text-lg font-bold text-[#061224]">
              Unable to load hotel finances
            </h2>
            <p className="text-sm text-slate-600">
              {overviewQuery.error instanceof Error
                ? overviewQuery.error.message
                : "A temporary error occurred while loading your settlement summary."}
            </p>
            <button
              type="button"
              onClick={() => void overviewQuery.refetch()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#061224] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b1f3a]"
            >
              <RefreshCw className="h-4 w-4 text-[#c89b3c]" />
              Retry
            </button>
          </div>
        </div>
      </section>
    );
  }

  const dateRangeInvalid =
    (!!fromInput && !toInput) ||
    (!fromInput && !!toInput) ||
    (!!fromInput && !!toInput && fromInput > toInput);
  const extraFiltersOpen =
    showMoreFilters ||
    !!fromParam ||
    !!toParam ||
    !!fromDraft ||
    !!toDraft ||
    (tab === "bookings" && directionFilter !== "all");

  return (
    <section
      className="mx-auto min-w-0 max-w-7xl space-y-4 pb-8 text-[#061224] [overflow-wrap:anywhere]"
      aria-label="Hotel finances"
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-1.5 text-xs font-bold uppercase tracking-[0.18em] text-[#9a6b18]">
            <span>Hotel finances</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold normal-case tracking-normal text-slate-600">
              {overview.hotel.name}
            </span>
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#061224] sm:text-3xl">
            Finances
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/partner/settings/finance?propertyId=${encodeURIComponent(propertyId)}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-[#061224] shadow-2xs transition hover:bg-slate-50"
          >
            <Settings className="h-4 w-4 text-[#9a6b18]" />
            Finance settings
          </Link>
          <button
            type="button"
            onClick={() => void refreshAll()}
            disabled={overviewQuery.isFetching}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-[#061224] shadow-2xs transition hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 text-[#9a6b18] ${overviewQuery.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          {overview.youOweHelpkey.canReportPayment && (
            <button
              type="button"
              onClick={() => {
                setReportSeed(null);
                setReportSheetOpen(true);
              }}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#061224] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0b1f3a]"
            >
              <ArrowDownLeft className="h-4 w-4 text-[#c89b3c]" />
              Report payment
            </button>
          )}
        </div>
      </header>

      <div className="rounded-2xl border border-[#ede7dc] bg-white">        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 pt-3 sm:px-6">
          <div
            role="tablist"
            aria-label="Finances sections"
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const tabs: Tab[] = ["bookings", "payments", "reports"];
              const index = tabs.indexOf(tab);
              const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
              updateUrl({ tab: tabs[next] });
              event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
            }}
            className="flex flex-wrap gap-2"
          >
            {(
              [
                ["bookings", "Overview"],
                ["payments", "Payments"],
                [
                  "reports",
                  overview.youOweHelpkey.pendingReportsCount > 0
                    ? `Reported payments (${overview.youOweHelpkey.pendingReportsCount})`
                    : "Reported payments",
                ],
              ] as const
            ).map(([key, label]) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`finance-tab-${key}`}
                  aria-controls={`finance-panel-${key}`}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => {
                    const today = new Intl.DateTimeFormat("en-CA", { timeZone: overview.hotel.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
                    updateUrl({ tab: key, from: key === "payments" ? today : null, to: key === "payments" ? today : null, type: null, q: null, paymentStatus: null, period: key === "payments" ? "today" : null, bookingId: null, activityId: null, reportId: null });
                  }}
                  className={`min-h-11 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "border-[#c89b3c] text-[#061224]"
                      : "border-transparent text-slate-500 hover:text-[#061224]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Freshness / Stale-data Notice */}
      {overview.freshness.message && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
            overview.freshness.status === "updating"
              ? "border-sky-200 bg-sky-50 text-sky-950"
              : "border-amber-200 bg-amber-50 text-amber-950"
          }`}
        >
          <div className="flex items-center gap-2.5">
            <Clock3 className="h-4 w-4 shrink-0" />
            <span>{overview.freshness.message}</span>
          </div>
          <span className="text-[11px] font-semibold opacity-80">
            Updated {formatHotelDateTime(overview.freshness.lastUpdatedAt, timezone)}
          </span>
        </div>
      )}

      {bannerNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-950"
        >
          <span>{bannerNotice}</span>
          <button
            type="button"
            onClick={() => setBannerNotice("")}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {tab === "bookings" && <>
      <section aria-label="Payout progress" className="grid gap-3.5 md:grid-cols-3">
        <article className="rounded-2xl border border-[#ede7dc] bg-white p-5 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Awaiting clearance</p>
          <p className="mt-2 text-2xl font-bold tabular-nums">{formatCurrency(overview.awaitingClearance.totalKnownPaise)}</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">Bookings still moving through checkout and review.</p>
          {overview.awaitingClearance.deductionReviewBeforeAssessment && <p className="mt-2 text-xs font-semibold text-amber-800">Includes amounts before unassessed deductions</p>}
          {overview.awaitingClearance.evidenceReviewUnknownCount > 0 && <p className="mt-1 text-xs font-semibold text-amber-800">{overview.awaitingClearance.evidenceReviewUnknownCount} booking(s) with amounts under review are not included.</p>}
          <details className="group mt-3 border-t border-slate-100 pt-3 text-xs">
            <summary className="cursor-pointer font-semibold text-[#755a1a] hover:underline">View breakdown</summary>
            <dl className="mt-3 space-y-2">{([
              ["checkout", "Awaiting checkout", overview.awaitingClearance.checkoutPaise],
              ["waiting_period", "Waiting period", overview.awaitingClearance.waitingPeriodPaise],
              ["deduction_review", "Deduction review", overview.awaitingClearance.deductionReviewPaise],
              ["evidence_review", "Under review", overview.awaitingClearance.evidenceReviewPaise],
            ] as const).map(([cat, label, amount]) => <div key={cat} className="flex justify-between gap-3"><button type="button" onClick={() => updateUrl({ tab: "bookings", status: "awaiting", awaitingCategory: cat })} className="text-left text-slate-600 hover:underline">{label}</button><span className="font-semibold tabular-nums">{formatCurrency(amount)}</span></div>)}</dl>
          </details>
        </article>
        <article className="flex flex-col rounded-2xl border border-[#e7d6a9] bg-[#fdf9ef] p-5 shadow-2xs">
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#805b18]">Ready for payout</p>
              <p className="mt-2 text-2xl font-bold tabular-nums">{formatCurrency(overview.readyForPayment.amountPaise)}</p>
              <p className="mt-1 text-sm text-slate-600">{overview.readyForPayment.bookingsCount === 0 ? "No bookings ready yet" : `${overview.readyForPayment.bookingsCount} booking${overview.readyForPayment.bookingsCount === 1 ? "" : "s"} ready`}</p>
            </div>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f5ead0] text-[#805b18]"><Wallet className="h-5 w-5" /></span>
          </div>
          <div className="relative mt-5 border-t border-[#eae1ce] pt-4 text-sm leading-6 text-slate-600">
            {overview.readyForPayment.bookingsCount > 0 && <p>{overview.readyForPayment.explanation}</p>}
            {overview.policySummary.nextCycleGuidanceDate && <p className="mt-1 text-xs text-slate-600">Next payout cycle: {formatHotelDate(overview.policySummary.nextCycleGuidanceDate, timezone)} · guidance only, not a payment date</p>}
            {overview.readyForPayment.bookingsCount > 0 && <button type="button" onClick={() => updateUrl({ tab: "bookings", status: "ready", awaitingCategory: null })} className="mt-2 inline-flex items-center gap-1 font-semibold text-[#755a1a] hover:underline">View ready bookings <ChevronRight className="h-4 w-4" /></button>}
          </div>
        </article>
        <article className="flex flex-col justify-between rounded-2xl border border-[#ede7dc] bg-white p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Queued for payout</p><p className="mt-2 text-2xl font-bold tabular-nums">{formatCurrency(overview.preparedPayouts.totalPaise)}</p><p className="mt-1 text-sm text-slate-500">{overview.preparedPayouts.count === 0 ? "No payout batches queued" : `${overview.preparedPayouts.count} prepared batch${overview.preparedPayouts.count === 1 ? "" : "es"} · not yet paid`}</p></div>
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#faf5e9] text-[#9a6b18]"><FileText className="h-5 w-5" /></span>
          </div>
          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
            {overview.preparedPayouts.items.length === 0 ? <p>Prepared payouts will appear here until they are paid.</p> : overview.preparedPayouts.items.slice(0, 2).map((p) => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-[#061224]">{p.reference} · {formatCurrency(p.finalPaise)}</span><a href={p.statementUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#755a1a] underline">Statement</a></div>)}
          </div>
        </article>
      </section>

      <section aria-label="Financial totals">
        <article className="rounded-2xl border border-[#ede7dc] bg-white p-5 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">You owe Helpkey</p>
          <p className="mt-2 text-2xl font-bold tabular-nums">{formatCurrency(overview.youOweHelpkey.amountPaise)}</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">{overview.youOweHelpkey.bookingsCount ? `${overview.youOweHelpkey.bookingsCount} booking${overview.youOweHelpkey.bookingsCount === 1 ? "" : "s"} with dues` : "Commission on pay-at-hotel stays appears here."}</p>
          {overview.youOweHelpkey.pendingReportsCount > 0 && <p className="mt-2 text-xs font-semibold text-amber-800">{overview.youOweHelpkey.pendingReportsCount} report(s) awaiting verification · {formatCurrency(overview.youOweHelpkey.pendingReportsAmountPaise)}</p>}
          {overview.youOweHelpkey.bookingsCount > 0 && <button type="button" onClick={() => updateUrl({ tab: "bookings", status: "dues", awaitingCategory: null })} className="mt-3 text-xs font-semibold text-[#755a1a] hover:underline">View dues bookings →</button>}
          <div className="mt-3 flex flex-wrap gap-4 text-xs font-semibold text-[#755a1a]">
            <button type="button" onClick={() => updateUrl({ tab: "payments", type: "payouts", from: null, to: null, period: "all_time", q: null, activityId: null })} className="hover:underline">View payouts →</button>
            <button type="button" onClick={() => updateUrl({ tab: "payments", type: "refunds", from: null, to: null, period: "all_time", q: null, activityId: null })} className="hover:underline">View refunds →</button>
          </div>
        </article>
      </section>

      {/* Contextual Action Panel + Payout Bank Account */}
      <div className="grid gap-3.5 lg:grid-cols-[1.8fr_1fr]">
        <section
          aria-label="Recommended next step"
          className="flex flex-col items-stretch justify-between gap-3 rounded-2xl border border-[#ede7dc] bg-white p-4 shadow-2xs sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
                  overview.actionPanel.priority === "owner_action"
                    ? "bg-[#fbf5e8] text-[#755a1a]"
                    : overview.actionPanel.priority === "helpkey_review"
                      ? "bg-amber-50 text-amber-900"
                      : overview.actionPanel.priority === "automatic_waiting"
                        ? "bg-sky-50 text-sky-900"
                        : "bg-emerald-50 text-emerald-800"
                }`}
              >
                {overview.actionPanel.priority === "owner_action"
                  ? "Action needed"
                  : overview.actionPanel.priority === "helpkey_review"
                    ? "Helpkey review"
                    : overview.actionPanel.priority === "automatic_waiting"
                      ? "Clearing automatically"
                      : "Up to date"}
              </span>
              <h2 className="text-sm font-bold text-[#061224] sm:text-base">
                {overview.actionPanel.title}
              </h2>
            </div>
            <p className="text-xs leading-5 text-slate-600 sm:text-sm">
              {overview.actionPanel.description}
            </p>
          </div>
          {overview.actionPanel.primaryAction && (
            <div className="shrink-0">
              {overview.actionPanel.primaryAction.kind === "report_dues" ? (
                <button
                  type="button"
                  onClick={() => {
                    setReportSeed(null);
                    setReportSheetOpen(true);
                  }}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#061224] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0b1f3a] sm:text-sm"
                >
                  {overview.actionPanel.primaryAction.label}
                </button>
              ) : overview.actionPanel.primaryAction.kind === "bank_setup" ? (
                <button
                  type="button"
                  onClick={() => setBankModalOpen(true)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#061224] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0b1f3a] sm:text-sm"
                >
                  {overview.actionPanel.primaryAction.label}
                  <ArrowUpRight className="h-4 w-4 text-[#c89b3c]" />
                </button>
              ) : overview.actionPanel.primaryAction.kind === "view_reports" ? (
                <button
                  type="button"
                  onClick={() => updateUrl({ tab: "reports" })}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#061224] hover:bg-slate-50 sm:text-sm"
                >
                  {overview.actionPanel.primaryAction.label}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    updateUrl({
                      tab: "bookings",
                      status:
                        overview.actionPanel.primaryAction?.filterStatus ??
                        "all",
                      awaitingCategory: null,
                    })
                  }
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#061224] hover:bg-slate-50 sm:text-sm"
                >
                  {overview.actionPanel.primaryAction.label}
                </button>
              )}
            </div>
          )}
          {!overview.actionPanel.primaryAction && ["Business details need attention", "Payout terms need setup"].includes(overview.actionPanel.title) && (
            <Link href="/help" className="inline-flex min-h-10 shrink-0 items-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-[#061224] hover:bg-slate-50">Contact Helpkey</Link>
          )}
        </section>

        {/* Payout Bank Account */}
        <aside
          aria-label="Payout bank account"
          className="flex flex-col justify-between rounded-2xl border border-[#ede7dc] bg-white p-4 shadow-2xs"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Landmark className="h-4 w-4 shrink-0 text-[#9a6b18]" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Payout bank account
                </span>
              </div>
              <p className="mt-1 text-sm font-bold text-[#061224]">
                {overview.bankReadiness.maskedBank ? "Bank details saved" : "No bank details saved"}
              </p>
              {overview.bankReadiness.maskedBank ? (
                <p className="mt-0.5 truncate text-xs text-slate-600">
                  {overview.bankReadiness.maskedBank.bankName} ·{" "}
                  {overview.bankReadiness.maskedBank.maskedAccount} (
                  {overview.bankReadiness.maskedBank.ifsc})
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-600">
                  No bank account saved for current owner.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setBankModalOpen(true)}
              className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] hover:bg-slate-50"
            >
              Bank details
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-4 text-slate-500">{overview.bankReadiness.advisoryNote}</p>
        </aside>
      </div>

      </>}

      {tab === "payments" && (
        <section className="space-y-3" aria-label="Payment summary">
          <div className="flex flex-wrap items-center gap-2">
            {([["Today", 1], ["Last 7 days", 7], ["Last 30 days", 30]] as const).map(([label, days]) => (
              <button key={label} type="button" onClick={() => {
                const today = new Intl.DateTimeFormat("en-CA", { timeZone: overview.hotel.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
                const start = new Date(Date.parse(today + "T12:00:00Z") - (days - 1) * 86400000).toISOString().slice(0, 10);
                setFromDraft(null); setToDraft(null);
                updateUrl({ from: start, to: today, period: "range", activityId: null });
              }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-[#c89b3c]">{label}</button>
            ))}
            <button type="button" onClick={() => { setFromDraft(null); setToDraft(null); updateUrl({ from: null, to: null, period: "all_time", activityId: null }); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-[#c89b3c]">All time</button>
            <span className="text-xs text-slate-500">{fromParam && toParam ? `${formatHotelDate(fromParam, timezone)} – ${formatHotelDate(toParam, timezone)}` : "All time"}</span>
          </div>
          {paymentSummaryQuery.error ? <p role="alert" className="text-sm text-rose-700">Unable to load payment totals. <button type="button" className="underline" onClick={() => void paymentSummaryQuery.refetch()}>Retry</button></p> : (
            <div className="grid gap-3 md:grid-cols-3">
              {([
                ["Guest payments collected", paymentSummaryQuery.data ? paymentSummaryQuery.data.onlinePaise + paymentSummaryQuery.data.hotelPaise : null],
                ["Guest refunds completed", paymentSummaryQuery.data?.refundsPaise],
                ["Helpkey payouts paid", paymentSummaryQuery.data?.payoutsPaise],
              ] as const).map(([label, amount]) => <article key={label} className="rounded-2xl border border-[#ede7dc] bg-white p-5"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold tabular-nums">{amount == null ? "—" : formatCurrency(amount)}</p>{label === "Guest payments collected" && paymentSummaryQuery.data && <p className="mt-2 text-xs text-slate-500">Online via Helpkey {formatCurrency(paymentSummaryQuery.data.onlinePaise)} · Collected at hotel {formatCurrency(paymentSummaryQuery.data.hotelPaise)}</p>}</article>)}
            </div>
          )}
          {paymentSummaryQuery.data && Object.keys(paymentSummaryQuery.data.methods).length > 0 && <div className="rounded-2xl border border-[#ede7dc] bg-white px-5 py-4"><h2 className="text-sm font-bold">Payment methods</h2><div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-600">{Object.entries(paymentSummaryQuery.data.methods).map(([method, amount]) => <span key={method}>{method === "Online via Helpkey" || method === "Method unavailable" ? method : formatMethod(method)} <strong className="ml-1 text-[#061224]">{formatCurrency(amount)}</strong></span>)}</div></div>}
        </section>
      )}

      {/* Tabs + Filters */}
      <div className="rounded-2xl border border-[#ede7dc] bg-white shadow-2xs">
        <div className="px-4 pt-5 sm:px-6"><h2 id="finance-activity" tabIndex={-1} className="scroll-mt-24 text-lg font-bold tracking-tight">Finance activity</h2><p className="mt-1 text-xs text-slate-500">Track bookings, payments and reports in one place.</p></div>

        {/* Shared Filter Bar */}
        {(tab === "payments" || hasActiveFilters || (tab === "bookings" ? bookingItems.length > 0 : reportItems.length > 0)) && (
          <form
            onSubmit={applySearchAndDates}
            className="space-y-3 border-b border-slate-100 bg-[#fbfbf9] px-4 py-3.5 sm:px-6"
          >
            {tab === "bookings" && (
              <div>
                <button type="button" aria-expanded={showStatusFilters} onClick={() => setShowStatusFilters((open) => !open)} className="text-xs font-semibold text-[#755a1a] hover:underline">
                  {showStatusFilters ? "Hide booking status filters" : statusFilter !== "all" ? "Change booking status filter" : "Filter by booking status"}
                </button>
                {(showStatusFilters) && <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    ["all", "All"],
                    ["ready", "Ready"],
                    ["awaiting", "Awaiting"],
                    ["dues", "Dues owed"],
                    ["prepared", "Queued"],
                    ["paid", "Paid"],
                  ] as const
                ).map(([value, label]) => {
                  const active = statusFilter === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() =>
                        updateUrl({
                          status: value,
                          awaitingCategory:
                            value === "awaiting" || value === "all"
                              ? awaitingCategoryFilter
                              : null,
                        })
                      }
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? "border-[#061224] bg-[#061224] text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-[#061224]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
                </div>}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="relative min-w-[200px] flex-1">
                <span className="sr-only">Search by reference</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search booking, payout, or transaction ref…"
                  className="min-h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-[#061224] outline-none focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/20"
                />
              </label>

              {tab === "bookings" && statusFilter === "awaiting" && (
                <select
                  aria-label="Filter by awaiting clearance stage"
                  value={awaitingCategoryFilter}
                  onChange={(e) =>
                    updateUrl({
                      awaitingCategory: e.target.value,
                      status: "awaiting",
                    })
                  }
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[#061224] outline-none focus:border-[#c89b3c]"
                >
                  <option value="all">All awaiting stages</option>
                  <option value="checkout">Awaiting checkout</option>
                  <option value="waiting_period">Waiting period</option>
                  <option value="deduction_review">Deduction review</option>
                  <option value="evidence_review">Under review</option>
                </select>
              )}

              {tab === "payments" && (
                <select
                  aria-label="Filter by payment type"
                  value={typeFilter}
                  onChange={(e) => updateUrl({ type: e.target.value, activityId: null })}
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[#061224] outline-none focus:border-[#c89b3c]"
                >
                  <option value="all">All payment types</option>
                  <option value="payouts">Hotel payouts</option>
                  <option value="dues_receipts">Dues receipts</option>
                  <option value="collections">Guest collections</option>
                  <option value="refunds">Refunds</option>
                </select>
              )}

              {tab === "reports" && (
                <select
                  aria-label="Filter by report status"
                  value={reportStatusFilter}
                  onChange={(e) => updateUrl({ reportStatus: e.target.value })}
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[#061224] outline-none focus:border-[#c89b3c]"
                >
                  <option value="all">All report statuses</option>
                  <option value="awaiting_verification">
                    Awaiting verification
                  </option>
                  <option value="recorded">Recorded</option>
                  <option value="rejected">Rejected</option>
                  <option value="withdrawn">Withdrawn</option>
                </select>
              )}

              <button
                type="button"
                aria-expanded={extraFiltersOpen}
                onClick={() => setShowMoreFilters((v) => !v)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                  extraFiltersOpen
                    ? "border-[#061224] bg-slate-100 text-[#061224]"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Calendar className="h-3.5 w-3.5 text-[#9a6b18]" />
                Date range
              </button>

              <button
                type="submit"
                disabled={dateRangeInvalid}
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#061224] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0b1f3a] disabled:opacity-50"
              >
                Apply
              </button>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FilterX className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>

            {extraFiltersOpen && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/70 pt-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  {tab === "bookings" && (
                    <select
                      aria-label="Filter by balance direction"
                      value={directionFilter}
                      onChange={(e) => updateUrl({ direction: e.target.value })}
                      className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-[#061224] outline-none focus:border-[#c89b3c]"
                    >
                      <option value="all">All directions</option>
                      <option value="payable">Payable to hotel</option>
                      <option value="dues">Owed to Helpkey</option>
                    </select>
                  )}
                  {tab === "payments" && <select aria-label="Filter by payment status" value={paymentStatusFilter} onChange={(e) => updateUrl({ paymentStatus: e.target.value, activityId: null })} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#061224]">
                    <option value="all">All statuses</option><option value="Received">Received</option><option value="Refunded">Refunded</option><option value="Awaiting refund">Awaiting refund</option><option value="Paid">Paid</option><option value="Corrected">Corrected</option>
                  </select>}
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <span>From</span>
                    <input
                      type="date"
                      aria-label="From date"
                      value={fromInput}
                      onChange={(e) => setFromDraft(e.target.value)}
                      className="min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal text-[#061224] outline-none focus:border-[#c89b3c]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <span>To</span>
                    <input
                      type="date"
                      aria-label="To date"
                      value={toInput}
                      onChange={(e) => setToDraft(e.target.value)}
                      className="min-h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal text-[#061224] outline-none focus:border-[#c89b3c]"
                    />
                  </label>
                </div>
                <div className="text-xs text-slate-500">
                  {dateRangeInvalid ? (
                    <span className="font-semibold text-rose-700">
                      Select both From and To dates in chronological order.
                    </span>
                  ) : (
                    <span>
                      Dates use the hotel’s local time ({timezone}).
                    </span>
                  )}
                </div>
              </div>
            )}
          </form>
        )}

        {/* Tab 1: Booking settlements */}
        {tab === "bookings" && (
          <div role="tabpanel" id="finance-panel-bookings" aria-labelledby="finance-tab-bookings">
            {bookingsQuery.isPending ? (
              <div className="space-y-3 p-6">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse rounded-xl bg-slate-100"
                  />
                ))}
              </div>
            ) : bookingsQuery.error ? (
              <div className="p-6 text-sm text-rose-700" role="alert">
                Unable to load booking settlements.{" "}
                <button
                  type="button"
                  onClick={() => void bookingsQuery.refetch()}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              </div>
            ) : bookingItems.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <FileText className="mb-3 h-7 w-7 text-slate-400" />
                <h3 className="text-base font-bold text-[#061224]">
                  {hasActiveFilters ? "No matching bookings" : "Your finance activity will appear here"}
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-500">
                  {hasActiveFilters
                    ? "No bookings match your current search or filters."
                    : "Booking settlements will appear here once stays are recorded."}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#061224] hover:bg-slate-50"
                  >
                    <FilterX className="h-4 w-4" />
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {bookingItems.map((b) => {
                  const stage = stagePresentation(b.stage);
                  const bookingStatus = bookingStatusPresentation(b.bookingStatus);
                  const primaryAmount =
                    b.stage === "ready_for_payment"
                      ? formatCurrency(b.readyForPaymentPaise)
                      : b.stage === "prepared_payout"
                        ? formatCurrency(b.reservedPaise)
                        : b.stage === "dues_outstanding"
                          ? formatCurrency(b.duesPaise)
                          : b.awaitingClearanceAmountPaise !== null
                            ? formatCurrency(b.awaitingClearanceAmountPaise)
                            : b.amounts.grossPayablePaise !== null
                              ? formatCurrency(b.amounts.grossPayablePaise)
                              : "Under review";

                  return (
                    <div
                      key={b.bookingId}
                      className="flex flex-col items-stretch justify-between gap-4 px-4 py-4 transition hover:bg-[#fbfbf9] sm:flex-row sm:items-center sm:px-6"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              updateUrl({ bookingId: b.bookingId }, "push")
                            }
                            className="min-w-0 max-w-full break-all text-left text-sm font-bold text-[#061224] underline decoration-slate-300 underline-offset-4 hover:text-[#9a6b18]"
                          >
                            {b.reference}
                          </button>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${stage.tone}`}
                          >
                            <StageIcon kind={stage.icon} />
                            {stage.label}
                          </span>
                          {bookingStatus && (
                            <span
                              className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${bookingStatus.tone}`}
                            >
                              {bookingStatus.label}
                            </span>
                          )}
                          <span className="text-xs text-slate-500">
                            {formatHotelDate(b.relevantDate, timezone)}
                          </span>
                        </div>
                        <p className="text-xs leading-5 text-slate-600">
                          {b.stage === "awaiting_checkout" && b.amounts.guestOutstandingPaise === 0 && <span className="font-semibold text-emerald-700">Guest paid · </span>}
                          {b.ownerSummary}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-4 sm:justify-start">
                        <div className="text-right">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            {b.direction === "dues"
                              ? "Hotel owes"
                              : b.direction === "payable"
                                ? b.beforeUnassessedDeductions
                                  ? "Before deductions"
                                  : "Payable to hotel"
                                : b.direction === "settled"
                                  ? "Settled"
                                  : b.direction === "excluded"
                                    ? "Excluded"
                                    : b.stage === "awaiting_checkout" ? "Awaiting clearance" : "Pending"}
                          </p>
                          <p className="text-base font-bold text-[#061224]">
                            {primaryAmount}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateUrl({ bookingId: b.bookingId }, "push")
                          }
                          aria-label={`Inspect ${b.reference}`}
                          className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] hover:bg-slate-50"
                        >
                          Details
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {bookingsQuery.hasNextPage && (
              <div className="border-t border-slate-100 p-4 text-center">
                <button
                  type="button"
                  disabled={bookingsQuery.isFetchingNextPage}
                  onClick={() => void bookingsQuery.fetchNextPage()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#061224] hover:bg-slate-50 disabled:opacity-50"
                >
                  {bookingsQuery.isFetchingNextPage ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading more…
                    </>
                  ) : (
                    "Load more bookings"
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Payments */}
        {tab === "payments" && (
          <div role="tabpanel" id="finance-panel-payments" aria-labelledby="finance-tab-payments">
            {activityQuery.isPending ? (
              <div className="space-y-3 p-6">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse rounded-xl bg-slate-100"
                  />
                ))}
              </div>
            ) : activityQuery.error ? (
              <div className="p-6 text-sm text-rose-700" role="alert">
                Unable to load payments.{" "}
                <button
                  type="button"
                  onClick={() => void activityQuery.refetch()}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              </div>
            ) : activityItems.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <History className="mb-3 h-7 w-7 text-slate-400" />
                <h3 className="text-base font-bold text-[#061224]">
                  {hasActiveFilters ? "No matching payments" : "No confirmed payments yet"}
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-500">
                  {hasActiveFilters
                    ? "No payments match your current search or filters."
                    : "Confirmed guest collections, refunds, hotel payouts, and dues receipts appear here."}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#061224] hover:bg-slate-50"
                  >
                    <FilterX className="h-4 w-4" />
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activityItems.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-col items-stretch justify-between gap-4 px-4 py-4 transition hover:bg-[#fbfbf9] sm:flex-row sm:items-center sm:px-6"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => updateUrl({ activityId: a.id }, "push")}
                          className="text-left text-sm font-bold text-[#061224] hover:text-[#9a6b18]"
                        >
                          {a.title}
                        </button>
                        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          {a.status}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatHotelDate(a.localDate, timezone)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">
                        {a.purpose}
                        {a.payoutReference ? ` · ${a.payoutReference}` : ""}
                        {a.receiptReference ? ` · ${a.receiptReference}` : ""}
                        {a.transactionReference
                          ? ` · Ref: ${a.transactionReference}`
                          : ""}
                        {a.bookingReferences.length === 1
                          ? ` · ${a.bookingReferences[0]?.reference}`
                          : ` · ${a.bookingReferences.length} bookings (${a.bookingReferences
                              .slice(0, 3)
                              .map((b) => b.reference)
                              .join(", ")}${
                              a.bookingReferences.length > 3
                                ? ` +${a.bookingReferences.length - 3}`
                                : ""
                            })`}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {a.statementUrl && (
                        <a
                          href={a.statementUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] hover:bg-slate-50"
                        >
                          <Printer className="h-3.5 w-3.5 text-[#9a6b18]" />
                          Statement
                        </a>
                      )}
                      <div className="text-right">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          {a.direction === "in"
                            ? "Received"
                            : a.direction === "out"
                              ? "Paid / refunded"
                              : "Record only"}
                        </p>
                        <p className="text-base font-bold text-[#061224]">
                          {formatCurrency(a.amountPaise)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateUrl({ activityId: a.id }, "push")}
                        aria-label={`Inspect payment ${a.title}`}
                        className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] hover:bg-slate-50"
                      >
                        Details
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {activityQuery.hasNextPage && (
              <div className="border-t border-slate-100 p-4 text-center">
                <button
                  type="button"
                  disabled={activityQuery.isFetchingNextPage}
                  onClick={() => void activityQuery.fetchNextPage()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#061224] hover:bg-slate-50 disabled:opacity-50"
                >
                  {activityQuery.isFetchingNextPage ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading more…
                    </>
                  ) : (
                    "Load more payments"
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Reported payments */}
        {tab === "reports" && (
          <div role="tabpanel" id="finance-panel-reports" aria-labelledby="finance-tab-reports">
            <div className="flex items-center gap-2 border-b border-slate-100 bg-[#fbf5e8]/40 px-4 py-3 text-xs text-[#755a1a] sm:px-6">
              <Info className="h-4 w-4 shrink-0" />
              <span>
                Your submitted payment reports stay separate from confirmed
                receipts until verified by Helpkey.
              </span>
            </div>

            {reportsQuery.isPending ? (
              <div className="space-y-3 p-6">
                {Array.from({ length: 2 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-16 animate-pulse rounded-xl bg-slate-100"
                  />
                ))}
              </div>
            ) : reportsQuery.error ? (
              <div className="p-6 text-sm text-rose-700" role="alert">
                Unable to load reported payments.{" "}
                <button
                  type="button"
                  onClick={() => void reportsQuery.refetch()}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              </div>
            ) : reportItems.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <FileText className="mb-3 h-7 w-7 text-slate-400" />
                <h3 className="text-base font-bold text-[#061224]">
                  {hasActiveFilters ? "No matching reported payments" : "No reported payments"}
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-500">
                  {hasActiveFilters
                    ? "No reported payments match your current filters."
                    : "When you transfer dues to Helpkey, report the payment here for verification."}
                </p>
              </div>
            ) : (
              <div className="space-y-6 p-4 sm:p-6">
                {pendingReports.length > 0 && (
                  <section className="space-y-3" aria-label="Pending reports">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-amber-900">
                      Pending verification ({pendingReports.length})
                    </h3>
                    <div className="divide-y divide-amber-100 rounded-2xl border border-amber-200 bg-amber-50/30">
                      {pendingReports.map((r) => {
                        const badge = reportStatusPresentation(r.status);
                        return (
                          <div
                            key={r.id}
                            className="flex flex-col items-stretch justify-between gap-4 p-4 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateUrl({ reportId: r.id }, "push")
                                  }
                                  className="text-sm font-bold text-[#061224] underline decoration-slate-300 underline-offset-4 hover:text-[#9a6b18]"
                                >
                                  {r.reference}
                                </button>
                                <span
                                  className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.tone}`}
                                >
                                  {badge.label}
                                </span>
                                {r.attachment && (
                                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                                    <Paperclip className="h-3.5 w-3.5" />
                                    Proof attached
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600">
                                {formatHotelDate(r.paymentDate, timezone)} ·{" "}
                                {formatMethod(r.method)} · Ref:{" "}
                                {r.transactionReference}
                              </p>
                            </div>
                            <div className="flex items-center justify-between gap-3 sm:justify-start">
                              <strong className="text-base font-bold text-[#061224]">
                                {formatCurrency(r.amountPaise)}
                              </strong>
                              <button
                                type="button"
                                onClick={() =>
                                  updateUrl({ reportId: r.id }, "push")
                                }
                                className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] hover:bg-slate-50"
                              >
                                Details
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {outcomeReports.length > 0 && (
                  <section
                    className="space-y-3"
                    aria-label="Verification outcomes"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Verification history ({outcomeReports.length})
                    </h3>
                    <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                      {outcomeReports.map((r) => {
                        const badge = reportStatusPresentation(r.status);
                        return (
                          <div
                            key={r.id}
                            className="flex flex-col items-stretch justify-between gap-4 p-4 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateUrl({ reportId: r.id }, "push")
                                  }
                                  className="text-sm font-bold text-[#061224] underline decoration-slate-300 underline-offset-4 hover:text-[#9a6b18]"
                                >
                                  {r.reference}
                                </button>
                                <span
                                  className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.tone}`}
                                >
                                  {badge.label}
                                </span>
                                {r.linkedReceipt && (
                                  <span className="text-xs font-semibold text-emerald-800">
                                    Receipt: {r.linkedReceipt.reference}
                                    {r.linkedReceipt.corrected
                                      ? " (Corrected)"
                                      : ""}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600">
                                {formatHotelDate(r.paymentDate, timezone)} ·{" "}
                                {formatMethod(r.method)} · Ref:{" "}
                                {r.transactionReference}
                                {r.rejectionReason
                                  ? ` · Reason: ${r.rejectionReason}`
                                  : ""}
                              </p>
                            </div>
                            <div className="flex items-center justify-between gap-3 sm:justify-start">
                              <strong className="text-base font-bold text-[#061224]">
                                {formatCurrency(r.amountPaise)}
                              </strong>
                              <button
                                type="button"
                                onClick={() =>
                                  updateUrl({ reportId: r.id }, "push")
                                }
                                className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] hover:bg-slate-50"
                              >
                                Details
                                <ChevronRight className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}

            {reportsQuery.hasNextPage && (
              <div className="border-t border-slate-100 p-4 text-center">
                <button
                  type="button"
                  disabled={reportsQuery.isFetchingNextPage}
                  onClick={() => void reportsQuery.fetchNextPage()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#061224] hover:bg-slate-50 disabled:opacity-50"
                >
                  {reportsQuery.isFetchingNextPage ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading more…
                    </>
                  ) : (
                    "Load more reports"
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {detailId && detailQuery.isPending && !selectedBooking && !selectedActivity && !selectedReport && (
        <p role="status" className="rounded-xl bg-white p-4 text-sm">Loading finance details…</p>
      )}
      {detailId && (detailQuery.error || (detailQuery.isSuccess && !detailQuery.data.items.length)) && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
          Unable to open this finance record. It may no longer be available.
          <button className="ml-3 underline" onClick={() => void detailQuery.refetch()}>Retry</button>
          <button className="ml-3 underline" onClick={() => updateUrl({ bookingId: null, activityId: null, reportId: null })}>Dismiss</button>
        </div>
      )}
      {/* Responsive Detail Drawers */}
      <BookingSettlementDetailDrawer
        booking={selectedBooking}
        propertyId={propertyId}
        timezone={timezone}
        onClose={() => updateUrl({ bookingId: null })}
      />

      <ActivityDetailDrawer
        activity={selectedActivity}
        propertyId={propertyId}
        timezone={timezone}
        onClose={() => updateUrl({ activityId: null })}
      />

      <ReportDetailDrawer
        report={selectedReport}
        propertyId={propertyId}
        timezone={timezone}
        onClose={() => updateUrl({ reportId: null })}
        onWithdrawn={() => {
          setBannerNotice("Payment report withdrawn.");
          updateUrl({ reportId: null });
          void refreshAll();
        }}
        onCopyToDraft={(seed) => {
          setReportSeed(seed);
          updateUrl({ reportId: null });
          setReportSheetOpen(true);
        }}
      />

      <ReportPaymentDrawer
        open={effectiveReportSheetOpen}
        onClose={() => {
          setReportSheetOpen(false);
          if (actionParam === "report") updateUrl({ action: null });
        }}
        propertyId={propertyId}
        hotelName={overview.hotel.name}
        timezone={timezone}
        totalDuesPaise={overview.youOweHelpkey.amountPaise}
        maxSingleReportPaise={overview.youOweHelpkey.maxSingleReportPaise}
        maxSingleReportBookingsCount={
          overview.youOweHelpkey.maxSingleReportBookingsCount
        }
        seed={reportSeed}
        onSubmitted={(reportId, reference) => {
          setReportSheetOpen(false);
          setReportSeed(null);
          setBannerNotice(
            `Reported payment ${reference} submitted and awaiting Helpkey verification.`,
          );
          updateUrl({ tab: "reports", reportId, action: null });
          void refreshAll();
        }}
      />

      <BankDetailsModal
        open={bankModalOpen}
        onClose={() => setBankModalOpen(false)}
        propertyId={propertyId}
        onSaved={() => void refreshAll()}
      />
    </section>
  );
}

export function OwnerFinancesPermissionDenied() {
  return (
    <section
      role="alert"
      className="mx-auto max-w-2xl rounded-2xl border border-[#ede7dc] bg-white p-8 text-center shadow-2xs"
    >
      <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-amber-800">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h1 className="text-xl font-bold text-[#061224]">
        Owner permission required
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        Only the active hotel owner can view hotel finances, settlement
        balances, and reported dues payments.
      </p>
      <div className="mt-5">
        <Link
          href="/partner/dashboard"
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#061224] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0b1f3a]"
        >
          Back to overview
        </Link>
      </div>
    </section>
  );
}
