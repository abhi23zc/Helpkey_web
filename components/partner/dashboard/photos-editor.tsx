"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bath,
  BedDouble,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { requestJson, uploadErrorMessage, uploadPropertyPhoto } from "@/lib/partner/upload-client";
import {
  isRoomPhoto,
  photoRequirements,
  propertyPhotoCategories as PHOTO_CATEGORIES,
  type PropertyPhotoCategory,
} from "@/lib/partner/photo-requirements";
import type { ListingMutations, ListingResponse } from "./use-property-listing";

const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const ACCEPTED_PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PHOTO_CATEGORY_LABELS = Object.fromEntries(
  PHOTO_CATEGORIES.map((item) => [item.value, item.label]),
) as Record<(typeof PHOTO_CATEGORIES)[number]["value"], string>;

type LocalPhotoStatus = "queued" | "uploading" | "processing" | "uploaded" | "failed";
type LocalPhoto = {
  id: string;
  file: File;
  category: PropertyPhotoCategory;
  roomTypeId?: string | null;
  previewUrl: string;
  status: LocalPhotoStatus;
  progress: number;
  error?: string;
};

type PhotosEditorProps = {
  propertyId: string;
  listing: ListingResponse;
  onSaved: () => void;
  mutations: ListingMutations;
  onBusyChange?: (busy: boolean) => void;
};

type PhotoItem = ListingResponse["media"][number];

