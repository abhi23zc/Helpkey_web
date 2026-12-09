"use client";

import { Check, X } from "lucide-react";
import { useDialog } from "@/components/shared/use-dialog";
import { amenityDisplayName } from "@/lib/customer/amenities";
import {
  BUILTIN_ROOM_AMENITIES,
  ROOM_AMENITY_CATEGORIES,
  roomAmenityOption,
} from "@/lib/partner/room-amenities";

export function RoomAmenitiesDialog({
  roomTitle,
  amenities,
  amenityCategories = {},
  amenityLabels = {},
  customAmenities = [],
  customAmenityCategories = {},
  onClose,
}: {
  roomTitle: string;
  amenities: string[];
  amenityCategories?: Record<string, string>;
  amenityLabels?: Record<string, string>;
  customAmenities?: string[];
  customAmenityCategories?: Record<string, string>;
  onClose: () => void;
}) {
  const dialogRef = useDialog(true, onClose);
  const categories = [
    ...new Set([
      ...ROOM_AMENITY_CATEGORIES,
      ...Object.values(customAmenityCategories),
    ]),
  ];
  const totalCount = amenities.length + customAmenities.length;

  return (
    <div
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`${roomTitle} room amenities`}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-[var(--hk-navy)]">
              {roomTitle} — Room amenities
            </h2>
            <p className="text-xs text-slate-500">
              {totalCount} {totalCount === 1 ? "amenity" : "amenities"} included
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close room amenities"
            className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-[var(--hk-navy)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid gap-5 overflow-y-auto p-6 sm:grid-cols-2">
          {categories.map((category) => {
            const names = [
              ...amenities
                .filter(
                  (code) =>
                    (amenityCategories[code] ??
                      roomAmenityOption(code, BUILTIN_ROOM_AMENITIES)
                        ?.category ??
                      "Other") === category,
                )
                .map((code) => amenityDisplayName(code, amenityLabels)),
              ...customAmenities.filter(
                (name) =>
                  (customAmenityCategories[name] ?? "Other") === category,
              ),
            ];
            if (!names.length) return null;
            return (
              <div
                key={category}
                className="rounded-xl border border-slate-100 bg-slate-50/70 p-4"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--hk-navy)]">
                  {category}
                </h3>
                <ul role="list" className="mt-3 space-y-2">
                  {names.map((name, index) => (
                    <li
                      key={`${name}-${index}`}
                      className="flex items-center gap-2 text-xs font-medium text-slate-700 sm:text-sm"
                    >
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
