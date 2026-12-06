"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { MarketplaceAvailability } from "./marketplace-availability";
import { PartnerOverviewView } from "./partner-overview-view";
import { PartnerShell } from "./partner-shell";
import { FirstActivation } from "./first-activation";
import { OwnerSetupChecklist, useOwnerSetupReviews } from "./owner-setup-checklist";
import { useSearchParams } from "next/navigation";
import type { PmsStatus } from "./pms-settings-page";
import type { PartnerDashboardData } from "./use-partner-dashboard-data";

function LaunchpadSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading hotel setup"
      className="mx-auto max-w-5xl space-y-6 pb-8"
    >
      <div className="h-52 animate-pulse rounded-3xl bg-[#061224]/10" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="h-80 animate-pulse rounded-2xl border border-[#E6E2DA] bg-white" />
        <div className="h-80 animate-pulse rounded-2xl border border-[#E6E2DA] bg-white" />
      </div>
    </div>
  );
}

function Overview({
  data,
  onLoading,
}: {
  data: PartnerDashboardData;
  onLoading: (value: boolean) => void;
}) {
  const id = data.selectedProperty?.id;
  const isOwner = data.selectedProperty?.role === "owner";
  const reviews = useOwnerSetupReviews(id, isOwner);
  const showSetup = useSearchParams().get("setup") === "1";
  const query = useQuery({
    queryKey: ["partner", id, "pms"],
    enabled: !!id,
    queryFn: ({ signal }) =>
      apiFetch<PmsStatus>(`/api/partner/properties/${id}/pms`, { signal }),
    refetchInterval: 15000,
  });

  useEffect(() => {
    if (!id) {
      onLoading(false);
      return;
    }
    if (query.isError || (query.data && isOwner && (reviews.data || reviews.isError)) || query.data?.marketplace.firstActivationPending) {
      onLoading(false);
    }
  }, [
    id,
    query.isError,
    query.data?.marketplace.firstActivationPending,
    query.data,
    isOwner,
    reviews.data,
    reviews.isError,
    onLoading,
  ]);

  if (!id) return null;
  if (query.isPending) return <LaunchpadSkeleton />;
  if (query.isError) {
    return (
      <div
        role="alert"
        className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800"
      >
        <span>Could not load hotel status. {query.error.message}</span>
        <button
          type="button"
          className="rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
          onClick={() => void query.refetch()}
        >
          Retry
        </button>
      </div>
    );
  }
  if (isOwner) {
    if (reviews.isPending) return <LaunchpadSkeleton />;
    if (reviews.isError || !reviews.data) return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Could not load hotel setup. <button className="font-bold underline" onClick={() => void reviews.refetch()}>Try again</button></div>;
    const checks = query.data.marketplace.checks ?? [];
    const complete = query.data.marketplace.bookable && query.data.marketplace.approvalStatus === "approved" && checks.length > 0 && checks.every(check => check.complete) && reviews.data.gst.reviewed && reviews.data.terms.reviewed;
    if (showSetup || !complete) return <OwnerSetupChecklist key={id} propertyId={id} propertyName={data.selectedProperty?.name ?? "Your hotel"} status={query.data} reviews={reviews.data} />;
  }
  if (query.data.marketplace.firstActivationPending) {
    return (
      <FirstActivation
        key={id}
        status={query.data}
        selectedProperty={data.selectedProperty}
      />
    );
  }
  return (
    <>
      <MarketplaceAvailability propertyId={id} />
      <PartnerOverviewView
        key={id}
        selectedProperty={data.selectedProperty}
        propertyName={data.selectedProperty?.name ?? "Selected property"}
        businessName={data.businessName ?? "Partner"}
        isLive={data.counts.isLive}
        health={data.counts.health}
        reportingDate={data.reportingDate}
        onInitialLoadingChange={onLoading}
      />
    </>
  );
}

export function PartnerOverviewPage() {
  const [overviewLoading, setOverviewLoading] = useState(true);
  return (
    <PartnerShell contentLoading={overviewLoading}>
      {(data) => <Overview data={data} onLoading={setOverviewLoading} />}
    </PartnerShell>
  );
}
