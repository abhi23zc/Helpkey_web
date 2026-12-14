"use client";

import Link from "next/link";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Clock,
  Columns2,
  Heart,
  MapPin,
  Share2,
  ShieldCheck,
  Star,
} from "lucide-react";
import { BookingCard } from "@/components/hotel/booking-card";
import { Gallery } from "@/components/hotel/hotel-gallery";
import { HotelLocation } from "@/components/hotel/hotel-location";
import { HotelOverview, HotelPolicies } from "@/components/hotel/hotel-overview";
import { Reviews } from "@/components/hotel/hotel-reviews";
import { RoomCard } from "@/components/hotel/room-card";
import { useHotelStay } from "@/components/hotel/use-hotel-stay";
import { SiteFooter } from "@/components/shared/site-footer";
import { SiteHeader } from "@/components/shared/site-header";
import { useSavedHotels } from "@/components/wishlist/use-saved-hotels";
import { ApiClientError, apiFetch } from "@/lib/api/client";
import { accommodationAmenityCodes } from "@/lib/customer/amenities";
import type { CatalogDetailProperty } from "@/lib/customer/catalog";
import {
  availabilityRemaining,
  rememberAvailability,
  type Availability,
} from "@/lib/customer/hotel-availability";
import { cancellationLabel, formatMoney } from "@/lib/customer/offer";
import { availabilityParams, normalizedStay } from "@/lib/customer/stay-search";
import { queryKeys } from "@/lib/query/keys";

const LoginModal = lazy(() =>
  import("@/components/auth/login-modal").then((module) => ({
    default: module.LoginModal,
  })),
);
const CompareRoomsDialog = lazy(() =>
  import("@/components/hotel/compare-rooms-dialog").then((module) => ({
    default: module.CompareRoomsDialog,
  })),
);

type Property = CatalogDetailProperty;

const formatHours = (minutes: number) =>
  `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}`;

const SECTION_TABS = [
  { id: "overview", label: "Overview" },
  { id: "rooms", label: "Rooms" },
  { id: "location", label: "Location" },
  { id: "policies", label: "Policies" },
  { id: "reviews", label: "Reviews" },
];

