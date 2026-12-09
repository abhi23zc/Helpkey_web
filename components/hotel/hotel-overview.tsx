"use client";

import { memo } from "react";
import {
  ArrowUpDown,
  Bath,
  BriefcaseBusiness,
  Car,
  Coffee,
  Dumbbell,
  HelpCircle,
  Hotel,
  ShieldCheck,
  Tv,
  Utensils,
  Wifi,
  Wind,
  Zap,
} from "lucide-react";
import { GuestRules } from "@/components/hotel/guest-rules";
import { amenityDisplayName, canonicalAmenityKey } from "@/lib/customer/amenities";
import type { CatalogDetailProperty } from "@/lib/customer/catalog";

function formatHotelTime(timeStr?: string | null, fallback = "12:00 PM") {
  if (!timeStr || timeStr === "00:00") return fallback;
  const parts = timeStr.split(":");
  const h = parseInt(parts[0], 10);
  if (isNaN(h)) return timeStr;
  const m = parts[1] || "00";
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${m} ${period}`;
}

export const HotelOverview = memo(function HotelOverview({
  property,
}: {
  property: CatalogDetailProperty;
}) {
  const amenities = property.propertyAmenityCodes ?? [];
  return (
    <>
      <section id="overview" className="scroll-mt-32 space-y-3">
        <h2 className="text-xl font-bold tracking-tight text-[var(--hk-navy)] sm:text-2xl">
          About this stay
        </h2>
        <p className="text-sm font-normal leading-relaxed text-slate-600 sm:text-base">
          {property.description ||
            "A description has not been provided for this property."}
        </p>
      </section>

      <section id="amenities" className="scroll-mt-32 space-y-4">
        <h2 className="text-xl font-bold tracking-tight text-[var(--hk-navy)] sm:text-2xl">
          Premium amenities
        </h2>
        <div className="grid grid-cols-2 gap-x-8 gap-y-5 pt-1 sm:grid-cols-3">
          {amenities.map((amenity) => (
            <Amenity
              key={amenity}
              code={amenity}
              labels={property.amenityLabels}
            />
          ))}
          {!amenities.length && (
            <div className="col-span-full rounded-xl border border-dashed border-slate-200 bg-white p-6 text-sm text-[var(--hk-muted)]">
              Amenities are not listed for this stay.
            </div>
          )}
        </div>
      </section>
    </>
  );
});

export const HotelPolicies = memo(function HotelPolicies({
  property,
}: {
  property: CatalogDetailProperty;
}) {
  return (
    <section id="policies" className="scroll-mt-32 space-y-4">
      <h2 className="text-2xl font-bold text-[var(--hk-navy)]">Good to know</h2>
      <p className="text-sm font-medium text-slate-700">
        Check-in from{" "}
        <span className="font-semibold text-[var(--hk-navy)]">
          {formatHotelTime(property.checkInTime, "12:00 PM")}
        </span>{" "}
        · Check-out until{" "}
        <span className="font-semibold text-[var(--hk-navy)]">
          {formatHotelTime(property.checkOutTime, "11:00 AM")}
        </span>
      </p>
      <GuestRules property={property} />
      <p className="text-xs text-[var(--hk-muted)]">
        Cancellation and payment terms depend on your selected rate.
      </p>
    </section>
  );
});

function Amenity({
  code,
  labels,
}: {
  code: string;
  labels?: Record<string, string>;
}) {
  const icons: Record<string, typeof Wifi> = {
    wifi: Wifi,
    fast_wifi: Wifi,
    restaurant: Utensils,
    dining: Utensils,
    gym: Dumbbell,
    fitness_center: Dumbbell,
    breakfast: Coffee,
    coffee: Coffee,
    hot_water: Bath,
    geyser: Bath,
    business_center: BriefcaseBusiness,
    air_conditioning: Wind,
    ac: Wind,
    power_backup: Zap,
    generator: Zap,
    room_service: Utensils,
    lift: ArrowUpDown,
    elevator: ArrowUpDown,
    parking: Car,
    free_parking: Car,
    cctv: ShieldCheck,
    security: ShieldCheck,
    tv: Tv,
    smart_tv: Tv,
    housekeeping: HelpCircle,
  };
  const key = canonicalAmenityKey(code);
  const Icon = icons[key] ?? Hotel;
  const label = amenityDisplayName(code, labels);
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e9edff] text-[#0b1f3a]">
        <Icon className="h-4.5 w-4.5 stroke-[1.8]" />
      </span>
      <span className="text-sm font-medium text-slate-800">{label}</span>
    </div>
  );
}
