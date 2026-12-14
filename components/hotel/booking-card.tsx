"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Calendar, ChevronDown, Clock, Star, Users } from "lucide-react";
import { GuestCounterRow } from "@/components/booking/guest-counter-row";
import { CalendarPopoverModal } from "@/components/hotel/calendar-popover";
import { SingleDateField } from "@/components/shared/date-picker";
import { buildTimeOptions } from "@/components/shared/form-controls";
import { apiFetch } from "@/lib/api/client";
import { checkoutInputFromSearchParams } from "@/lib/booking/checkout";
import { localParts } from "@/lib/booking/domain";
import type { CatalogDetailProperty } from "@/lib/customer/catalog";
import type {
  BookableRoom,
  HourlyDurationOption,
} from "@/lib/customer/hotel-availability";
import { cancellationLabel, formatMoney } from "@/lib/customer/offer";
import type { StaySearch } from "@/lib/customer/stay-search";
import { queryKeys } from "@/lib/query/keys";

const readableDate = (dateStr: string) => {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(y, m - 1, d));
};

const formatHours = (minutes: number) =>
  `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}`;

export function BookingCard({
  offersCurrent,
  onRefresh,
  hourlyDurations,
  property,
  rating,
  rooms,
  selectedChoice,
  onChoiceChange,
  initialStay,
  onStayChange,
  onModeChange,
  checking,
  expired,
  failed,
  invalid,
  canReserve,
}: {
  offersCurrent: boolean;
  onRefresh: () => void;
  property: CatalogDetailProperty;
  rating: number;
  rooms: BookableRoom[];
  hourlyDurations: HourlyDurationOption[];
  selectedChoice: string;
  onChoiceChange: (value: string) => void;
  initialStay: StaySearch | null;
  onStayChange: (value: Partial<StaySearch>, debounce?: boolean) => void;
  onModeChange: (mode: "overnight" | "hourly") => void;
  checking: boolean;
  expired: boolean;
  failed: boolean;
  invalid: boolean;
  canReserve: () => boolean;
}) {
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement>(null);
  const [currentTime, setCurrentTime] = useState(() => Date.now());
  const today = localParts(
    currentTime,
    property.timezone ?? "Asia/Kolkata",
  ).date;
  const hourly = initialStay?.bookingMode === "hourly";
  const checkIn = initialStay?.checkIn ?? "";
  const checkOut = initialStay?.checkOut ?? "";
  const adults = initialStay?.adults ?? 2;
  const children = initialStay?.children ?? 0;
  const infants = initialStay?.infants ?? 0;
  const arrivalTime = initialStay?.arrivalTime ?? "10:00";
  const durationMinutes = initialStay?.durationMinutes ?? 180;
  const [openPopover, setOpenPopover] = useState<
    "calendar" | "guests" | "rooms" | null
  >(null);

  const arrivalTimeOptions = useMemo(() => {
    const options = buildTimeOptions(15);
    if (checkIn !== today) return options;
    const currentLocalTime = localParts(
      currentTime,
      property.timezone ?? "Asia/Kolkata",
    ).time;
    return options.filter((option) => option.value > currentLocalTime);
  }, [checkIn, currentTime, property.timezone, today]);

  const displayedArrivalTime = arrivalTimeOptions.some(
    (option) => option.value === arrivalTime,
  )
    ? arrivalTime
    : (arrivalTimeOptions[0]?.value ?? "");

  const [roomId, rateId] = selectedChoice.split(":");
  const selectedRoom = rooms.find((room) => room.id === roomId);
  const selected = selectedRoom?.rates.find((rate) => rate.id === rateId);

  const durationRows = hourlyDurations
    .filter((option) => !selectedRoom || option.roomTypeId === roomId)
    .flatMap((option) => option.prices);
  const durationOptions = [...new Set(durationRows.map((row) => row.hours))]
    .sort((a, b) => a - b)
    .map((hours) => ({
      hours,
      pricePaise: Math.min(
        ...durationRows
          .filter((row) => row.hours === hours)
          .map((row) => row.pricePaise),
      ),
    }));

  const guestCount = adults + children;
  const capacityOk = selectedRoom
    ? adults <= selectedRoom.maxAdults &&
      children <= selectedRoom.maxChildren &&
      infants <= (selectedRoom.maxInfants ?? 10) &&
      guestCount <= selectedRoom.maxOccupancy
    : false;

  const stayDatesValid = Boolean(
    checkIn &&
      checkIn >= today &&
      (hourly
        ? Boolean(
            initialStay?.arrivalTime &&
              initialStay?.durationMinutes &&
              arrivalTimeOptions.some(
                (option) => option.value === initialStay.arrivalTime,
              ),
          )
        : checkOut > checkIn),
  );

  const readyToReserve = Boolean(
    selected &&
      !checking &&
      !invalid &&
      !failed &&
      stayDatesValid &&
      adults > 0 &&
      capacityOk &&
      selected.totalPaise != null,
  );

  const valid = Boolean(offersCurrent && readyToReserve && selected?.validUntil);

  const query = new URLSearchParams({
    ...(initialStay?.bookingMode === "hourly"
      ? {
          bookingMode: "hourly",
          arrivalTime: initialStay.arrivalTime ?? "",
          durationMinutes: String(initialStay.durationMinutes ?? ""),
        }
      : {}),
    property: property.slug,
    room: roomId ?? "",
    rate: rateId ?? "",
    checkIn,
    ...(initialStay?.bookingMode === "hourly" ? {} : { checkOut }),
    adults: String(adults),
    children: String(children),
    infants: String(infants),
  }).toString();

  const checkoutInput = useMemo(
    () =>
      checkoutInputFromSearchParams(
        Object.fromEntries(new URLSearchParams(query)),
      ),
    [query],
  );

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenPopover(null);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!openPopover) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenPopover(null);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [openPopover]);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (
      !hourly ||
      checkIn !== today ||
      !arrivalTimeOptions.length ||
      arrivalTimeOptions.some((option) => option.value === arrivalTime)
    )
      return;
    onStayChange({ arrivalTime: arrivalTimeOptions[0].value }, true);
  }, [hourly, checkIn, today, arrivalTimeOptions, arrivalTime, onStayChange]);

  const feesPaise =
    (selected?.taxPaise ?? 0) + (selected?.customerFeePaise ?? 0);
  const showBreakdown =
    Boolean(selected) &&
    !checking &&
    !invalid &&
    !failed &&
    selected?.totalPaise != null;

  return (
    <aside
      id="reserve"
      className="relative min-w-0 scroll-mt-32"
      ref={containerRef}
    >
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:sticky lg:top-32">
        {property.bookingModes?.includes("hourly") ? (
          <div
            role="group"
            aria-label="Stay type"
            className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
          >
            {(["overnight", "hourly"] as const)
              .filter((mode) => property.bookingModes?.includes(mode))
              .map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={(hourly ? "hourly" : "overnight") === mode}
                  onClick={() => onModeChange(mode)}
                  className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                    (hourly ? "hourly" : "overnight") === mode
                      ? "bg-[var(--hk-navy)] text-white shadow-sm"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  {mode === "hourly" ? "Hourly stay" : "Overnight stay"}
                </button>
              ))}
          </div>
        ) : (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2">
            <span className="text-xs font-bold text-[var(--hk-navy)]">
              Overnight stay
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              Instant confirmation
            </span>
          </div>
        )}

        {/* Header Price & Rating */}
        <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="min-w-0">
            <span
              aria-busy={checking}
              className="inline-flex min-h-9 items-baseline gap-1.5 text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-3xl"
            >
              {checking ? (
                <span
                  aria-label="Checking price"
                  className="text-sm font-medium text-slate-500"
                >
                  Checking price…
                </span>
              ) : invalid || failed ? (
                <span className="text-lg font-bold">Price unavailable</span>
              ) : selected ? (
                <>
                  {!initialStay?.checkIn && (
                    <span className="text-sm font-medium text-slate-500">
                      From{" "}
                    </span>
                  )}
                  {formatMoney(
                    selected.totalPaise ?? selected.basePricePaise,
                    property.currency,
                  )}
                </>
              ) : (
                <>
                  <span className="text-sm font-medium text-slate-500">
                    From{" "}
                  </span>
                  {formatMoney(property.minimumPricePaise, property.currency)}
                </>
              )}
            </span>
            {!checking && !invalid && !failed && (
              <span className="ml-1 text-xs font-medium text-slate-500">
                {selected
                  ? hourly
                    ? `for ${formatHours(initialStay?.durationMinutes ?? 0)}`
                    : initialStay?.checkIn
                      ? `for ${selected.nights ?? 0} ${selected.nights === 1 ? "night" : "nights"}`
                      : "per night"
                  : hourly
                    ? `for ${formatHours(initialStay?.durationMinutes ?? 0)}`
                    : "per night"}
              </span>
            )}
          </div>
          {property.ratingCount > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-[#0F172A]">
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
              {rating.toFixed(1)}
            </span>
          ) : (
            <span className="shrink-0 rounded-full border border-[#e8d9b5] bg-[#fbf7ee] px-2.5 py-0.5 text-[11px] font-semibold text-[#785d1c]">
              Verified stay
            </span>
          )}
        </div>

        {!initialStay?.checkIn && (
          <p className="mt-3 text-xs text-[var(--hk-muted)]">
            Choose dates to check availability and the final total.
          </p>
        )}

        {hourly && !checking && !hourlyDurations.length && (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs font-medium text-amber-900">
            Hourly prices are not configured for these guests yet. Try an
            overnight stay.
          </p>
        )}

        {hourly ? (
          <div className="mt-4 space-y-2.5">
            <SingleDateField
              id="hk-hourly-date"
              label="Arrival date"
              value={checkIn}
              minDate={today}
              align="right"
              dialogLabel="Choose arrival date"
              onChange={(date) => {
                onStayChange(
                  {
                    checkIn: date,
                    checkOut: undefined,
                  },
                  true,
                );
              }}
            />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                htmlFor="hk-hourly-time"
                className="block rounded-xl border border-slate-200 bg-white p-3 transition-all focus-within:border-[var(--hk-navy)] focus-within:ring-2 focus-within:ring-[var(--hk-navy)]/10 hover:border-slate-300"
              >
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Arrival time
                </span>
                <span className="mt-1 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <select
                    id="hk-hourly-time"
                    name="arrivalTime"
                    aria-label="Local arrival time"
                    value={displayedArrivalTime}
                    onChange={(event) => {
                      onStayChange(
                        {
                          arrivalTime: event.target.value,
                          durationMinutes,
                        },
                        true,
                      );
                    }}
                    disabled={!arrivalTimeOptions.length}
                    className="w-full bg-transparent text-xs font-semibold text-[var(--hk-navy)] focus:outline-none md:text-sm"
                  >
                    {arrivalTimeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </span>
              </label>

              <label
                htmlFor="hk-hourly-duration"
                className="block rounded-xl border border-slate-200 bg-white p-3 transition-all focus-within:border-[var(--hk-navy)] focus-within:ring-2 focus-within:ring-[var(--hk-navy)]/10 hover:border-slate-300"
              >
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Duration
                </span>
                <select
                  id="hk-hourly-duration"
                  name="durationMinutes"
                  aria-label="Guest duration"
                  value={durationMinutes}
                  onChange={(event) => {
                    onStayChange(
                      {
                        durationMinutes: Number(event.target.value),
                        arrivalTime,
                      },
                      true,
                    );
                  }}
                  className="mt-1 block w-full bg-transparent text-xs font-semibold text-[var(--hk-navy)] focus:outline-none md:text-sm"
                >
                  {!durationOptions.some(
                    (row) => row.hours * 60 === initialStay?.durationMinutes,
                  ) && (
                    <option value={initialStay?.durationMinutes ?? 180}>
                      Choose duration
                    </option>
                  )}
                  {durationOptions.map((row) => (
                    <option key={row.hours} value={row.hours * 60}>
                      {row.hours} {row.hours === 1 ? "hr" : "hrs"}
                      {!checking
                        ? ` (${formatMoney(row.pricePaise, property.currency)})`
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {checkIn === today && !arrivalTimeOptions.length && (
              <p className="text-xs font-medium text-amber-700">
                No arrival times remain today. Please choose a later date.
              </p>
            )}
          </div>
        ) : (
          <div className="relative mt-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((prev) =>
                    prev === "calendar" ? null : "calendar",
                  )
                }
                className={`rounded-xl border p-3 text-left transition-all ${
                  openPopover === "calendar"
                    ? "border-[var(--hk-navy)] bg-white ring-2 ring-[var(--hk-navy)]/10"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Check-in
                </span>
                <span className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--hk-navy)] md:text-sm">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">
                    {checkIn ? readableDate(checkIn) : "Select date"}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setOpenPopover((prev) =>
                    prev === "calendar" ? null : "calendar",
                  )
                }
                className={`rounded-xl border p-3 text-left transition-all ${
                  openPopover === "calendar"
                    ? "border-[var(--hk-navy)] bg-white ring-2 ring-[var(--hk-navy)]/10"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Check-out
                </span>
                <span className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--hk-navy)] md:text-sm">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">
                    {checkOut ? readableDate(checkOut) : "Select date"}
                  </span>
                </span>
              </button>
            </div>

            {openPopover === "calendar" && (
              <CalendarPopoverModal
                checkIn={checkIn}
                checkOut={checkOut}
                today={today}
                onPick={(day) => {
                  if (!checkIn || checkOut || day <= checkIn) {
                    onStayChange({ checkIn: day, checkOut: undefined });
                  } else {
                    onStayChange({ checkOut: day });
                    setOpenPopover(null);
                  }
                }}
                onClear={() => {
                  onStayChange({ checkIn: undefined, checkOut: undefined });
                }}
                onClose={() => setOpenPopover(null)}
              />
            )}
          </div>
        )}

        {/* Guests Popover */}
        <div className="relative mt-2.5">
          <button
            type="button"
            onClick={() =>
              setOpenPopover((prev) => (prev === "guests" ? null : "guests"))
            }
            className={`w-full rounded-xl border p-3 text-left transition-all ${
              openPopover === "guests"
                ? "border-[var(--hk-navy)] bg-white ring-2 ring-[var(--hk-navy)]/10"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Guests
            </span>
            <span className="mt-1 flex items-center justify-between text-xs font-semibold text-[var(--hk-navy)] md:text-sm">
              <span className="flex flex-wrap items-center gap-1.5">
                <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {adults} Adult{adults !== 1 ? "s" : ""}, {children} Child
                {children !== 1 ? "ren" : ""}, {infants} Infant
                {infants === 1 ? "" : "s"}
              </span>
              <ChevronDown
                className={`h-4 w-4 text-slate-400 transition-transform ${
                  openPopover === "guests" ? "rotate-180" : ""
                }`}
              />
            </span>
          </button>

          {openPopover === "guests" && (
            <div className="absolute left-0 top-[calc(100%+6px)] z-50 w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xl animate-in fade-in duration-150">
              <GuestCounterRow
                label="Adults"
                note="Age 13+"
                value={adults}
                min={1}
                max={12}
                onChange={(value) => {
                  onStayChange({ adults: value }, true);
                }}
              />
              <GuestCounterRow
                label="Children"
                note="Ages 2–12"
                value={children}
                min={0}
                max={10}
                onChange={(value) => {
                  onStayChange({ children: value }, true);
                }}
              />
              <GuestCounterRow
                label="Infants"
                note="Under 2"
                value={infants}
                min={0}
                max={10}
                onChange={(value) => {
                  onStayChange({ infants: value }, true);
                }}
              />
            </div>
          )}
        </div>

        {/* Room & Rate Selector */}
        <div className="relative mt-2.5">
          <button
            type="button"
            onClick={() => {
              if (expired && !failed) onRefresh();
              setOpenPopover((prev) => (prev === "rooms" ? null : "rooms"));
            }}
            className={`w-full rounded-xl border p-3 text-left transition-all ${
              openPopover === "rooms"
                ? "border-[var(--hk-navy)] bg-white ring-2 ring-[var(--hk-navy)]/10"
                : "border-slate-200 bg-white hover:border-slate-300"
            }`}
          >
            <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Room and rate
            </span>
            <span className="mt-1 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--hk-navy)] md:text-sm">
              <span className="truncate">
                {selected
                  ? `${selectedRoom?.name} · ${selected.name}${checking ? "" : ` · ${formatMoney(selected.totalPaise ?? selected.basePricePaise, property.currency)}`}`
                  : "Select a room & rate"}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                  openPopover === "rooms" ? "rotate-180" : ""
                }`}
              />
            </span>
          </button>

          {openPopover === "rooms" && (
            <div className="absolute left-0 top-[calc(100%+6px)] z-50 max-h-64 w-full space-y-1 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl animate-in fade-in duration-150">
              {rooms.flatMap((room) =>
                room.rates.map((rate) => {
                  const val = `${room.id}:${rate.id}`;
                  const isSelected = selectedChoice === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={checking || invalid || failed}
                      onClick={() => {
                        onChoiceChange(val);
                        setOpenPopover(null);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl p-3 text-left transition ${
                        isSelected
                          ? "bg-slate-100 font-bold text-[var(--hk-navy)]"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <div>
                        <p className="text-xs font-bold text-[var(--hk-navy)]">
                          {room.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {rate.name}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-[var(--hk-navy)]">
                        {checking
                          ? "Checking…"
                          : formatMoney(
                              rate.totalPaise ?? rate.basePricePaise,
                              property.currency,
                            )}
                      </span>
                    </button>
                  );
                }),
              )}
            </div>
          )}
        </div>

        {selectedRoom && !capacityOk && (
          <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            This room supports up to {selectedRoom.maxAdults} adult
            {selectedRoom.maxAdults === 1 ? "" : "s"} and{" "}
            {selectedRoom.maxChildren} child
            {selectedRoom.maxChildren === 1 ? "" : "ren"}.
          </p>
        )}

        {showBreakdown && selected && (
          <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3.5 text-xs text-slate-600">
            {selected.subtotalPaise != null && (
              <div className="flex items-center justify-between">
                <span>
                  {hourly
                    ? `Stay (${formatHours(initialStay?.durationMinutes ?? 0)})`
                    : `Room (${selected.nights ?? 1} ${(selected.nights ?? 1) === 1 ? "night" : "nights"})`}
                </span>
                <span className="font-medium text-slate-800">
                  {formatMoney(selected.subtotalPaise, property.currency)}
                </span>
              </div>
            )}
            {feesPaise > 0 && (
              <div className="flex items-center justify-between">
                <span>Taxes &amp; fees</span>
                <span className="font-medium text-slate-800">
                  {formatMoney(feesPaise, property.currency)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 text-sm font-bold text-[var(--hk-navy)]">
              <span>Total</span>
              <span>{formatMoney(selected.totalPaise ?? null, property.currency)}</span>
            </div>
            {selected.paymentMode === "deposit" &&
              selected.payableNowPaise != null && (
                <p className="text-[11px] text-slate-500">
                  Pay {formatMoney(selected.payableNowPaise, property.currency)} now ·{" "}
                  {formatMoney(selected.balanceDuePaise ?? null, property.currency)}{" "}
                  at property
                </p>
              )}
          </div>
        )}

        {valid ? (
          <Link
            href={`/booking/checkout?${query}`}
            onClick={(event) => {
              if (!selected?.validUntil || !canReserve()) {
                event.preventDefault();
                onRefresh();
                return;
              }
              if (checkoutInput) {
                void queryClient.prefetchQuery({
                  queryKey: queryKeys.checkoutQuote(checkoutInput),
                  queryFn: ({ signal }) =>
                    apiFetch<{ quote: unknown }>("/api/bookings/quote", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(checkoutInput),
                      signal,
                    }),
                  staleTime: 5 * 60_000,
                });
              }
            }}
            className="mt-5 block rounded-xl bg-[var(--hk-navy)] py-3.5 text-center text-sm font-bold text-white shadow-md transition hover:bg-slate-800 active:scale-[0.99]"
          >
            Reserve this room
          </Link>
        ) : (
          <button
            type="button"
            disabled={checking || invalid || (!expired && !failed)}
            onClick={onRefresh}
            className="mt-5 w-full rounded-xl bg-[var(--hk-navy)] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none"
          >
            {checking
              ? "Checking availability…"
              : invalid
                ? "Choose valid dates"
                : failed
                  ? "Retry availability"
                  : expired
                    ? selected
                      ? "Reserve this room"
                      : "Select a room"
                    : !checkIn
                      ? "Choose dates"
                      : !rooms.length
                        ? "No matching rooms"
                        : "Select a room"}
          </button>
        )}

        <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-500">
          {!checking &&
            !invalid &&
            !failed &&
            selected?.cancellationTerms &&
            cancellationLabel(
              selected.cancellationTerms,
              property.timezone ?? "Asia/Kolkata",
            ) && (
              <p className="font-medium text-emerald-700">
                {cancellationLabel(
                  selected.cancellationTerms,
                  property.timezone ?? "Asia/Kolkata",
                )}
              </p>
            )}
          {!checking && !invalid && !failed && selected?.breakfastIncluded && (
            <p className="font-medium text-emerald-700">Breakfast included</p>
          )}
          {!checking && !invalid && !failed && selected?.cancellation && (
            <p className="text-slate-600">
              {selected.cancellation.name}: {selected.cancellation.description}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
