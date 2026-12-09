"use client";

import { useMemo, useState } from "react";
import {
  BedDouble,
  Check,
  Coffee,
  Maximize2,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { PublicMediaImage } from "@/components/shared/public-media-image";
import { useDialog } from "@/components/shared/use-dialog";
import {
  accommodationAmenityCodes,
  amenityDisplayName,
} from "@/lib/customer/amenities";
import type { BookableRoom } from "@/lib/customer/hotel-availability";
import { cancellationLabel, formatMoney } from "@/lib/customer/offer";

const formatHours = (minutes: number) =>
  `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}`;

function cheapestRate(room: BookableRoom) {
  return room.rates.reduce(
    (min, rate) =>
      (rate.totalPaise ?? rate.basePricePaise) <
      (min.totalPaise ?? min.basePricePaise)
        ? rate
        : min,
    room.rates[0],
  );
}

function paymentModeLabel(mode: BookableRoom["rates"][number]["paymentMode"]) {
  if (mode === "deposit") return "Deposit required";
  if (mode === "pay_at_property") return "Pay at property";
  return "Pay online";
}

function bedSummary(room: BookableRoom) {
  const beds = (room.bedConfigurations ?? []).map(
    (bed) =>
      `${bed.count} ${bed.bedType.replaceAll("_", " ")} ${bed.count === 1 ? "bed" : "beds"}`,
  );
  return beds.length ? beds.join(", ") : "Standard bedding";
}

function roomAmenityNames(
  room: BookableRoom,
  propertyAmenityLabels: Record<string, string>,
) {
  const labels = room.amenityLabels ?? propertyAmenityLabels;
  const seen = new Set<string>();
  const result: string[] = [];

  for (const code of accommodationAmenityCodes(room.amenityCodes)) {
    const name = amenityDisplayName(code, labels);
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }
  for (const custom of room.customAmenities ?? []) {
    const key = custom.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(custom);
    }
  }
  return result;
}

