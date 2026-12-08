"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BedDouble,
  CheckCircle2,
  Clock3,
  Eye,
  ImageIcon,
  Loader2,
  MapPin,
  RefreshCw,
  Upload,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { formatPaise } from "@/lib/currency";
import { legacyPropertyAmenityOptions, propertyAmenityName } from "@/lib/amenities/catalog";
import type { PmsStatus } from "./pms-settings-page";
import type { Property } from "./types";
import { usePropertyListing, usePrivatePhotoPreviews } from "./use-property-listing";

type MarketplaceCheck = NonNullable<
  PmsStatus["marketplace"]["checks"]
>[number];

const PROPERTY_TYPE_LABELS: Record<string, string> = {
  hotel: "Hotel",
  apartment: "Apartment",
  villa: "Villa",
  resort: "Resort",
  hostel: "Hostel",
  guest_house: "Guest House",
  homestay: "Homestay",
  other: "Property",
};

function formatTime12h(time24?: string | null): string {
  if (!time24) return "";
  const [hStr, mStr] = time24.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return time24;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${mStr ?? "00"} ${period}`;
}

function resolveTaskHref(check: MarketplaceCheck, propertyId: string): string {
  const params = new URLSearchParams({ propertyId });
  if (check.id.startsWith("photo:")) {
    params.set("section", "photos");
  } else if (check.href === "/partner/listing") {
    params.set("section", "basicInfo");
  }
  return `${check.href}?${params.toString()}`;
}

export function FirstActivation({
  status,
  selectedProperty,
}: {
  status: PmsStatus;
  selectedProperty?: Property;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const marketplace = status.marketplace;
  const propertyId = status.propertyId ?? "";
  const canManageListing = (status.permissions ?? []).includes("listing.manage");

  // Load rich listing preview data when user has listing.manage permission
  const listing = usePropertyListing(
    canManageListing && propertyId ? propertyId : undefined,
    "listing",
  );

  const approved = marketplace.approvalStatus === "approved";
  const checks = (marketplace.checks ?? []).filter(check => approved || check.id !== "rates");
  const own = checks.filter((check) => !check.id.startsWith("photo:"));
  const photos = checks.filter((check) => check.id.startsWith("photo:"));
  const preliminary = listing.property?.reviewStage === "preliminary" && marketplace.approvalStatus === "pending";
  const needsChanges = ["changes_requested", "rejected"].includes(
    marketplace.approvalStatus ?? "",
  );
  const completed =
    checks.filter((check) => check.complete).length + Number(approved);
  const total = checks.length + 1;
  const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;

  const ownCompleted = own.filter((c) => c.complete).length;
  const photosCompleted = photos.filter((c) => c.complete).length;
  const firstIncompleteOwn = own.find((c) => !c.complete);

  const listingHref = `/partner/listing?${new URLSearchParams({ propertyId })}`;
  const photosHref = `/partner/listing?${new URLSearchParams({
    propertyId,
    section: "photos",
  })}`;
  const roomsHref = `/partner/rooms?${new URLSearchParams({ propertyId })}`;

  const previewProperty = listing.property ?? selectedProperty;
  const coverMedia = useMemo(
    () =>
      listing.photos.find((p) => p.isCover) ??
      listing.photos.find((p) => p.category === "exterior") ??
      listing.photos[0] ??
      null,
    [listing.photos],
  );
  const previewUrls = usePrivatePhotoPreviews(
    propertyId || undefined,
    coverMedia ? [coverMedia] : [],
  );
  const coverImageUrl =
    coverMedia?.imageUrl ||
    (coverMedia ? previewUrls[coverMedia.id] : null) ||
    selectedProperty?.coverImageUrl ||
    null;

  const previewCity = [
    previewProperty?.address?.city,
    previewProperty?.address?.state,
  ]
    .filter(Boolean)
    .join(", ");
  const previewType =
    PROPERTY_TYPE_LABELS[previewProperty?.propertyType ?? "hotel"] ?? "Hotel";
  const propertyAmenityOptions = listing.data?.propertyAmenityOptions?.length ? listing.data.propertyAmenityOptions : legacyPropertyAmenityOptions();
  const previewAmenities = listing.property?.amenityIds?.slice(0, 4) ?? [];
  const activeRoomsCount = (listing.data?.roomTypes ?? []).filter(
    (r) => r.status === "active",
  ).length;
  const startingPrice = listing.startingPricePaise;

  async function activate() {
    setBusy(true);
    setError("");
    try {
      const updated = await apiFetch<PmsStatus>(
        `/api/partner/properties/${status.propertyId}/pms`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "marketplace", paused: false }),
        },
      );
      client.setQueryData(["partner", status.propertyId, "pms"], updated);
      await client.invalidateQueries({ queryKey: ["partner"] });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not activate bookings. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const heroTitle = marketplace.canActivate
    ? "Your hotel is ready to go live"
    : needsChanges
      ? "Updates needed before going live"
      : "Get your hotel ready";

  const heroSubtitle = marketplace.canActivate
    ? "All mandatory setup and Helpkey checks are complete. Activate bookings when you are ready."
    : needsChanges
      ? marketplace.rejectionReason ||
        "Review the requested updates and resubmit your listing."
      : preliminary ? "Complete your listing, then submit it for final review." : "Complete your mandatory setup below while Helpkey reviews your listing.";

  const statusBadge = approved ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5" />
      {marketplace.canActivate ? "Ready to go live" : "Approved"}
    </span>
  ) : needsChanges ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-bold text-rose-700">
      <AlertTriangle className="h-3.5 w-3.5" />
      Action needed
    </span>
  ) : marketplace.approvalStatus === "pending" ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800">
      <Clock3 className="h-3.5 w-3.5" />
      {preliminary ? "Setup in progress" : "Waiting for review"}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
      Setup in progress
    </span>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      {/* Top Progress Card (High-contrast light card with navy/gold accent) */}
      <section
        aria-label="Setup progress"
        className="overflow-hidden rounded-2xl border border-[#E6E2DA] bg-white shadow-2xs"
      >
        <div className="h-1.5 w-full bg-[#061224]">
          <div
            className={`h-full transition-all duration-300 ${
              progressPct === 100 ? "bg-emerald-500" : "bg-[#C89B3C]"
            }`}
            style={{ width: `${Math.max(4, progressPct)}%` }}
          />
        </div>

        <div className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-[#9a6b18]">
                  {status.propertyName || "Your property"}
                </p>
                {statusBadge}
              </div>
              <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[#061224] sm:text-3xl">
                {heroTitle}
              </h1>
              <p className="mt-1 text-sm text-slate-600">{heroSubtitle}</p>
            </div>

            {status.role === "owner" ? (
              marketplace.canActivate ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void activate()}
                  className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#061224] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0d2240] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C89B3C] disabled:cursor-wait disabled:opacity-70 sm:w-auto"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-[#FED88B]" />
                      <span>Activating…</span>
                    </>
                  ) : (
                    <>
                      <span>Activate bookings</span>
                      <ArrowRight className="h-4 w-4 text-[#FED88B]" />
                    </>
                  )}
                </button>
              ) : firstIncompleteOwn &&
                (status.permissions ?? []).includes(
                  firstIncompleteOwn.permission,
                ) ? (
                <Link
                  href={resolveTaskHref(firstIncompleteOwn, propertyId)}
                  className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#061224] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0d2240] sm:w-auto"
                >
                  <span>Continue setup</span>
                  <ArrowRight className="h-4 w-4 text-[#FED88B]" />
                </Link>
              ) : null
            ) : (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700">
                Only the owner can activate bookings.
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-4 text-xs font-semibold sm:text-sm">
              <span className="text-slate-700">Setup progress</span>
              <span aria-live="polite" className="font-bold text-[#9a6b18]">
                {completed} of {total} complete ({progressPct}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Setup progress"
              aria-valuenow={completed}
              aria-valuemin={0}
              aria-valuemax={total}
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  progressPct === 100 ? "bg-emerald-600" : "bg-[#C89B3C]"
                }`}
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>
          </div>

          {marketplace.activationBlock ? (
            <p
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 sm:text-sm"
            >
              {marketplace.activationBlock}
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 sm:text-sm"
            >
              {error}
            </p>
          ) : null}
        </div>
      </section>

      {/* Main Two-Column Grid: Left = Mandatory Setup & Review, Right = Live Guest Preview */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Left Column: Mandatory Tasks */}
        <div className="min-w-0 space-y-5">
          {/* Your Setup */}
          <section className="rounded-2xl border border-[#E6E2DA] bg-white p-5 shadow-2xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <h2 className="text-base font-bold text-[#061224] sm:text-lg">
                Your setup
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  ownCompleted === own.length
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-800"
                }`}
              >
                {ownCompleted} of {own.length} complete
              </span>
            </div>

            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {own.map((check) => {
                const allowed = (status.permissions ?? []).includes(
                  check.permission,
                );
                const href = resolveTaskHref(check, propertyId);

                return (
                  <li
                    key={check.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {check.complete ? (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                      ) : (
                        <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#061224]">
                          {check.label}
                        </p>
                        <p
                          className={`text-xs font-medium ${
                            check.complete
                              ? "text-emerald-700"
                              : "text-amber-700"
                          }`}
                        >
                          {check.complete ? "Complete" : "Required"}
                        </p>
                      </div>
                    </div>

                    {allowed ? (
                      <Link
                        href={href}
                        className={`inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl px-3.5 text-xs font-bold transition ${
                          check.complete
                            ? "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            : "bg-[#061224] text-white hover:bg-[#0d2240]"
                        }`}
                      >
                        <span>{check.complete ? "Review" : "Set up"}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                        <span className="sr-only"> {check.label}</span>
                      </Link>
                    ) : (
                      <span className="text-xs text-slate-500">
                        Ask the owner for help
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Helpkey Review */}
          <section className="rounded-2xl border border-[#E6E2DA] bg-white p-5 shadow-2xs sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <h2 className="text-base font-bold text-[#061224] sm:text-lg">
                Helpkey review
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  approved
                    ? "bg-emerald-50 text-emerald-700"
                    : needsChanges
                      ? "bg-rose-50 text-rose-700"
                      : "bg-amber-50 text-amber-800"
                }`}
              >
                {approved
                  ? "Approved"
                  : needsChanges
                    ? "Changes requested"
                    : preliminary ? "Setup incomplete" : marketplace.approvalStatus === "pending"
                      ? "Waiting for review"
                      : "Not submitted"}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-100 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                {approved ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                ) : needsChanges ? (
                  <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />
                ) : (
                  <Clock3 className="h-5 w-5 shrink-0 text-amber-600" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#061224]">
                    Listing approval
                  </p>
                  <p className="text-xs text-slate-500">
                    {approved
                      ? "Approved"
                      : needsChanges
                        ? marketplace.rejectionReason ||
                          "Review your listing and resubmit it."
                        : preliminary ? "Complete your listing and submit it for final review" : marketplace.approvalStatus === "pending"
                          ? "Waiting for Helpkey review"
                          : "Submit your listing for Helpkey review"}
                  </p>
                </div>
              </div>

              {canManageListing ? (
                <Link
                  href={listingHref}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  <span>Review listing</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-2 pb-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Required photos
                </p>
                <span className="text-xs font-semibold text-slate-500">
                  {photosCompleted} of {photos.length} approved
                </span>
              </div>

              <ul className="divide-y divide-slate-100">
                {photos.map((check) => {
                  const allowed = (status.permissions ?? []).includes(
                    check.permission,
                  );
                  const isPending = check.reviewStatus === "pending";

                  return (
                    <li
                      key={check.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {check.complete ? (
                          <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-600" />
                        ) : isPending ? (
                          <Clock3 className="h-4.5 w-4.5 shrink-0 text-amber-600" />
                        ) : (
                          <Upload className="h-4.5 w-4.5 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#061224]">
                            {check.label}
                          </p>
                          <p className="text-xs text-slate-500">
                            {check.complete
                              ? "Approved"
                              : isPending
                                ? "Waiting for photo review"
                                : "Upload photo"}
                          </p>
                        </div>
                      </div>

                      {allowed ? (
                        <Link
                          href={photosHref}
                          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                        >
                          <span>
                            {check.complete || isPending ? "View" : "Upload"}
                          </span>
                          <span className="sr-only"> {check.label}</span>
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        </div>

        {/* Right Column: Visual Guest Listing Preview */}
        <aside className="lg:sticky lg:top-6">
          <section
            aria-label="Guest listing preview"
            className="overflow-hidden rounded-2xl border border-[#E6E2DA] bg-white shadow-2xs"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-[#FCFBF8] px-4 py-3">
              <span className="flex items-center gap-1.5 text-xs font-bold text-[#061224]">
                <Eye className="h-4 w-4 text-[#C89B3C]" />
                Guest listing preview
              </span>
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                {marketplace.canActivate ? "Ready to publish" : "Not live yet"}
              </span>
            </div>

            {/* Cover Photo */}
            <div className="relative aspect-[16/10] w-full bg-slate-100">
              {coverImageUrl && failedUrl !== coverImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={coverImageUrl}
                  src={coverImageUrl}
                  alt={status.propertyName || "Property cover"}
                  onError={() => setFailedUrl(coverImageUrl)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-1.5 bg-[#F8F6F1] p-4 text-center">
                  <ImageIcon className="h-7 w-7 text-slate-300" />
                  <p className="text-xs font-semibold text-slate-500">
                    No cover photo yet
                  </p>
                  {canManageListing ? (
                    <Link
                      href={photosHref}
                      className="text-xs font-bold text-[#9a6b18] underline"
                    >
                      Add cover photo
                    </Link>
                  ) : null}
                </div>
              )}

              <span className="absolute left-3 top-3 rounded-lg bg-[#061224]/85 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xs">
                {previewType}
              </span>
            </div>

            {/* Listing Card Body */}
            <div className="space-y-4 p-4 sm:p-5">
              <div>
                <h3 className="text-base font-bold text-[#061224]">
                  {previewProperty?.name || status.propertyName || "Your hotel"}
                </h3>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C89B3C]" />
                  <span className="truncate">
                    {previewCity || "India"}
                  </span>
                </p>
              </div>

              {listing.property?.description ? (
                <p className="line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {listing.property.description}
                </p>
              ) : null}

              {/* Check-in / Check-out & Rooms snapshot */}
              <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-100 bg-[#FCFBF8] p-3 text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Check-in / out
                  </p>
                  <p className="mt-0.5 font-semibold text-[#061224]">
                    {listing.property?.checkInTime
                      ? `${formatTime12h(listing.property.checkInTime)} · ${formatTime12h(listing.property.checkOutTime || "11:00")}`
                      : "2:00 PM · 11:00 AM"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Rooms ready
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 font-semibold text-[#061224]">
                    <BedDouble className="h-3.5 w-3.5 text-[#C89B3C]" />
                    <span>
                      {activeRoomsCount > 0
                        ? `${activeRoomsCount} room type${activeRoomsCount === 1 ? "" : "s"}`
                        : "None added"}
                    </span>
                  </p>
                </div>
              </div>

              {previewAmenities.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {previewAmenities.map((amenity) => (
                    <span
                      key={amenity}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                    >
                      {propertyAmenityName(amenity, propertyAmenityOptions, listing.data?.amenityLabels)}
                    </span>
                  ))}
                  {(listing.property?.amenityIds?.length ?? 0) > 4 ? (
                    <span className="rounded-lg bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                      +{(listing.property?.amenityIds?.length ?? 0) - 4} more
                    </span>
                  ) : null}
                </div>
              ) : null}

              {/* Starting Price Strip */}
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Starting rate
                  </p>
                  {startingPrice !== null ? (
                    <p className="text-base font-extrabold text-[#061224]">
                      {formatPaise(startingPrice)}{" "}
                      <span className="text-xs font-medium text-slate-500">
                        / night
                      </span>
                    </p>
                  ) : (
                    <p className="text-xs font-semibold text-amber-700">
                      {approved ? "Add rooms & rates" : "Pricing available after approval"}
                    </p>
                  )}
                </div>

                {approved && startingPrice === null &&
                (status.permissions ?? []).includes("rooms.manage") ? (
                  <Link
                    href={roomsHref}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-[#061224] px-3 text-xs font-bold text-white transition hover:bg-[#0d2240]"
                  >
                    <span>Add rates</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                ) : canManageListing ? (
                  <Link
                    href={listingHref}
                    className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#061224] transition hover:bg-slate-50"
                  >
                    <span>Edit listing</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </div>

              <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[#C89B3C]" />
                <span>
                  This preview updates as you complete your listing.
                </span>
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
