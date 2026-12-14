"use client";

import { lazy, memo, Suspense, useCallback, useMemo, useState } from "react";
import { Hotel, Images, Play } from "lucide-react";
import { PublicMediaImage } from "@/components/shared/public-media-image";
import type { CatalogDetailProperty } from "@/lib/customer/catalog";

const HotelGalleryDialog = lazy(() =>
  import("@/components/hotel/hotel-gallery-dialog").then((module) => ({
    default: module.HotelGalleryDialog,
  })),
);

export const Gallery = memo(function Gallery({
  property,
}: {
  property: CatalogDetailProperty;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const closeGallery = useCallback(() => setActiveIndex(null), []);
  const images = useMemo(
    () =>
      property.images.length
        ? property.images
        : property.coverImageUrl
          ? [
              {
                id: "cover",
                imageUrl: property.coverImageUrl,
                imageSrcSet: property.coverImageSrcSet,
                altText: property.name,
              },
            ]
          : [],
    [property],
  );
  const galleryItems = useMemo(() => {
    const video = property.video ? { id: "hotel-video", kind: "video" as const, imageUrl: property.video.posterUrl, imageSrcSet: "", altText: `${property.name} video`, videoUrl: property.video.url, posterUrl: property.video.posterUrl } : null;
    return video ? (images.length ? [images[0], video, ...images.slice(1)] : [video]) : images;
  }, [images, property.video, property.name]);

  if (!galleryItems.length) {
    return (
      <section
        aria-label="Property photos"
        className="flex h-72 items-center justify-center rounded-2xl bg-[var(--hk-surface-muted)] text-[var(--hk-muted)]"
      >
        <span className="flex items-center gap-2">
          <Hotel className="h-9 w-9" /> Photo unavailable
        </span>
      </section>
    );
  }

  return (
    <>
      <section
        aria-label="Property photos"
        className="grid grid-cols-2 gap-3 [grid-auto-rows:130px] sm:grid-cols-4 sm:[grid-auto-rows:150px] lg:[grid-auto-rows:175px]"
      >
        {galleryItems.slice(0, 5).map((image, index) => (
          <button
            key={image.id}
            type="button"
            onClick={() => setActiveIndex(index)}
            className={`group relative overflow-hidden rounded-2xl bg-[var(--hk-surface-muted)] text-left shadow-[var(--hk-shadow-soft)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-navy)] ${
              index === 0 ? "col-span-2 row-span-2" : ("kind" in image && image.kind === "video") ? "col-span-2 sm:col-span-1" : "hidden sm:block"
            }`}
          >
            <PublicMediaImage
              src={image.imageUrl}
              srcSet={image.imageSrcSet}
              alt={image.altText || `${property.name} photo ${index + 1}`}
              sizes={
                index === 0
                  ? "(min-width: 1280px) 600px, (min-width: 1024px) 50vw, (min-width: 640px) 50vw, 100vw"
                  : "(min-width: 1280px) 294px, (min-width: 1024px) 25vw, 25vw"
              }
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "auto"}
              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
            />
            {"kind" in image && image.kind === "video" && <span className="absolute inset-0 flex items-center justify-center bg-black/20"><span className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-950/80 text-white"><Play className="h-6 w-6 fill-white" /></span><span className="sr-only">Play hotel video</span></span>}
            {index === 0 && images.length > 0 && (
              <span className="absolute bottom-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-xl border border-white/60 bg-white/95 px-3.5 py-2 text-xs font-bold text-[var(--hk-navy)] shadow-md backdrop-blur-md transition group-hover:bg-white group-hover:shadow-lg">
                <Images className="h-3.5 w-3.5 text-[var(--hk-navy)]" />
                View all {images.length}{" "}
                {images.length === 1 ? "photo" : "photos"}
              </span>
            )}
          </button>
        ))}
      </section>

      {activeIndex !== null && (
        <Suspense
          fallback={
            <div
              role="status"
              className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/98 text-white"
            >
              <button type="button" onClick={() => setActiveIndex(null)}>
                Loading photos… · Close
              </button>
            </div>
          }
        >
          <HotelGalleryDialog
            images={galleryItems}
            activeIndex={activeIndex}
            propertyName={property.name}
            onIndexChange={setActiveIndex}
            onClose={closeGallery}
          />
        </Suspense>
      )}
    </>
  );
});