export function PhotosEditor({
  propertyId,
  listing,
  onSaved,
  mutations,
  onBusyChange,
}: PhotosEditorProps) {
  const [globalCategory, setGlobalCategory] = useState<PropertyPhotoCategory>("exterior");
  const [globalRoomTypeId, setGlobalRoomTypeId] = useState(
    () => listing.roomTypes[0]?.id ?? "",
  );
  const [queue, setQueue] = useState<LocalPhoto[]>([]);
  const [notice, setNotice] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [activeUploads, setActiveUploads] = useState(0);
  const [coverPendingId, setCoverPendingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<PhotoItem | null>(null);
  const [showChecklistDetails, setShowChecklistDetails] = useState(false);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const targetedFileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<{
    category: PropertyPhotoCategory;
    roomTypeId: string | null;
  }>({
    category: "exterior",
    roomTypeId: null,
  });

  useEffect(() => {
    onBusyChange?.(
      activeUploads > 0 || coverPendingId !== null || removingId !== null,
    );
  }, [activeUploads, coverPendingId, removingId, onBusyChange]);

  const photos = useMemo(
    () => listing.media.filter((m) => m.kind === "property_image"),
    [listing.media],
  );

  const coverMediaId = listing.property.coverMediaId;
  const photoCheck = useMemo(
    () => photoRequirements(listing.media, listing.roomTypes, coverMediaId),
    [listing.media, listing.roomTypes, coverMediaId],
  );

  // Pending/unapproved photos only have a private object; sign short-lived
  // previews so the editor can show them instead of a placeholder.
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const fetchedPreviewIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    const missing = photos
      .filter(
        (photo) => !photo.imageUrl && !fetchedPreviewIds.current.has(photo.id),
      )
      .map((photo) => photo.id);
    if (!missing.length) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      const batches: string[][] = [];
      for (let index = 0; index < missing.length; index += 20)
        batches.push(missing.slice(index, index + 20));
      void (async () => {
        for (const batch of batches) {
          const search = batch
            .map((id) => `id=${encodeURIComponent(id)}`)
            .join("&");
          const response = await fetch(
            `/api/partner/properties/${propertyId}/media/preview-urls?${search}`,
            { cache: "no-store" },
          );
          const json = await response.json();
          if (!response.ok)
            throw new Error(json.error ?? "Unable to load previews.");
          if (cancelled) return;
          batch.forEach((id) => fetchedPreviewIds.current.add(id));
          const previews = Array.isArray(json.previews)
            ? (json.previews as { id: string; url: string }[])
            : [];
          setPreviewUrls((current) => ({
            ...current,
            ...Object.fromEntries(previews.map((item) => [item.id, item.url])),
          }));
        }
      })().catch(() => {
        // Keep the placeholder; a reload retries the signed previews.
      });
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [propertyId, photos]);

  const { propertyPhotos, roomGroupedPhotos } = useMemo(() => {
    const activeRooms = listing.roomTypes.filter(
      (r) => !["paused", "archived"].includes(r.status ?? "active"),
    );
    const roomMap = new Map<
      string,
      { bedroom: PhotoItem[]; bathroom: PhotoItem[]; other: PhotoItem[] }
    >();

    for (const room of activeRooms) {
      roomMap.set(room.id, { bedroom: [], bathroom: [], other: [] });
    }

    const unassignedProperty: PhotoItem[] = [];

    for (const photo of photos) {
      const assignedRoomId = photo.roomTypeId;
      if (assignedRoomId && roomMap.has(assignedRoomId)) {
        const roomBucket = roomMap.get(assignedRoomId)!;
        if (photo.category === "room") {
          roomBucket.bedroom.push(photo);
        } else if (photo.category === "bathroom") {
          roomBucket.bathroom.push(photo);
        } else {
          roomBucket.other.push(photo);
        }
      } else if (photo.category === "room" || photo.category === "bathroom") {
        const linkedRoom = activeRooms.find((r) =>
          r.mediaIds?.includes(photo.id),
        );
        if (linkedRoom && roomMap.has(linkedRoom.id)) {
          const roomBucket = roomMap.get(linkedRoom.id)!;
          if (photo.category === "room") roomBucket.bedroom.push(photo);
          else roomBucket.bathroom.push(photo);
        } else {
          unassignedProperty.push(photo);
        }
      } else {
        unassignedProperty.push(photo);
      }
    }

    const roomGroups = activeRooms.map((room) => ({
      room,
      ...roomMap.get(room.id)!,
      totalCount:
        (roomMap.get(room.id)?.bedroom.length ?? 0) +
        (roomMap.get(room.id)?.bathroom.length ?? 0) +
        (roomMap.get(room.id)?.other.length ?? 0),
    }));

    return {
      propertyPhotos: unassignedProperty,
      roomGroupedPhotos: roomGroups,
    };
  }, [photos, listing.roomTypes]);

  const updateQueueItem = (id: string, patch: Partial<LocalPhoto>) => {
    setQueue((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const uploadOne = async (item: LocalPhoto): Promise<boolean> => {
    updateQueueItem(item.id, {
      status: "uploading",
      progress: 1,
      error: undefined,
    });
    setActiveUploads((count) => count + 1);
    try {
      const finalized = await uploadPropertyPhoto(
        propertyId,
        item.file,
        item.category,
        (progress) => updateQueueItem(item.id, { progress }),
        item.roomTypeId,
      );
      updateQueueItem(item.id, { status: "processing", progress: 100 });
      if (finalized.media) {
        mutations.addMedia(
          finalized.media as ListingResponse["media"][number],
          finalized.coverMediaId ?? undefined,
        );
      }
      updateQueueItem(item.id, { status: "uploaded", progress: 100 });
      window.setTimeout(() => {
        URL.revokeObjectURL(item.previewUrl);
        setQueue((current) =>
          current.filter((queued) => queued.id !== item.id),
        );
      }, 700);
      return true;
    } catch (cause) {
      updateQueueItem(item.id, {
        status: "failed",
        error: uploadErrorMessage(cause),
        progress: 0,
      });
      return false;
    } finally {
      setActiveUploads((count) => Math.max(0, count - 1));
    }
  };

  const runQueue = async (items: LocalPhoto[]) => {
    let cursor = 0;
    const results: boolean[] = [];
    const worker = async () => {
      while (cursor < items.length) {
        const item = items[cursor++];
        results.push(await uploadOne(item));
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(3, items.length) }, () => worker()),
    );
    const uploaded = results.filter(Boolean).length;
    const failed = results.length - uploaded;
    if (uploaded > 0) onSaved();
    if (failed > 0) {
      setNotice({
        type: "error",
        text: `${uploaded} photo${uploaded === 1 ? "" : "s"} uploaded, ${failed} failed. Retry the failed files.`,
      });
    } else if (uploaded > 0) {
      setNotice({
        type: "success",
        text: `${uploaded} photo${uploaded === 1 ? "" : "s"} uploaded successfully.`,
      });
    }
  };

  const handleFiles = (
    files: File[],
    targetCategory: PropertyPhotoCategory = globalCategory,
    targetRoomTypeId: string | null = isRoomPhoto(targetCategory)
      ? globalRoomTypeId
      : null,
  ) => {
    if (!files.length) return;
    if (isRoomPhoto(targetCategory) && !targetRoomTypeId) {
      setNotice({
        type: "error",
        text: "Please select a room type before uploading bedroom or bathroom photos.",
      });
      return;
    }

    const nextItems: LocalPhoto[] = files.map((file, index) => {
      const valid =
        ACCEPTED_PHOTO_TYPES.has(file.type) && file.size <= MAX_PHOTO_BYTES;
      return {
        id: `${Date.now()}-${index}-${file.name}`,
        file,
        category: targetCategory,
        roomTypeId: isRoomPhoto(targetCategory) ? targetRoomTypeId : null,
        previewUrl: URL.createObjectURL(file),
        status: valid ? "queued" : "failed",
        progress: 0,
        error: valid ? undefined : "Use JPG, PNG, or WebP images up to 12 MB.",
      };
    });

    setQueue((current) => [...current, ...nextItems]);
    const validItems = nextItems.filter((item) => item.status === "queued");
    if (validItems.length) void runQueue(validItems);
  };

  const triggerTargetedUpload = (
    category: PropertyPhotoCategory,
    roomTypeId: string | null = null,
  ) => {
    uploadTargetRef.current = { category, roomTypeId };
    if (targetedFileInputRef.current) {
      targetedFileInputRef.current.value = "";
      targetedFileInputRef.current.click();
    }
  };

  const onTargetedFileInputChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length) {
      handleFiles(
        files,
        uploadTargetRef.current.category,
        uploadTargetRef.current.roomTypeId,
      );
    }
  };

  const retryQueueItem = (item: LocalPhoto) => {
    updateQueueItem(item.id, {
      status: "queued",
      progress: 0,
      error: undefined,
    });
    void runQueue([{ ...item, status: "queued", progress: 0, error: undefined }]);
  };

  const removeQueueItem = (item: LocalPhoto) => {
    URL.revokeObjectURL(item.previewUrl);
    setQueue((current) => current.filter((queued) => queued.id !== item.id));
  };

  const setCover = async (mediaId: string) => {
    if (coverPendingId) return;
    setCoverPendingId(mediaId);
    mutations.setCoverMedia(mediaId);
    try {
      await requestJson(
        `/api/partner/properties/${propertyId}/media/${mediaId}`,
        { makeCover: true },
        "PATCH",
      );
      setNotice({ type: "success", text: "Cover photo updated." });
    } catch {
      mutations.reload();
      setNotice({
        type: "error",
        text: "Unable to update cover photo. Reloading...",
      });
    } finally {
      setCoverPendingId(null);
    }
  };

  const removeSavedPhoto = async (mediaId: string) => {
    if (
      !window.confirm(
        "Remove this photo permanently? This action cannot be undone.",
      )
    )
      return;
    setRemovingId(mediaId);
    try {
      const result = await requestJson<{ coverMediaId: string | null }>(
        `/api/partner/properties/${propertyId}/media/${mediaId}`,
        undefined,
        "DELETE",
      );
      mutations.removeMedia(mediaId, result.coverMediaId);
      setNotice({ type: "info", text: "Photo removed." });
    } catch (cause) {
      setNotice({ type: "error", text: uploadErrorMessage(cause) });
    } finally {
      setRemovingId(null);
    }
  };

  const actionableMissing = useMemo(() => {
    const missingChecks = photoCheck.checks.filter((check) => !check.complete);
    const hasSpecificAction = missingChecks.some(
      (c) =>
        c.key === "exterior" ||
        c.key.endsWith("_room") ||
        c.key.endsWith("_bathroom"),
    );

    return missingChecks
      .filter((check) => !(check.key === "minimum" && hasSpecificAction))
      .map((check) => {
        if (check.key === "exterior") {
          return {
            key: check.key,
            actionLabel: "Add Exterior Photo",
            onClick: () => triggerTargetedUpload("exterior", null),
          };
        }
        for (const room of listing.roomTypes) {
          if (check.key === `${room.id}_room`) {
            return {
              key: check.key,
              actionLabel: `Add ${room.name} Bedroom`,
              onClick: () => triggerTargetedUpload("room", room.id),
            };
          }
          if (check.key === `${room.id}_bathroom`) {
            return {
              key: check.key,
              actionLabel: `Add ${room.name} Bathroom`,
              onClick: () => triggerTargetedUpload("bathroom", room.id),
            };
          }
        }
        if (check.key === "cover") {
          return {
            key: check.key,
            actionLabel: "Pick a Cover photo below",
            onClick: null,
          };
        }
        return {
          key: check.key,
          actionLabel: `Add ${Math.max(1, photoCheck.minimum - photoCheck.photos.length)} More Photo${photoCheck.minimum - photoCheck.photos.length === 1 ? "" : "s"}`,
          onClick: () => triggerTargetedUpload("additional", null),
        };
      });
  }, [
    photoCheck.checks,
    photoCheck.minimum,
    photoCheck.photos.length,
    listing.roomTypes,
  ]);

  const progressPct = Math.min(
    100,
    Math.round((photoCheck.photos.length / Math.max(1, photoCheck.minimum)) * 100),
  );
  const completedChecks = photoCheck.checks.filter((c) => c.complete).length;

  return (
    <div className="space-y-6">
      <input
        ref={targetedFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={onTargetedFileInputChange}
      />

      {notice ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-semibold shadow-2xs ${
            notice.type === "success"
              ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
              : notice.type === "error"
                ? "border border-rose-200 bg-rose-50 text-rose-800"
                : "border border-slate-200 bg-slate-50 text-slate-700"
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-400 hover:text-slate-700"
            aria-label="Dismiss notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* Summary & Progress Header */}
      <div className="rounded-2xl border border-[#E6E2DA] bg-[#FCFBF8] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#061224]">
                Photo Readiness
              </h3>
              {photoCheck.complete ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" /> Ready for guests
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#ead59f] bg-[#FBF3DF] px-2.5 py-0.5 text-[11px] font-bold text-[#9a6b18]">
                  <AlertTriangle className="h-3 w-3" /> {photoCheck.missing.length} item
                  {photoCheck.missing.length === 1 ? "" : "s"} needed
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="h-2 flex-1 max-w-xs overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    photoCheck.complete ? "bg-emerald-600" : "bg-[#C6973E]"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-xs font-semibold text-slate-600">
                {photoCheck.photos.length} of {photoCheck.minimum} minimum photos
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowChecklistDetails((prev) => !prev)}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 self-start rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 sm:self-center"
          >
            <span>
              Checklist ({completedChecks}/{photoCheck.checks.length})
            </span>
            {showChecklistDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {!photoCheck.complete && actionableMissing.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-[#E6E2DA] pt-3">
            <span className="text-xs font-semibold text-slate-600">
              Quick fix:
            </span>
            {actionableMissing.map((item) =>
              item.onClick ? (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#061224] px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#0c1f3b]"
                >
                  <Plus className="h-3.5 w-3.5 text-[#FED88B]" />
                  <span>{item.actionLabel}</span>
                </button>
              ) : (
                <span
                  key={item.key}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#ead59f] bg-white px-3 py-1.5 text-xs font-semibold text-[#9a6b18]"
                >
                  <Star className="h-3.5 w-3.5 fill-current" />
                  <span>{item.actionLabel}</span>
                </span>
              ),
            )}
          </div>
        ) : null}

        {showChecklistDetails ? (
          <div className="grid grid-cols-1 gap-2 border-t border-[#E6E2DA] pt-3 text-xs sm:grid-cols-2 md:grid-cols-3">
            {photoCheck.checks.map((check) => (
              <div
                key={check.key}
                className={`flex items-center gap-2 rounded-xl border p-2.5 ${
                  check.complete
                    ? "border-emerald-200/80 bg-emerald-50/60 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-600"
                }`}
              >
                {check.complete ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-slate-400" />
                )}
                <span className="truncate font-medium">{check.label}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Upload Queue */}
      {queue.length > 0 ? (
        <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[#c89b3c]" />
              <p className="text-xs font-bold text-[#061224]">
                Uploading {queue.length} photo{queue.length === 1 ? "" : "s"}
              </p>
            </div>
            {activeUploads > 0 ? (
              <span className="text-[11px] font-semibold text-slate-500">
                {activeUploads} active
              </span>
            ) : null}
          </div>
          <div className="divide-y divide-slate-100">
            {queue.map((item) => (
              <div key={item.id} className="flex items-center gap-3 py-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-[#061224]">
                    {item.file.name}
                  </p>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#9a6b18]">
                    {PHOTO_CATEGORY_LABELS[item.category]}
                  </p>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        item.status === "failed"
                          ? "bg-rose-500"
                          : item.status === "uploaded"
                            ? "bg-emerald-500"
                            : "bg-[#c89b3c]"
                      }`}
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  <p
                    className={`mt-0.5 text-[10px] font-semibold ${
                      item.status === "failed"
                        ? "text-rose-600"
                        : item.status === "uploaded"
                          ? "text-emerald-600"
                          : "text-slate-500"
                    }`}
                  >
                    {item.status === "queued"
                      ? "Queued…"
                      : item.status === "uploading"
                        ? `Uploading ${item.progress}%`
                        : item.status === "processing"
                          ? "Saving…"
                          : item.status === "uploaded"
                            ? "Uploaded"
                            : item.error}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {item.status === "failed" ? (
                    <button
                      type="button"
                      onClick={() => retryQueueItem(item)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#061224] hover:bg-slate-50"
                    >
                      Retry
                    </button>
                  ) : null}
                  {item.status === "failed" || item.status === "queued" ? (
                    <button
                      type="button"
                      onClick={() => removeQueueItem(item)}
                      className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* SECTION 1: Property & Exterior Spaces */}
      <section
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
        aria-label="Property and Exterior Photos"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#061224]">
              <Building2 className="h-4 w-4 text-[#c89b3c]" /> Property &amp;
              Common Areas
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Exterior entrance (required), reception, dining, and shared spaces.
            </p>
          </div>

          <button
            type="button"
            onClick={() =>
              triggerTargetedUpload(
                photos.some((p) => p.category === "exterior")
                  ? "additional"
                  : "exterior",
                null,
              )
            }
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#061224] transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5 text-[#c89b3c]" />
            <span>
              {photos.some((p) => p.category === "exterior")
                ? "Add Property Photo"
                : "Add Exterior Photo"}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {!photos.some((p) => p.category === "exterior") ? (
            <EmptySlotCard
              title="Exterior / Entrance"
              subtitle="Required for listing"
              icon={<Building2 className="h-5 w-5" />}
              highlight
              isDragOver={dragOverTarget === "exterior"}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverTarget("exterior");
              }}
              onDragLeave={() => setDragOverTarget(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverTarget(null);
                handleFiles(Array.from(e.dataTransfer.files), "exterior", null);
              }}
              onClick={() => triggerTargetedUpload("exterior", null)}
            />
          ) : null}

          {propertyPhotos.map((photo) => (
            <PhotoCard
              key={photo.id}
              photo={photo}
              previewUrl={previewUrls[photo.id]}
              categoryLabel={
                PHOTO_CATEGORY_LABELS[photo.category as PropertyPhotoCategory] ||
                "Property"
              }
              isCover={photo.id === coverMediaId || photo.isCover}
              isCoverPending={coverPendingId === photo.id}
              isRemoving={removingId === photo.id}
              onSetCover={() => void setCover(photo.id)}
              onRemove={() => void removeSavedPhoto(photo.id)}
              onEdit={() => setEditingPhoto(photo)}
            />
          ))}
        </div>
      </section>

      {/* SECTION 2: Room-by-Room Galleries */}
      <section className="space-y-4" aria-label="Room Photo Galleries">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#061224]">
            <BedDouble className="h-4 w-4 text-[#c89b3c]" /> Room Photos
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Each room type needs at least 1 bedroom photo and 1 bathroom photo.
          </p>
        </div>

        <div className="space-y-4">
          {roomGroupedPhotos.map(
            ({ room, bedroom, bathroom, other, totalCount }) => {
              const hasBedroom = bedroom.length > 0;
              const hasBathroom = bathroom.length > 0;
              const isRoomComplete = hasBedroom && hasBathroom;

              return (
                <div
                  key={room.id}
                  className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-[#061224]">
                        <BedDouble className="h-4 w-4" />
                      </span>
                      <div>
                        <h3 className="text-sm font-bold text-[#061224]">
                          {room.name}
                        </h3>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-slate-500">
                            {totalCount} photo{totalCount === 1 ? "" : "s"}
                          </span>
                          <span className="text-slate-300">•</span>
                          {isRoomComplete ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#9a6b18]">
                              <AlertTriangle className="h-3.5 w-3.5" /> Missing{" "}
                              {!hasBedroom && !hasBathroom
                                ? "bedroom & bathroom"
                                : !hasBedroom
                                  ? "bedroom"
                                  : "bathroom"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => triggerTargetedUpload("room", room.id)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#061224] transition-colors hover:border-slate-300 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#c89b3c]" />
                        <span>Bedroom</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          triggerTargetedUpload("bathroom", room.id)
                        }
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-[#061224] transition-colors hover:border-slate-300 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#c89b3c]" />
                        <span>Bathroom</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                    {hasBedroom ? (
                      bedroom.map((photo) => (
                        <PhotoCard
                          key={photo.id}
                          photo={photo}
                          previewUrl={previewUrls[photo.id]}
                          categoryLabel="Bedroom"
                          isCover={photo.id === coverMediaId || photo.isCover}
                          isCoverPending={coverPendingId === photo.id}
                          isRemoving={removingId === photo.id}
                          onSetCover={() => void setCover(photo.id)}
                          onRemove={() => void removeSavedPhoto(photo.id)}
                          onEdit={() => setEditingPhoto(photo)}
                        />
                      ))
                    ) : (
                      <EmptySlotCard
                        title="Bedroom Photo"
                        subtitle="Required for this room"
                        icon={<BedDouble className="h-5 w-5" />}
                        highlight
                        isDragOver={dragOverTarget === `${room.id}_room`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverTarget(`${room.id}_room`);
                        }}
                        onDragLeave={() => setDragOverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverTarget(null);
                          handleFiles(
                            Array.from(e.dataTransfer.files),
                            "room",
                            room.id,
                          );
                        }}
                        onClick={() => triggerTargetedUpload("room", room.id)}
                      />
                    )}

                    {hasBathroom ? (
                      bathroom.map((photo) => (
                        <PhotoCard
                          key={photo.id}
                          photo={photo}
                          previewUrl={previewUrls[photo.id]}
                          categoryLabel="Bathroom"
                          isCover={photo.id === coverMediaId || photo.isCover}
                          isCoverPending={coverPendingId === photo.id}
                          isRemoving={removingId === photo.id}
                          onSetCover={() => void setCover(photo.id)}
                          onRemove={() => void removeSavedPhoto(photo.id)}
                          onEdit={() => setEditingPhoto(photo)}
                        />
                      ))
                    ) : (
                      <EmptySlotCard
                        title="Bathroom Photo"
                        subtitle="Required for this room"
                        icon={<Bath className="h-5 w-5" />}
                        highlight
                        isDragOver={dragOverTarget === `${room.id}_bathroom`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverTarget(`${room.id}_bathroom`);
                        }}
                        onDragLeave={() => setDragOverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverTarget(null);
                          handleFiles(
                            Array.from(e.dataTransfer.files),
                            "bathroom",
                            room.id,
                          );
                        }}
                        onClick={() =>
                          triggerTargetedUpload("bathroom", room.id)
                        }
                      />
                    )}

                    {other.map((photo) => (
                      <PhotoCard
                        key={photo.id}
                        photo={photo}
                        previewUrl={previewUrls[photo.id]}
                        categoryLabel={
                          PHOTO_CATEGORY_LABELS[
                            photo.category as PropertyPhotoCategory
                          ] || "Room"
                        }
                        isCover={photo.id === coverMediaId || photo.isCover}
                        isCoverPending={coverPendingId === photo.id}
                        isRemoving={removingId === photo.id}
                        onSetCover={() => void setCover(photo.id)}
                        onRemove={() => void removeSavedPhoto(photo.id)}
                        onEdit={() => setEditingPhoto(photo)}
                      />
                    ))}
                  </div>
                </div>
              );
            },
          )}
        </div>
      </section>

      {/* SECTION 3: Drag & Drop Upload Area */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverTarget("global");
        }}
        onDragLeave={() => setDragOverTarget(null)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverTarget(null);
          handleFiles(
            Array.from(e.dataTransfer.files),
            globalCategory,
            isRoomPhoto(globalCategory) ? globalRoomTypeId : null,
          );
        }}
        className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
          dragOverTarget === "global"
            ? "border-[#c89b3c] bg-amber-50/60"
            : "border-slate-200 bg-slate-50/70 hover:border-[#c89b3c]"
        }`}
      >
        <div className="mx-auto max-w-md space-y-3">
          <div className="mx-auto grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-2xs">
            <Upload className="h-5 w-5 text-[#c89b3c]" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#061224]">
              Drag &amp; drop photos here, or browse from your device
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              JPG, PNG or WebP up to 12 MB each · Multiple files supported
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <span>Category:</span>
              <select
                value={globalCategory}
                onChange={(e) =>
                  setGlobalCategory(e.target.value as PropertyPhotoCategory)
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#c89b3c]"
              >
                {PHOTO_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            {isRoomPhoto(globalCategory) ? (
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <span>Room:</span>
                <select
                  value={globalRoomTypeId}
                  onChange={(e) => setGlobalRoomTypeId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#c89b3c]"
                >
                  <option value="">Select room</option>
                  {listing.roomTypes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          <label className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#0c1f3b]">
            <Plus className="h-4 w-4 text-[#FED88B]" />
            <span>Choose Photos</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              disabled={activeUploads > 0}
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files ?? []);
                e.currentTarget.value = "";
                handleFiles(
                  files,
                  globalCategory,
                  isRoomPhoto(globalCategory) ? globalRoomTypeId : null,
                );
              }}
            />
          </label>
        </div>
      </section>

      {editingPhoto ? (
        <EditPhotoModal
          propertyId={propertyId}
          photo={editingPhoto}
          previewUrl={previewUrls[editingPhoto.id]}
          rooms={listing.roomTypes}
          onClose={() => setEditingPhoto(null)}
          onSaved={async () => {
            setEditingPhoto(null);
            mutations.reload();
            setNotice({ type: "success", text: "Photo category updated." });
          }}
        />
      ) : null}
    </div>
  );
}

/* ---------- Sub-components ---------- */

function PhotoCard({
  photo,
  previewUrl,
  categoryLabel,
  isCover,
  isCoverPending,
  isRemoving,
  onSetCover,
  onRemove,
  onEdit,
}: {
  photo: PhotoItem;
  previewUrl?: string;
  categoryLabel: string;
  isCover: boolean;
  isCoverPending: boolean;
  isRemoving: boolean;
  onSetCover: () => void;
  onRemove: () => void;
  onEdit: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = photo.imageUrl || previewUrl;

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs transition hover:border-slate-300">
      <div className="relative aspect-[4/3] w-full bg-slate-100">
        {src && !imgFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt={photo.altText || `${categoryLabel} photo`}
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 bg-slate-100 text-slate-400">
            <ImageIcon className="h-6 w-6" />
            <span className="text-[10px] font-medium">Preview unavailable</span>
          </div>
        )}

        <div className="absolute left-2 top-2 flex flex-wrap items-center gap-1">
          {isCover ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#c89b3c] px-2 py-0.5 text-[10px] font-bold text-[#061224] shadow-xs">
              <Star className="h-2.5 w-2.5 fill-current" /> Cover
            </span>
          ) : null}
          <span className="inline-flex items-center rounded-md bg-slate-900/80 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
            {categoryLabel}
          </span>
        </div>
      </div>

      {/* Always-visible action footer (accessible on touch & desktop) */}
      <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 bg-[#FCFBF8] px-2.5 py-2">
        {!isCover ? (
          <button
            type="button"
            onClick={onSetCover}
            disabled={isCoverPending}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 transition hover:border-[#c89b3c] hover:text-[#9a6b18] disabled:opacity-50"
          >
            {isCoverPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Star className="h-3 w-3" />
            )}
            <span>Set cover</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9a6b18]">
            <CheckCircle2 className="h-3 w-3" /> Cover photo
          </span>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
            title="Change category or room"
          >
            <Pencil className="h-3 w-3" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={isRemoving}
            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
            aria-label={`Remove photo ${photo.fileName ?? ""}`}
            title="Remove photo"
          >
            {isRemoving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

function EmptySlotCard({
  title,
  subtitle,
  icon,
  highlight = false,
  isDragOver = false,
  onDragOver,
  onDragLeave,
  onDrop,
  onClick,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  highlight?: boolean;
  isDragOver?: boolean;
  onDragOver?: (e: React.DragEvent) => void;
  onDragLeave?: () => void;
  onDrop?: (e: React.DragEvent) => void;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`group flex min-h-[168px] flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center transition-all cursor-pointer ${
        isDragOver
          ? "border-[#c89b3c] bg-amber-100/70"
          : highlight
            ? "border-[#D8B46A] bg-[#FBF3DF]/60 hover:border-[#9a6b18] hover:bg-[#FBF3DF]"
            : "border-slate-200 bg-slate-50/60 hover:border-[#c89b3c] hover:bg-slate-50"
      }`}
    >
      <div
        className={`grid h-10 w-10 place-items-center rounded-xl transition-transform group-hover:scale-105 ${
          highlight
            ? "bg-white text-[#9a6b18] shadow-2xs"
            : "bg-slate-100 text-slate-500"
        }`}
      >
        {icon}
      </div>
      <p className="mt-2 text-xs font-bold text-[#061224]">{title}</p>
      <span
        className={`mt-0.5 text-[11px] font-medium ${
          highlight ? "text-[#9a6b18]" : "text-slate-400"
        }`}
      >
        {subtitle}
      </span>
      <span className="mt-2 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-[#061224] shadow-2xs ring-1 ring-slate-200">
        <Plus className="h-3 w-3 text-[#c89b3c]" /> Upload photo
      </span>
    </button>
  );
}

function EditPhotoModal({
  propertyId,
  photo,
  previewUrl,
  rooms,
  onClose,
  onSaved,
}: {
  propertyId: string;
  photo: PhotoItem;
  previewUrl?: string;
  rooms: ListingResponse["roomTypes"];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [category, setCategory] = useState<PropertyPhotoCategory>(
    (photo.category as PropertyPhotoCategory) || "additional",
  );
  const [roomTypeId, setRoomTypeId] = useState(photo.roomTypeId || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const roomPhoto = isRoomPhoto(category);
  const src = photo.imageUrl || previewUrl;

  const handleSave = async () => {
    if (roomPhoto && !roomTypeId) {
      setError("Please choose a room type.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await requestJson(
        `/api/partner/properties/${propertyId}/media/${photo.id}`,
        { category, roomTypeId: roomPhoto ? roomTypeId : null },
        "PATCH",
      );
      await onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update photo.",
      );
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-sm space-y-4 rounded-2xl border border-slate-100 bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-bold text-[#061224]">
            Edit Photo Category
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {src ? (
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt="Photo preview"
              className="h-full w-full object-cover"
            />
          </div>
        ) : null}

        <div className="space-y-3 text-xs">
          <label className="block font-semibold text-slate-700">
            <span className="mb-1 block text-slate-500">Category</span>
            <select
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as PropertyPhotoCategory)
              }
              disabled={saving}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#c89b3c]"
            >
              {PHOTO_CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          {roomPhoto ? (
            <label className="block font-semibold text-slate-700">
              <span className="mb-1 block text-slate-500">
                Assigned Room Type
              </span>
              <select
                value={roomTypeId}
                onChange={(e) => setRoomTypeId(e.target.value)}
                disabled={saving}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#c89b3c]"
              >
                <option value="">Choose room type</option>
                {rooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {error ? (
            <p className="text-xs font-semibold text-rose-600">{error}</p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || (roomPhoto && !roomTypeId)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#061224] px-4 py-2 text-xs font-bold text-white shadow-2xs transition-all hover:bg-[#0c1f3b] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{saving ? "Saving…" : "Save Changes"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
