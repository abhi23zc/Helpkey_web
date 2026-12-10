"use client";
import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { PublicMediaImage } from "@/components/shared/public-media-image";
import { useDialog } from "@/components/shared/use-dialog";

export type GalleryImage = {
  id: string;
  imageUrl: string;
  imageSrcSet: string;
  altText: string;
  kind?: "image" | "video";
  videoUrl?: string;
  posterUrl?: string;
};

export function HotelGalleryDialog({
  images,
  activeIndex,
  propertyName,
  onIndexChange,
  onClose,
}: {
  images: GalleryImage[];
  activeIndex: number;
  propertyName: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const dialogRef = useDialog(true, onClose);
  const activeImage = images[activeIndex];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft")
        onIndexChange((activeIndex - 1 + images.length) % images.length);
      if (event.key === "ArrowRight")
        onIndexChange((activeIndex + 1) % images.length);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, images.length, onIndexChange, onClose]);

  useEffect(() => {
    const adjacent = new Set([
      (activeIndex + 1) % images.length,
      (activeIndex - 1 + images.length) % images.length,
    ]);
    adjacent.delete(activeIndex);
    const preloaders = [...adjacent].flatMap((index) => {
      const item = images[index];
      if (!item || item.kind === "video") return [];
      const preload = new window.Image();
      preload.sizes = "100vw";
      preload.srcset = item.imageSrcSet ?? "";
      preload.src = item.imageUrl;
      return [preload];
    });
    return () => {
      preloaders.forEach((preload) => {
        preload.srcset = "";
        preload.removeAttribute("src");
      });
    };
  }, [activeIndex, images]);

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`${propertyName} photo gallery`}
      onClick={(event) => {
        event.stopPropagation();
      }}
      className="fixed inset-0 z-[70] flex flex-col bg-[#040f1f]/98 p-4 text-white backdrop-blur-sm sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4">
        <p className="text-sm font-semibold">
          <span className="mr-2 text-white/75">{propertyName}</span>
          <span>
            {activeIndex + 1} of {images.length}
          </span>
        </p>
        <button
          type="button"
          onClick={() => onClose()}
          aria-label="Close photo gallery"
          className="rounded-full p-2 transition hover:bg-white/15"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="relative mx-auto flex min-h-0 w-full max-w-6xl flex-1 items-center justify-center py-4">
        {activeImage.kind === "video" && activeImage.videoUrl ? (
          <video
            key={activeImage.id}
            autoPlay
            muted
            loop
            playsInline
            poster={activeImage.posterUrl}
            src={activeImage.videoUrl}
            className="max-h-full max-w-full rounded-xl bg-black"
          />
        ) : (
          <PublicMediaImage
            src={activeImage.imageUrl}
            srcSet={activeImage.imageSrcSet}
            alt={activeImage.altText || propertyName}
            sizes="100vw"
            loading="eager"
            className="max-h-full max-w-full rounded-xl object-contain"
          />
        )}
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={() =>
                onIndexChange((activeIndex - 1 + images.length) % images.length)
              }
              aria-label="Previous photo"
              className="absolute left-0 rounded-full bg-black/45 p-3 transition hover:bg-black/70"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={() => onIndexChange((activeIndex + 1) % images.length)}
              aria-label="Next photo"
              className="absolute right-0 rounded-full bg-black/45 p-3 transition hover:bg-black/70"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      <div className="mx-auto flex w-full max-w-6xl gap-2 overflow-x-auto py-2">
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            onClick={() => onIndexChange(index)}
            aria-label={
              image.kind === "video"
                ? `Show video ${index + 1}`
                : `Show photo ${index + 1}`
            }
            className={`relative h-16 w-20 shrink-0 overflow-hidden rounded-md border-2 ${
              index === activeIndex
                ? "border-white"
                : "border-transparent opacity-65 hover:opacity-100"
            }`}
          >
            <PublicMediaImage
              src={image.posterUrl || image.imageUrl}
              srcSet={image.imageSrcSet}
              alt=""
              sizes="80px"
              className="h-full w-full object-cover"
            />
            {image.kind === "video" && (
              <span className="absolute inset-0 grid place-items-center bg-black/35">
                <Play className="h-5 w-5 fill-white text-white" />
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