export function LiveHotelDetail({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const propertyQuery = useQuery({
    queryKey: queryKeys.property(slug),
    queryFn: ({ signal }) =>
      apiFetch<{ property: Property }>(
        `/api/properties/${encodeURIComponent(slug)}`,
        { signal },
      ),
    staleTime: 60_000,
  });
  const controller = useHotelStay(
    propertyQuery.data?.property.timezone ?? "Asia/Kolkata",
  );
  const { stay } = controller;
  const queryClient = useQueryClient();
  const availability = useMemo(
    () => availabilityParams(controller.requested),
    [controller.requested],
  );
  const roomsQuery = useQuery({
    queryKey: queryKeys.bookable(slug, Object.fromEntries(availability)),
    queryFn: async ({ signal }) => {
      const started = performance.now();
      const response = await apiFetch<Availability>(
        `/api/properties/${encodeURIComponent(slug)}/bookable?${availability}`,
        { signal },
      );
      return rememberAvailability(response, performance.now() - started);
    },
    enabled:
      controller.requested !== null && stay !== null && !controller.pending,
    structuralSharing: false,
    staleTime: (query) =>
      query.state.data
        ? Math.max(
            0,
            availabilityRemaining(query.state.data) +
              Date.now() -
              query.state.dataUpdatedAt,
          )
        : 0,
    placeholderData: keepPreviousData,
    retry: (count, error) =>
      error instanceof ApiClientError &&
      error.code === "SEARCH_CHANGED" &&
      count < 1,
    retryDelay: 0,
  });

  const [retainedRooms, setRetainedRooms] = useState<Availability>();
  useEffect(() => {
    if (roomsQuery.data && !roomsQuery.isPlaceholderData) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRetainedRooms(roomsQuery.data);
    }
  }, [roomsQuery.data, roomsQuery.isPlaceholderData]);
  const displayedRooms = roomsQuery.data ?? retainedRooms;

  const [expiredResult, setExpiredResult] = useState<Availability>();
  const expired =
    !!roomsQuery.data &&
    (expiredResult === roomsQuery.data ||
      availabilityRemaining(roomsQuery.data) <= 0);
  const refreshRooms = useCallback(() => {
    if (!controller.pending && stay && !roomsQuery.isFetching)
      void roomsQuery.refetch();
  }, [controller.pending, stay, roomsQuery]);

  useEffect(() => {
    const result = roomsQuery.data;
    if (!result || roomsQuery.isPlaceholderData) return;
    const timer = setTimeout(
      () => setExpiredResult(result),
      availabilityRemaining(result),
    );
    return () => clearTimeout(timer);
  }, [roomsQuery.data, roomsQuery.isPlaceholderData]);

  useEffect(() => {
    const refreshOnReturn = () => {
      if (
        document.visibilityState === "visible" &&
        availabilityRemaining(roomsQuery.data) <= 0
      )
        refreshRooms();
    };
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () =>
      document.removeEventListener("visibilitychange", refreshOnReturn);
  }, [roomsQuery.data, refreshRooms]);

  useEffect(() => {
    if (controller.pending || !stay)
      void queryClient.cancelQueries({
        queryKey: queryKeys.bookable(slug, Object.fromEntries(availability)),
      });
  }, [controller.pending, stay, queryClient, slug, availability]);

  const checking =
    !!stay &&
    (controller.pending ||
      roomsQuery.isFetching ||
      roomsQuery.isPlaceholderData);
  const pricesUnavailable = checking || !stay || roomsQuery.isError;
  const offersCurrent =
    !!stay && !checking && !roomsQuery.isError && !!roomsQuery.data && !expired;

  const [shareMessage, setShareMessage] = useState("");
  useEffect(() => {
    if (!shareMessage) return;
    const timer = window.setTimeout(() => setShareMessage(""), 3000);
    return () => window.clearTimeout(timer);
  }, [shareMessage]);

  const share = async () => {
    const url = new URL(
      `/hotels/${encodeURIComponent(slug)}`,
      window.location.origin,
    ).href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: propertyQuery.data?.property.name,
          url,
        });
        setShareMessage("Hotel shared.");
      } else {
        await navigator.clipboard.writeText(url);
        setShareMessage("Hotel link copied.");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setShareMessage("Hotel link copied.");
      } catch {
        setShareMessage(
          "Unable to share this hotel. Copy the page address to share it.",
        );
      }
    }
  };

  const property = propertyQuery.data?.property ?? null;
  const rooms = displayedRooms?.rooms ?? [];
  const roomsLoading = roomsQuery.isLoading;
  const error = propertyQuery.error;
  const stayKey = JSON.stringify(normalizedStay(stay));
  const [selection, setSelection] = useState<{
    stayKey: string;
    choice: string;
    signature: string;
  } | null>(null);
  const selectedChoice = selection?.stayKey === stayKey ? selection.choice : "";
  const acceptedOffer =
    selection?.stayKey === stayKey ? selection.signature : "";

  const signature = (choice: string) => {
    const [roomId, rateId] = choice.split(":");
    const rate = rooms
      .find((room) => room.id === roomId)
      ?.rates.find((rate) => rate.id === rateId);
    return rate
      ? JSON.stringify([
          choice,
          rate.totalPaise,
          rate.payableNowPaise,
          rate.balanceDuePaise,
          rate.paymentMode,
          rate.startAt,
          rate.endAt,
          rate.cancellationTerms,
          rate.cancellation,
          rate.breakfastIncluded,
        ])
      : "";
  };

  const setSelectedChoice = (choice: string) => {
    if (pricesUnavailable) return;
    // The timer may not have rendered yet when an offer is clicked.
    if (availabilityRemaining(roomsQuery.data) <= 0) {
      refreshRooms();
      return;
    }
    setSelection({ stayKey, choice, signature: signature(choice) });
    const [roomId, rateId] = choice.split(":");
    const rate = rooms
      .find((room) => room.id === roomId)
      ?.rates.find((rate) => rate.id === rateId);
    const params = new URLSearchParams(searchParams.toString());
    params.set("roomTypeId", roomId);
    params.set("ratePlanId", rateId);
    params.delete("room");
    params.delete("rate");
    if (rate?.totalPaise != null)
      params.set("searchTotalPaise", String(rate.totalPaise));
    else params.delete("searchTotalPaise");
    window.history.replaceState(
      null,
      "",
      `/hotels/${encodeURIComponent(slug)}?${params}`,
    );
  };

  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const favorites = useSavedHotels(property ? [property.id] : [], () =>
    setIsLoginOpen(true),
  );
  const saved = !!property && favorites.savedIds.has(property.id);

  useEffect(() => {
    if (searchParams.get("reserve") !== "1") return;
    document
      .getElementById("reserve")
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [searchParams]);

  const linkedRoom = searchParams.get("roomTypeId") ?? searchParams.get("room");
  const linkedRateId =
    searchParams.get("ratePlanId") ?? searchParams.get("rate");
  const linkedMode = linkedRateId
    ? displayedRooms?.ratePlanModes?.[linkedRateId]
    : undefined;
  const linkedChoice =
    linkedRoom &&
    linkedRateId &&
    (!linkedMode || linkedMode === (stay?.bookingMode ?? "overnight"))
      ? `${linkedRoom}:${linkedRateId}`
      : "";
  const preferredChoice = selectedChoice || linkedChoice;
  const linkedRate = rooms
    .flatMap((room) => room.rates.map((rate) => ({ room, rate })))
    .find(({ room, rate }) => `${room.id}:${rate.id}` === linkedChoice)?.rate;
  const effectiveSelectedChoice = rooms.some((room) =>
    room.rates.some((rate) => `${room.id}:${rate.id}` === preferredChoice),
  )
    ? preferredChoice
    : "";
  const offerChanged =
    !!preferredChoice &&
    offersCurrent &&
    roomsQuery.isSuccess &&
    (!effectiveSelectedChoice ||
      (acceptedOffer
        ? acceptedOffer !== signature(preferredChoice)
        : !!linkedChoice &&
          (!linkedRate ||
            (searchParams.has("searchTotalPaise") &&
              linkedRate.totalPaise !==
                Number(searchParams.get("searchTotalPaise"))))));

  const linkedSignature = signature(linkedChoice);
  useEffect(() => {
    if (!offersCurrent || offerChanged || !linkedChoice || !linkedRate || selection?.stayKey === stayKey) return;
    // Capture the initially displayed linked offer so later refreshes compare
    // its terms as well as the price provided in the search URL.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelection({ stayKey, choice: linkedChoice, signature: linkedSignature });
  }, [offersCurrent, offerChanged, linkedChoice, linkedRate, selection?.stayKey, stayKey, linkedSignature]);


  if (error) {
    return (
      <div className="flex min-h-screen flex-col bg-[var(--hk-ivory)] text-[var(--hk-ink)]">
        <SiteHeader
          showAudienceToggle={false}
          onLoginClick={() => setIsLoginOpen(true)}
        />
        <main className="mx-auto flex max-w-3xl flex-1 flex-col items-center justify-center p-12 text-center">
          <h1 className="text-2xl font-bold text-[var(--hk-navy)]">
            {error instanceof ApiClientError && error.status === 404
              ? "Property unavailable"
              : "Unable to load this property"}
          </h1>
          <p className="mt-3 text-[var(--hk-muted)]">
            {error instanceof ApiClientError && error.status === 404
              ? "This stay is not currently available to book."
              : "There was a temporary problem loading this stay."}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void propertyQuery.refetch()}
              className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-[var(--hk-navy)] hover:bg-slate-50"
            >
              Try again
            </button>
            <Link
              href="/search"
              className="rounded-lg bg-[var(--hk-navy-strong)] px-5 py-3 text-sm font-bold text-white"
            >
              Browse stays
            </Link>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (!property) {
    return (
      <main
        className="min-h-screen bg-[var(--hk-ivory)] px-4 py-8 sm:px-6 lg:px-10"
        aria-label="Loading property"
      >
        <div className="mx-auto max-w-[1280px] animate-pulse space-y-6">
          <div className="h-4 w-48 rounded bg-slate-200" />
          <div className="h-12 w-2/5 rounded bg-slate-200" />
          <div className="grid gap-3 [grid-auto-rows:130px] sm:grid-cols-4 lg:[grid-auto-rows:175px]">
            <div className="col-span-2 row-span-2 rounded-2xl bg-slate-200" />
            <div className="rounded-2xl bg-slate-200" />
            <div className="rounded-2xl bg-slate-200" />
          </div>
          <div className="grid gap-8 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <div className="h-8 w-52 rounded bg-slate-200" />
              <div className="h-44 rounded-2xl bg-slate-200" />
            </div>
            <div className="h-96 rounded-2xl bg-slate-200" />
          </div>
        </div>
      </main>
    );
  }

  const rating = property.ratingAverage;

  const reviewCount = property.ratingCount;
  const location = `${property.city}${property.state ? `, ${property.state}` : ""}`;
  const chosenItem = rooms
    .flatMap((room) =>
      room.rates.map((rate) => ({
        choice: `${room.id}:${rate.id}`,
        room,
        rate,
      })),
    )
    .find((item) => item.choice === effectiveSelectedChoice);
  const chosenRate = chosenItem?.rate;
  const mobilePrice = stay?.checkIn
    ? chosenRate?.totalPaise != null && !offerChanged
      ? `${formatMoney(chosenRate.totalPaise, property.currency)} total`
      : "Choose a room to see total"
    : `From ${formatMoney(property.minimumPricePaise, property.currency)} per night`;

  return (
    <div className="min-h-screen bg-[var(--hk-ivory)] text-[var(--hk-ink)]">
      <SiteHeader
        availableStayTypes={property.bookingModes.map((mode) =>
          mode === "hourly" ? "dayuse" : "overnight",
        )}
        onLoginClick={() => setIsLoginOpen(true)}
        stayType={
          controller.draft.bookingMode === "hourly" ? "dayuse" : "overnight"
        }
        onStayTypeChange={(mode) =>
          controller.switchMode(mode === "dayuse" ? "hourly" : "overnight")
        }
      />

      {/* Floating status notifications */}
      <div className="pointer-events-none fixed right-6 top-20 z-50 flex flex-col gap-2">
        {shareMessage && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-center gap-2.5 rounded-full bg-[var(--hk-navy)] px-4 py-2.5 text-xs font-semibold text-white shadow-xl animate-in fade-in slide-in-from-top-2 duration-200"
          >
            <Check className="h-4 w-4 text-[var(--hk-gold-light)]" />
            <span>{shareMessage}</span>
          </div>
        )}
        {checking && rooms.length > 0 && (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-medium text-[var(--hk-navy)] shadow-lg backdrop-blur-md animate-in fade-in duration-200"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--hk-gold)]" />
            <span>Updating availability…</span>
          </div>
        )}
      </div>

      <main className="mx-auto max-w-[1280px] px-4 py-7 pb-28 sm:px-6 lg:px-10 lg:pb-12">
        {!stay && (
          <p role="alert" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm">
            Check your dates and guest counts, then apply a valid stay below.
          </p>
        )}
        {favorites.error && (
          <p
            role="alert"
            className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {favorites.error}
          </p>
        )}
        {offerChanged && (
          <p
            role="status"
            className="mb-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-900"
          >
            The room or price from your search has changed. Review the current
            room options and price before continuing.
          </p>
        )}
        {roomsQuery.error && (
          <p
            role="alert"
            className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800"
          >
            {roomsQuery.error instanceof ApiClientError &&
            roomsQuery.error.status === 404
              ? "This property is no longer available."
              : roomsQuery.error instanceof ApiClientError &&
                  roomsQuery.error.status === 422
                ? "Check your dates and guest counts."
                : "Unable to update rooms right now."}{" "}
            <button
              type="button"
              onClick={() => void roomsQuery.refetch()}
              className="underline"
            >
              Try again
            </button>
          </p>
        )}

        <nav
          aria-label="Breadcrumb"
          className="mb-5 flex flex-wrap items-center gap-2 text-xs text-[var(--hk-muted)]"
        >
          <Link
            href="/"
            className="transition-colors hover:text-[var(--hk-navy)]"
          >
            Home
          </Link>
          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
          <Link
            href={`/search${searchParams.toString() ? `?${searchParams}` : ""}`}
            className="transition-colors hover:text-[var(--hk-navy)]"
          >
            Search results
          </Link>
          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
          <Link
            href={`/search?destination=${encodeURIComponent(property.city)}`}
            className="transition-colors hover:text-[var(--hk-navy)]"
          >
            {property.city}
          </Link>
          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
          <span className="max-w-xs truncate font-semibold text-[var(--hk-navy)]">
            {property.name}
          </span>
        </nav>

        <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--hk-surface-soft)] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[var(--hk-navy)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--hk-navy)]" />
                Verified Stay
              </span>
              {property.propertyType && (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-slate-700">
                  {property.propertyType}
                </span>
              )}
              {property.bookingModes?.includes("hourly") && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  <Clock className="h-3 w-3" />
                  Hourly Stays Available
                </span>
              )}
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-[var(--hk-navy)] sm:text-4xl lg:text-5xl">
              {property.name}
            </h1>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <a
                href="#location"
                className="flex items-center gap-1 text-[var(--hk-muted)] underline-offset-2 transition hover:text-[var(--hk-navy)] hover:underline"
              >
                <MapPin className="h-4 w-4 shrink-0 text-[var(--hk-navy)]" />
                <span>{location}</span>
              </a>
              <span className="text-slate-300">•</span>
              {reviewCount > 0 && rating > 0 ? (
                <a
                  href="#reviews"
                  className="inline-flex items-center gap-1.5 font-semibold text-[var(--hk-navy)] transition hover:text-[var(--hk-gold)]"
                >
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--hk-navy)] px-2 py-0.5 text-xs font-bold text-white shadow-2xs">
                    <Star className="h-3 w-3 fill-[var(--hk-gold-light)] text-[var(--hk-gold-light)]" />
                    {rating.toFixed(1)}
                  </span>
                  <span className="text-[var(--hk-muted)] underline-offset-2 hover:underline">
                    ({reviewCount} {reviewCount === 1 ? "review" : "reviews"})
                  </span>
                </a>
              ) : (
                <a
                  href="#reviews"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--hk-muted)] hover:text-[var(--hk-navy)]"
                >
                  <Star className="h-3.5 w-3.5 text-slate-300" />
                  No reviews yet
                </a>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 self-start md:self-end">
            <button
              type="button"
              onClick={() => void share()}
              className="group flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[var(--hk-navy)] shadow-xs transition-all hover:border-[var(--hk-navy)] hover:bg-slate-50 active:scale-[0.98]"
            >
              <Share2 className="h-4 w-4 transition-transform group-hover:scale-110" />
              <span>Share</span>
            </button>
            <button
              type="button"
              onClick={() => property && favorites.toggle(property.id)}
              disabled={favorites.busy}
              aria-pressed={saved}
              className={`group flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold shadow-xs transition-all active:scale-[0.98] ${
                saved
                  ? "border-amber-300 bg-amber-50/70 text-amber-900"
                  : "border-slate-200 bg-white text-[var(--hk-navy)] hover:border-[var(--hk-navy)] hover:bg-slate-50"
              }`}
            >
              <Heart
                className={`h-4 w-4 transition-transform group-hover:scale-110 ${
                  saved
                    ? "fill-[var(--hk-gold-strong)] text-[var(--hk-gold-strong)]"
                    : ""
                }`}
              />
              <span>{saved ? "Saved" : "Save"}</span>
            </button>
          </div>
        </div>

        <Gallery property={property} />

        {/* Section Jump Tabs */}
        <nav
          aria-label="Property sections"
          className="no-scrollbar sticky top-[73px] z-30 -mx-4 mt-6 flex items-center gap-1 overflow-x-auto border-b border-slate-200/80 bg-[var(--hk-ivory)]/95 px-4 backdrop-blur-md sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          {SECTION_TABS.map((tab) => (
            <a
              key={tab.id}
              href={`#${tab.id}`}
              className="shrink-0 border-b-2 border-transparent px-3.5 py-3 text-xs font-semibold text-slate-600 transition hover:border-[var(--hk-navy)] hover:text-[var(--hk-navy)] sm:text-sm"
            >
              {tab.label}
            </a>
          ))}
        </nav>

        <div className="mt-8 grid gap-10 lg:grid-cols-3">
          <div className="space-y-14 lg:col-span-2">
            <HotelOverview property={property} />

            <section
              id="rooms"
              className="scroll-mt-32"
              aria-busy={checking}
            >
              <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-2xl font-bold text-[var(--hk-navy)]">
                    Available rooms
                  </h2>
                  <span className="text-sm text-[var(--hk-muted)]">
                    {chosenItem
                      ? `${chosenItem.room.name} selected`
                      : "Select a room to continue"}
                  </span>
                </div>
                {!roomsLoading && !roomsQuery.error && rooms.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => setCompareOpen(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-[var(--hk-navy)] shadow-xs transition hover:border-[var(--hk-navy)] hover:bg-slate-50 active:scale-[0.98]"
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    Compare rooms ({rooms.length})
                  </button>
                )}
              </div>

              <div className="mt-6 space-y-5">
                {roomsLoading && (
                  <div
                    className="min-h-48 rounded-xl border border-slate-200 bg-white p-6"
                    role="status"
                  >
                    <p className="text-sm text-[var(--hk-muted)]">
                      Loading available rooms...
                    </p>
                    <div
                      aria-hidden="true"
                      className="mt-4 animate-pulse space-y-4 motion-reduce:animate-none"
                    >
                      <div className="h-7 w-2/3 rounded bg-slate-100" />
                      <div className="h-16 rounded bg-slate-100" />
                    </div>
                  </div>
                )}
                {!roomsLoading && !roomsQuery.error && rooms.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[var(--hk-border-strong)] bg-white p-6 text-sm text-[var(--hk-muted)]">
                    {property.childrenPolicy?.allowed === false &&
                    (stay?.children ?? 0) + (stay?.infants ?? 0) > 0
                      ? "This property does not allow children or infants. Choose another property or update your guests."
                      : "No rooms match this stay and guest count. Try different dates or guests."}
                  </div>
                )}
                {rooms.map((room) => {
                  const preferredRate = room.rates.find(
                    (rate) =>
                      `${room.id}:${rate.id}` === effectiveSelectedChoice,
                  );
                  const cheapest =
                    preferredRate ??
                    room.rates.reduce(
                      (min, rate) =>
                        (rate.totalPaise ?? rate.basePricePaise) <
                        (min.totalPaise ?? min.basePricePaise)
                          ? rate
                          : min,
                      room.rates[0],
                    );
                  const choice = `${room.id}:${cheapest.id}`;
                  return (
                    <RoomCard
                      key={room.id}
                      roomId={room.id}
                      title={room.name}
                      description={
                        room.description ||
                        "See room amenities and booking terms below."
                      }
                      tags={
                        [
                          room.roomSizeSqFt
                            ? `${room.roomSizeSqFt} sq ft`
                            : null,
                          ...(room.bedConfigurations ?? [])
                            .slice(0, 1)
                            .map(
                              (bed) =>
                                `${bed.count} ${bed.bedType.replaceAll("_", " ")} ${bed.count === 1 ? "bed" : "beds"}`,
                            ),
                          room.maxInfants
                            ? `Up to ${room.maxInfants} ${room.maxInfants === 1 ? "infant" : "infants"}`
                            : null,
                        ].filter(Boolean) as string[]
                      }
                      amenities={accommodationAmenityCodes(room.amenityCodes)}
                      amenityCategories={room.amenityCategories ?? {}}
                      amenityLabels={
                        room.amenityLabels ?? property.amenityLabels ?? {}
                      }
                      customAmenities={room.customAmenities ?? []}
                      customAmenityCategories={
                        room.customAmenityCategories ?? {}
                      }
                      rates={room.rates}
                      selectedChoice={effectiveSelectedChoice}
                      onSelectRate={(rateId) =>
                        setSelectedChoice(`${room.id}:${rateId}`)
                      }
                      price={
                        pricesUnavailable
                          ? null
                          : (cheapest.subtotalPaise ??
                            cheapest.totalPaise ??
                            cheapest.basePricePaise)
                      }
                      feesPaise={
                        pricesUnavailable || cheapest.totalPaise == null
                          ? null
                          : (cheapest.taxPaise ?? 0) +
                            (cheapest.customerFeePaise ?? 0)
                      }
                      checking={checking}
                      disabled={pricesUnavailable}
                      from={!stay?.checkIn}
                      priceLabel={
                        stay?.bookingMode === "hourly"
                          ? `for ${formatHours(stay.durationMinutes ?? 0)}`
                          : stay?.checkIn && cheapest.nights
                            ? `for ${cheapest.nights} ${cheapest.nights === 1 ? "night" : "nights"}`
                            : "per night"
                      }
                      currency={property.currency}
                      timezone={property.timezone ?? "Asia/Kolkata"}
                      image={room.imageUrl}
                      imageSrcSet={room.imageSrcSet}
                      imageWidth={room.imageWidth}
                      imageHeight={room.imageHeight}
                      images={room.images}
                      video={room.video}
                      selected={
                        !offerChanged &&
                        effectiveSelectedChoice.startsWith(`${room.id}:`)
                      }
                      onSelect={() => setSelectedChoice(choice)}
                      cancellation={
                        !pricesUnavailable && cheapest.cancellationTerms
                          ? cancellationLabel(
                              cheapest.cancellationTerms,
                              property.timezone ?? "Asia/Kolkata",
                            )
                          : null
                      }
                      breakfastIncluded={
                        !pricesUnavailable && cheapest.breakfastIncluded === true
                      }
                      guests={room.maxOccupancy}
                      premium={false}
                    />
                  );
                })}
              </div>
            </section>

            <HotelLocation property={property} />
            <HotelPolicies property={property} />
            <Reviews property={property} />
          </div>

          <BookingCard
            offersCurrent={offersCurrent && !offerChanged}
            onRefresh={() => void refreshRooms()}
            property={property}
            rating={rating}
            rooms={rooms}
            hourlyDurations={displayedRooms?.hourlyDurations ?? []}
            selectedChoice={effectiveSelectedChoice}
            onChoiceChange={setSelectedChoice}
            initialStay={controller.draft}
            onStayChange={controller.update}
            onModeChange={controller.switchMode}
            checking={checking}
            expired={expired}
            failed={roomsQuery.isError}
            invalid={!stay}
            canReserve={() =>
              offersCurrent && availabilityRemaining(roomsQuery.data) > 0
            }
          />
        </div>
      </main>

      <SiteFooter />

      {/* Mobile Sticky Bottom Bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-4 border-t border-slate-200/90 bg-white/95 px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] shadow-xl backdrop-blur-md lg:hidden">
        <div className="min-w-0">
          <span className="block truncate text-sm font-extrabold text-[var(--hk-navy)] sm:text-base">
            {checking
              ? "Checking availability…"
              : pricesUnavailable
                ? "Choose a valid stay"
                : mobilePrice}
          </span>
          <span className="block truncate text-[11px] text-slate-400">
            {chosenItem
              ? `${chosenItem.room.name} · Taxes & fees included`
              : stay?.checkIn
                ? "Taxes & fees included"
                : "Select stay dates for final total"}
          </span>
        </div>
        <a
          href="#reserve"
          className="shrink-0 rounded-xl bg-[var(--hk-navy)] px-5 py-3 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 active:scale-95 sm:text-sm"
        >
          {chosenRate && !offerChanged ? "Reserve" : "Choose room"}
        </a>
      </div>

      {compareOpen && rooms.length >= 2 && (
        <Suspense fallback={null}>
          <CompareRoomsDialog
            rooms={rooms}
            currency={property.currency}
            timezone={property.timezone ?? "Asia/Kolkata"}
            propertyAmenityLabels={property.amenityLabels}
            selectedChoice={effectiveSelectedChoice}
            pricesUnavailable={pricesUnavailable}
            from={!stay?.checkIn}
            bookingMode={stay?.bookingMode ?? "overnight"}
            durationMinutes={stay?.durationMinutes}
            onSelectChoice={setSelectedChoice}
            onClose={() => setCompareOpen(false)}
          />
        </Suspense>
      )}

      {isLoginOpen && (
        <Suspense fallback={null}>
          <LoginModal
            isOpen={isLoginOpen}
            onClose={() => {
              setIsLoginOpen(false);
              favorites.cancelPending();
            }}
            onSuccess={() => {
              setIsLoginOpen(false);
              favorites.resumePending();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