export function CompareRoomsDialog({
  rooms,
  currency,
  timezone,
  propertyAmenityLabels = {},
  selectedChoice,
  pricesUnavailable,
  from,
  bookingMode,
  durationMinutes = 0,
  onSelectChoice,
  onClose,
}: {
  rooms: BookableRoom[];
  currency: string;
  timezone: string;
  propertyAmenityLabels?: Record<string, string>;
  selectedChoice: string;
  pricesUnavailable: boolean;
  from: boolean;
  bookingMode: "overnight" | "hourly";
  durationMinutes?: number;
  onSelectChoice: (choice: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useDialog(true, onClose);
  const [selectedRoomId] = selectedChoice.split(":");

  const [comparedIds, setComparedIds] = useState<string[]>(() => {
    if (rooms.length <= 4) return rooms.map((room) => room.id);
    const ordered = [...rooms].sort((a, b) => {
      if (a.id === selectedRoomId) return -1;
      if (b.id === selectedRoomId) return 1;
      const aMin = cheapestRate(a);
      const bMin = cheapestRate(b);
      return (
        (aMin.totalPaise ?? aMin.basePricePaise) -
        (bMin.totalPaise ?? bMin.basePricePaise)
      );
    });
    return ordered.slice(0, 4).map((room) => room.id);
  });

  const [rateOverrides, setRateOverrides] = useState<Record<string, string>>(
    {},
  );

  const comparedRooms = useMemo(
    () => rooms.filter((room) => comparedIds.includes(room.id)),
    [rooms, comparedIds],
  );

  const activeRates = useMemo(() => {
    const map = new Map<string, BookableRoom["rates"][number]>();
    for (const room of comparedRooms) {
      const overrideId = rateOverrides[room.id];
      const selectedForRoom =
        selectedRoomId === room.id
          ? room.rates.find((r) => `${room.id}:${r.id}` === selectedChoice)
          : undefined;
      const rate =
        (overrideId ? room.rates.find((r) => r.id === overrideId) : undefined) ??
        selectedForRoom ??
        cheapestRate(room);
      if (rate) map.set(room.id, rate);
    }
    return map;
  }, [comparedRooms, rateOverrides, selectedRoomId, selectedChoice]);

  const { lowestPrice, baseRoom } = useMemo(() => {
    let minPrice: number | null = null;
    let cheapestRoom: BookableRoom | null = comparedRooms[0] ?? null;
    for (const room of comparedRooms) {
      const rate = activeRates.get(room.id);
      const p = rate ? (rate.totalPaise ?? rate.basePricePaise) : null;
      if (p != null && (minPrice === null || p < minPrice)) {
        minPrice = p;
        cheapestRoom = room;
      }
    }
    return {
      lowestPrice: comparedRooms.length > 1 && !pricesUnavailable ? minPrice : null,
      baseRoom: cheapestRoom,
    };
  }, [comparedRooms, activeRates, pricesUnavailable]);

  const baseAmenities = useMemo(() => {
    if (!baseRoom) return new Set<string>();
    return new Set(
      roomAmenityNames(baseRoom, propertyAmenityLabels).map((n) =>
        n.toLowerCase(),
      ),
    );
  }, [baseRoom, propertyAmenityLabels]);

  const toggleComparedRoom = (roomId: string) => {
    setComparedIds((current) => {
      if (current.includes(roomId)) {
        return current.length > 2
          ? current.filter((id) => id !== roomId)
          : current;
      }
      if (current.length >= 4) return current;
      return [...current, roomId];
    });
  };

  const desktopColsClass =
    comparedRooms.length === 2
      ? "md:grid-cols-2"
      : comparedRooms.length === 3
        ? "md:grid-cols-2 lg:grid-cols-3"
        : "md:grid-cols-2 xl:grid-cols-4";

  return (
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Compare rooms"
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[var(--hk-ivory)] shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200/80 bg-white px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-bold text-[var(--hk-navy)] sm:text-xl">
              Compare rooms
            </h2>
            <p className="text-xs text-slate-500">
              {comparedRooms.length} rooms side by side · Choose the stay that
              fits you best
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close room comparison"
            className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-[var(--hk-navy)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Room Picker when 5+ rooms exist */}
        {rooms.length > 4 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 bg-white/80 px-5 py-3 sm:px-6">
            <span className="text-xs font-semibold text-slate-600">
              Comparing {comparedIds.length} of {rooms.length} (pick 2–4):
            </span>
            {rooms.map((room) => {
              const active = comparedIds.includes(room.id);
              return (
                <button
                  key={room.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleComparedRoom(room.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "bg-[var(--hk-navy)] text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                >
                  {room.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Comparison Cards */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div
            className={`no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 md:grid md:gap-5 md:overflow-visible md:pb-0 ${desktopColsClass}`}
          >
            {comparedRooms.map((room) => {
              const rate = activeRates.get(room.id);
              const choice = rate ? `${room.id}:${rate.id}` : "";
              const isSelected = Boolean(choice) && selectedChoice === choice;
              const totalPrice = rate
                ? (rate.totalPaise ?? rate.basePricePaise)
                : null;
              const displayPrice = rate
                ? (rate.subtotalPaise ?? rate.totalPaise ?? rate.basePricePaise)
                : null;
              const fees =
                rate && rate.totalPaise != null
                  ? (rate.taxPaise ?? 0) + (rate.customerFeePaise ?? 0)
                  : null;
              const isBestPrice =
                lowestPrice !== null &&
                totalPrice === lowestPrice &&
                !pricesUnavailable;
              const pricePeriod =
                bookingMode === "hourly"
                  ? `for ${formatHours(durationMinutes)}`
                  : !from && rate?.nights
                    ? `for ${rate.nights} ${rate.nights === 1 ? "night" : "nights"}`
                    : "per night";

              const cancelText =
                !pricesUnavailable && rate
                  ? (rate.cancellationTerms
                      ? cancellationLabel(rate.cancellationTerms, timezone)
                      : null) ||
                    rate.cancellation?.name ||
                    "Cancellation terms at checkout"
                  : "Select dates to see terms";

              const allAmenities = roomAmenityNames(
                room,
                propertyAmenityLabels,
              );
              const isBaseRoom = baseRoom?.id === room.id;
              const extraHighlights: string[] = [];

              if (!isBaseRoom && baseRoom) {
                if (
                  room.roomSizeSqFt &&
                  baseRoom.roomSizeSqFt &&
                  room.roomSizeSqFt > baseRoom.roomSizeSqFt
                ) {
                  extraHighlights.push(
                    `+${room.roomSizeSqFt - baseRoom.roomSizeSqFt} sq ft more space`,
                  );
                }
                const currentBeds = bedSummary(room);
                if (currentBeds !== bedSummary(baseRoom)) {
                  extraHighlights.push(currentBeds);
                }
                const baseRate = activeRates.get(baseRoom.id);
                if (rate?.breakfastIncluded && !baseRate?.breakfastIncluded) {
                  extraHighlights.push("Breakfast included");
                }
                for (const amenity of allAmenities) {
                  if (!baseAmenities.has(amenity.toLowerCase())) {
                    extraHighlights.push(amenity);
                  }
                }
              }

              return (
                <article
                  key={room.id}
                  className={`flex w-[84vw] max-w-[360px] shrink-0 snap-center flex-col justify-between overflow-hidden rounded-2xl border bg-white shadow-sm transition md:w-auto md:max-w-none md:shrink ${
                    isSelected
                      ? "border-[var(--hk-navy)] ring-2 ring-[var(--hk-navy)]/20"
                      : "border-slate-200/90"
                  }`}
                >
                  <div>
                    {/* Room Photo */}
                    <div className="relative h-44 bg-slate-100">
                      {room.imageUrl ? (
                        <PublicMediaImage
                          src={room.imageUrl}
                          srcSet={room.imageSrcSet}
                          alt={room.name}
                          sizes="(min-width: 1024px) 320px, 84vw"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-slate-400">
                          <BedDouble className="h-8 w-8" />
                        </div>
                      )}
                      {isBestPrice && (
                        <span className="absolute left-3 top-3 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold tracking-wide text-white shadow-sm">
                          Best price
                        </span>
                      )}
                      {isSelected && (
                        <span className="absolute right-3 top-3 rounded-full bg-[var(--hk-navy)] px-3 py-1 text-[11px] font-bold text-white shadow-sm">
                          Selected
                        </span>
                      )}
                    </div>

                    {/* Title & Price */}
                    <div className="p-5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-lg font-bold text-[var(--hk-navy)]">
                          {room.name}
                        </h3>
                        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                          {room.maxOccupancy} guests
                        </span>
                      </div>

                      {room.rates.length > 1 && rate ? (
                        <select
                          aria-label={`Rate plan for ${room.name}`}
                          value={rate.id}
                          onChange={(e) =>
                            setRateOverrides((prev) => ({
                              ...prev,
                              [room.id]: e.target.value,
                            }))
                          }
                          className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                        >
                          {room.rates.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className="mt-0.5 text-xs font-medium text-slate-500">
                          {rate?.name}
                        </p>
                      )}

                      <div className="mt-3 border-b border-slate-100 pb-4">
                        <p className="text-2xl font-black text-[var(--hk-navy)]">
                          {from && "From "}
                          {pricesUnavailable
                            ? "—"
                            : formatMoney(displayPrice, currency)}{" "}
                          <span className="text-xs font-normal text-slate-400">
                            {pricePeriod}
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {!pricesUnavailable && totalPrice != null && fees != null
                            ? `+${formatMoney(fees, currency)} taxes & fees · Total ${formatMoney(totalPrice, currency)}`
                            : rate
                              ? paymentModeLabel(rate.paymentMode)
                              : ""}
                        </p>
                      </div>

                      {/* Key Specs */}
                      <ul className="mt-4 space-y-2.5 text-xs text-slate-700">
                        {room.roomSizeSqFt && (
                          <li className="flex items-center gap-2.5">
                            <Maximize2 className="h-4 w-4 shrink-0 text-slate-400" />
                            <span>
                              <strong className="font-semibold text-[var(--hk-navy)]">
                                {room.roomSizeSqFt} sq ft
                              </strong>{" "}
                              room size
                            </span>
                          </li>
                        )}
                        <li className="flex items-center gap-2.5">
                          <BedDouble className="h-4 w-4 shrink-0 text-slate-400" />
                          <span className="font-medium">{bedSummary(room)}</span>
                        </li>
                        <li className="flex items-center gap-2.5">
                          <Users className="h-4 w-4 shrink-0 text-slate-400" />
                          <span>
                            Up to {room.maxOccupancy} guests
                            {room.maxInfants
                              ? ` · ${room.maxInfants} ${room.maxInfants === 1 ? "infant" : "infants"}`
                              : ""}
                          </span>
                        </li>
                        <li className="flex items-center gap-2.5">
                          <Coffee className="h-4 w-4 shrink-0 text-slate-400" />
                          <span>
                            {!pricesUnavailable && rate?.breakfastIncluded ? (
                              <strong className="font-semibold text-emerald-700">
                                Breakfast included
                              </strong>
                            ) : (
                              "Room only (no breakfast)"
                            )}
                          </span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                          <span>{cancelText}</span>
                        </li>
                      </ul>

                      {/* Extra Perks / Included Essentials */}
                      {extraHighlights.length > 0 ? (
                        <div className="mt-4 rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                            Extra in {room.name}
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {extraHighlights.slice(0, 6).map((item) => (
                              <li
                                key={item}
                                className="flex items-start gap-2 text-xs font-medium text-emerald-950"
                              >
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                <span>{item}</span>
                              </li>
                            ))}
                            {extraHighlights.length > 6 && (
                              <li className="text-[11px] font-semibold text-emerald-700">
                                +{extraHighlights.length - 6} more extra
                                amenities
                              </li>
                            )}
                          </ul>
                        </div>
                      ) : (
                        <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                            Included essentials
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {allAmenities.slice(0, 5).map((item) => (
                              <li
                                key={item}
                                className="flex items-start gap-2 text-xs font-medium text-slate-700"
                              >
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                                <span>{item}</span>
                              </li>
                            ))}
                            {allAmenities.length > 5 && (
                              <li className="text-[11px] font-medium text-slate-500">
                                +{allAmenities.length - 5} more amenities
                              </li>
                            )}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer CTA */}
                  <div className="border-t border-slate-100 p-4 sm:px-5">
                    <button
                      type="button"
                      disabled={pricesUnavailable || !choice}
                      aria-pressed={isSelected}
                      onClick={() => {
                        if (!choice) return;
                        onSelectChoice(choice);
                        onClose();
                      }}
                      className={`w-full rounded-xl px-4 py-2.5 text-xs font-bold transition active:scale-[0.98] ${
                        isSelected
                          ? "bg-[var(--hk-navy)] text-white shadow-sm"
                          : "border border-[var(--hk-navy)] bg-white text-[var(--hk-navy)] hover:bg-[var(--hk-navy)] hover:text-white"
                      } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      {isSelected ? "Selected" : `Select ${room.name}`}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
