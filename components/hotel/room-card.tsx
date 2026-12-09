"use client";

import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { BedDouble, Check, Coffee, Images, Play, Users } from "lucide-react";
import type { GalleryImage } from "@/components/hotel/hotel-gallery-dialog";
import { RoomAmenitiesDialog } from "@/components/hotel/room-amenities-dialog";
import { PublicMediaImage } from "@/components/shared/public-media-image";
import { amenityDisplayName } from "@/lib/customer/amenities";
import type { BookableRoom } from "@/lib/customer/hotel-availability";
import { cancellationLabel, formatMoney } from "@/lib/customer/offer";

const HotelGalleryDialog = lazy(() =>
  import("@/components/hotel/hotel-gallery-dialog").then((module) => ({
    default: module.HotelGalleryDialog,
  })),
);

export function RoomCard({
  roomId,
  title,
  description,
  tags,
  amenities,
  amenityCategories = {},
  amenityLabels = {},
  customAmenities = [],
  customAmenityCategories = {},
  rates = [],
  selectedChoice = "",
  onSelectRate,
  price,
  feesPaise = null,
  currency,
  timezone = "Asia/Kolkata",
  image,
  imageSrcSet,
  imageWidth,
  imageHeight,
  images,
  video,
  checking,
  disabled,
  selected,
  onSelect,
  cancellation,
  breakfastIncluded,
  guests,
  premium = false,
  priceLabel = "per night",
  from = false,
}: {
  roomId: string;
  title: string;
  description: string;
  tags: string[];
  amenities: string[];
  amenityCategories?: Record<string, string>;
  amenityLabels?: Record<string, string>;
  customAmenities?: string[];
  customAmenityCategories?: Record<string, string>;
  rates?: BookableRoom["rates"];
  selectedChoice?: string;
  onSelectRate?: (rateId: string) => void;
  price: number | null;
  feesPaise?: number | null;
  currency: string;
  timezone?: string;
  image: string | null;
  imageSrcSet?: string;
  imageWidth?: number;
  imageHeight?: number;
  images?: BookableRoom["images"];
  video?: { url: string; posterUrl: string } | null;
  checking: boolean;
  disabled: boolean;
  selected: boolean;
  onSelect: () => void;
  cancellation?: string | null;
  breakfastIncluded?: boolean;
  guests: number;
  premium?: boolean;
  priceLabel?: string;
  from?: boolean;
}) {
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [amenitiesOpen, setAmenitiesOpen] = useState(false);
  const closeGallery = useCallback(() => setGalleryIndex(null), []);
  const closeAmenities = useCallback(() => setAmenitiesOpen(false), []);

  const photoItems = useMemo<GalleryImage[]>(() => {
    if (images?.length) {
      return images.map((item, idx) => ({
        id: item.id,
        kind: "image",
        imageUrl: item.imageUrl,
        imageSrcSet: item.imageSrcSet ?? "",
        altText: item.altText || `${title} photo ${idx + 1}`,
      }));
    }
    if (image) {
      return [
        {
          id: `${roomId}-cover`,
          kind: "image",
          imageUrl: image,
          imageSrcSet: imageSrcSet ?? "",
          altText: title,
        },
      ];
    }
    return [];
  }, [images, image, imageSrcSet, roomId, title]);

  const mediaItems = useMemo<GalleryImage[]>(() => {
    const items: GalleryImage[] = [];
    if (video) {
      items.push({
        id: `${roomId}-video`,
        kind: "video",
        videoUrl: video.url,
        posterUrl: video.posterUrl,
        imageUrl: video.posterUrl,
        imageSrcSet: "",
        altText: `${title} room video`,
      });
    }
    return [...items, ...photoItems];
  }, [video, photoItems, roomId, title]);

  const photoCount = photoItems.length;
  const mediaBadgeLabel = video
    ? photoCount > 0
      ? `Video · ${photoCount} ${photoCount === 1 ? "photo" : "photos"}`
      : "Room video"
    : photoCount > 1
      ? `${photoCount} photos`
      : "View photo";

  const totalAmenities = amenities.length + customAmenities.length;

  return (
    <article
      onClick={() => {
        if (!disabled) onSelect();
      }}
      className={`relative flex flex-col rounded-2xl border p-4 sm:p-5 transition-all ${
        disabled ? "cursor-default" : "cursor-pointer"
      } ${
        selected
          ? "border-[var(--hk-navy)] bg-slate-50/70 shadow-md ring-2 ring-[var(--hk-navy)]/20"
          : premium
            ? "border-amber-300 bg-white hover:border-[var(--hk-navy)]/60 hover:shadow-md"
            : "border-slate-200/90 bg-white hover:border-slate-400 hover:shadow-md"
      }`}
    >
      {premium && (
        <span className="absolute right-0 top-0 rounded-bl-xl rounded-tr-2xl bg-[var(--hk-navy)] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white shadow-sm">
          PREMIUM
        </span>
      )}

      <div className="flex flex-col gap-5 md:flex-row">
        <div className="relative h-48 overflow-hidden rounded-xl bg-slate-100 md:h-auto md:min-h-[196px] md:w-64 md:shrink-0 lg:w-72">
          {mediaItems.length > 0 ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setGalleryIndex(0);
              }}
              aria-label={`View ${video ? "video and photos" : "photos"} for ${title}`}
              className="group/media relative block h-full w-full overflow-hidden text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-navy)]"
            >
              {video ? (
                <video
                  autoPlay
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  poster={video.posterUrl}
                  src={video.url}
                  className="h-full w-full object-cover transition duration-300 group-hover/media:scale-105"
                />
              ) : (
                image && (
                  <PublicMediaImage
                    src={image}
                    srcSet={imageSrcSet}
                    width={imageWidth}
                    height={imageHeight}
                    sizes="(min-width: 1024px) 288px, (min-width: 768px) 256px, 100vw"
                    alt={title}
                    className="h-full w-full object-cover transition duration-300 group-hover/media:scale-105"
                  />
                )
              )}
              <span className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-lg border border-white/60 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[var(--hk-navy)] shadow-sm backdrop-blur-md transition group-hover/media:bg-white">
                {video ? (
                  <Play className="h-3 w-3 fill-[var(--hk-navy)] text-[var(--hk-navy)]" />
                ) : (
                  <Images className="h-3 w-3 text-[var(--hk-navy)]" />
                )}
                {mediaBadgeLabel}
              </span>
            </button>
          ) : (
            <div className="flex h-full items-center justify-center bg-radial from-slate-100 to-slate-200">
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <BedDouble className="h-4 w-4" /> Photo unavailable
              </span>
            </div>
          )}
        </div>

        {galleryIndex !== null && (
          <Suspense
            fallback={
              <div
                role="status"
                className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/98 text-white"
              >
                <button type="button" onClick={closeGallery}>
                  Loading media… · Close
                </button>
              </div>
            }
          >
            <HotelGalleryDialog
              images={mediaItems}
              activeIndex={galleryIndex}
              propertyName={title}
              onIndexChange={setGalleryIndex}
              onClose={closeGallery}
            />
          </Suspense>
        )}

        {amenitiesOpen && (
          <RoomAmenitiesDialog
            roomTitle={title}
            amenities={amenities}
            amenityCategories={amenityCategories}
            amenityLabels={amenityLabels}
            customAmenities={customAmenities}
            customAmenityCategories={customAmenityCategories}
            onClose={closeAmenities}
          />
        )}

        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold text-[var(--hk-navy)] sm:text-xl">
                {title}
              </h3>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                <Users className="h-3.5 w-3.5 text-slate-500" />
                Up to {guests} guests
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 sm:text-sm">
              {description}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-lg bg-slate-100/90 px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  {tag}
                </span>
              ))}
            </div>

            {totalAmenities > 0 && (
              <div className="mt-3 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    ...amenities.map((code) =>
                      amenityDisplayName(code, amenityLabels),
                    ),
                    ...customAmenities,
                  ]
                    .slice(0, 4)
                    .map((name, index) => (
                      <span
                        key={`${name}-${index}`}
                        className="rounded-lg bg-slate-100 px-2.5 py-1"
                      >
                        {name}
                      </span>
                    ))}
                  {totalAmenities > 4 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAmenitiesOpen(true);
                      }}
                      className="inline-flex items-center px-1.5 py-1 font-semibold text-[var(--hk-navy)] underline-offset-2 hover:underline"
                    >
                      Show all {totalAmenities} room amenities
                    </button>
                  )}
                </div>
              </div>
            )}

            {!disabled && rates.length > 1 && onSelectRate && (
              <div
                className="mt-3.5 space-y-1.5 border-t border-slate-100 pt-3"
                onClick={(e) => e.stopPropagation()}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Available rate plans ({rates.length})
                </p>
                <div className="space-y-1.5">
                  {rates.map((rate) => {
                    const isRateSelected =
                      selectedChoice === `${roomId}:${rate.id}`;
                    const rateCancel = rate.cancellationTerms
                      ? cancellationLabel(rate.cancellationTerms, timezone)
                      : null;
                    return (
                      <button
                        key={rate.id}
                        type="button"
                        aria-pressed={isRateSelected}
                        onClick={() => onSelectRate(rate.id)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition ${
                          isRateSelected
                            ? "border-[var(--hk-navy)] bg-white ring-1 ring-[var(--hk-navy)]"
                            : "border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-white"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--hk-navy)]">
                            {rate.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {rate.paymentMode === "deposit"
                              ? rate.totalPaise != null
                                ? `Pay now ${formatMoney(rate.payableNowPaise ?? null, currency)} · balance ${formatMoney(rate.balanceDuePaise ?? null, currency)}`
                                : "Deposit payment"
                              : rate.paymentMode === "pay_at_property"
                                ? "Pay at property"
                                : "Pay online"}
                            {rateCancel ? ` · ${rateCancel}` : ""}
                            {rate.breakfastIncluded ? " · Breakfast included" : ""}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs font-extrabold text-[var(--hk-navy)]">
                          {from && "From "}
                          {formatMoney(
                            rate.subtotalPaise ??
                              rate.totalPaise ??
                              rate.basePricePaise,
                            currency,
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-3.5">
        <div>
          <p className="text-xl font-black text-[var(--hk-navy)] sm:text-2xl">
            {from && "From "}
            {checking ? (
              <span
                aria-label="Checking room price"
                className="inline-block h-7 w-24 animate-pulse rounded bg-slate-100 motion-reduce:animate-none"
              />
            ) : (
              formatMoney(price, currency)
            )}{" "}
            <span className="text-xs font-normal text-slate-400">
              {priceLabel}
              {!checking && feesPaise != null && feesPaise > 0
                ? ` · +${formatMoney(feesPaise, currency)} taxes & fees`
                : ""}
            </span>
          </p>
          {cancellation ? (
            <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-emerald-600">
              <Check className="h-3.5 w-3.5 stroke-[3]" />
              {cancellation}
            </p>
          ) : (
            <p className="mt-0.5 text-xs font-medium text-slate-400">
              Cancellation terms shown at checkout
            </p>
          )}
          {breakfastIncluded && (
            <p className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <Coffee className="h-3.5 w-3.5" />
              Breakfast included
            </p>
          )}
        </div>

        <button
          type="button"
          aria-pressed={selected}
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          className={`inline-flex items-center justify-center rounded-xl px-6 py-2.5 text-xs font-bold shadow-xs transition-all active:scale-[0.98] ${
            selected
              ? "bg-[var(--hk-navy)] text-white shadow-sm ring-2 ring-[var(--hk-navy)]/20"
              : "border border-slate-300 bg-white text-slate-800 hover:border-[var(--hk-navy)] hover:bg-slate-50 hover:text-[var(--hk-navy)]"
          }`}
        >
          {selected ? "Selected" : "Select"}
        </button>
      </div>
    </article>
  );
}
