"use client";
import { RoomVideoEditor } from "./room-video-editor";

import { BUILTIN_ROOM_AMENITIES, normalizeRoomAmenities, roomAmenitySelections, type RoomAmenityOption } from "@/lib/partner/room-amenities";
import { RoomAmenitiesEditor } from "./room-amenities-editor";
import { PriceOptionEditor } from "./price-option-editor";
import {
  eligiblePricing,
  type DurationPrice,
} from "@/lib/booking/duration-pricing";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BedDouble,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Edit3,
  Eye,
  Image as ImageIcon,
  IndianRupee,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  ListChecks,
  Trash2,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { type CurrencyCode, formatPaise } from "@/lib/currency";
import { requestJson, uploadPropertyPhoto, uploadErrorMessage } from "@/lib/partner/upload-client";
import { propertyPhotoCategories } from "@/lib/partner/photo-requirements";
import {
  type ListingMedia,
  type ListingRatePlan,
  type ListingRoomType,
  type ListingResponse,
  usePropertyListing,
} from "./use-property-listing";
import { PhotosEditor } from "./listing-editors";
import { CapacityControls } from "./capacity-controls";
import { Drawer } from "./drawer";

/* ---------- derived, real-data view model ---------- */

type RoomRow = {
  room: ListingRoomType;
  /** Cheapest active rate plan for the room, if any. */
  rate: ListingRatePlan | null;
  image: string | null;
};

/** A room's assigned cover wins; falls back to assigned/room photos and pending preview URLs. */
function roomImage(
  room: ListingRoomType,
  media: ListingMedia[],
  previewUrls?: Record<string, string>,
): string | null {
  const urlOf = (asset: ListingMedia) =>
    asset.imageUrl || previewUrls?.[asset.id] || null;
  const photos = media.filter(
    (asset) => asset.kind === "property_image" && Boolean(urlOf(asset)),
  );
  const candidateIds = [
    ...(room.coverMediaId ? [room.coverMediaId] : []),
    ...room.mediaIds,
  ];
  for (const id of candidateIds) {
    const match = photos.find((asset) => asset.id === id);
    if (match) return urlOf(match);
  }
  const roomMatch = photos.find((asset) => asset.roomTypeId === room.id);
  return roomMatch ? urlOf(roomMatch) : null;
}

function cheapestRate(
  rates: ListingRatePlan[],
  roomTypeId: string,
  mode?: string,
): ListingRatePlan | null {
  const price = (r: ListingRatePlan) =>
    r.bookingMode === "hourly"
      ? Math.min(...(r.durationPrices || []).map((p) => p.pricePaise))
      : r.basePricePaise;
  return rates
    .filter(
      (rate) =>
        rate.roomTypeId === roomTypeId &&
        rate.status === "active" &&
        eligiblePricing(rate) &&
        (!mode || (rate.bookingMode || "overnight") === mode),
    )
    .reduce<ListingRatePlan | null>(
      (min, rate) => (!min || price(rate) < price(min) ? rate : min),
      null,
    );
}

function MetricCard({
  icon,
  label,
  value,
  valueClass = "text-[#061224]",
  hint,
  hintClass = "text-slate-500",
}: {
  icon: React.ReactNode;
  iconClass?: string;
  label: string;
  value: string;
  valueClass?: string;
  hint?: string;
  hintClass?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white p-4 sm:p-5 shadow-2xs transition-all hover:border-slate-300">
      <div className="min-w-0">
        <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
          {label}
        </span>
        <div className="mt-2 flex items-baseline gap-1.5">
          <span className={`text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-none tabular-nums ${valueClass}`}>
            {value}
          </span>
        </div>
        {hint && (
          <p className={`mt-1.5 text-xs font-medium truncate ${hintClass}`}>{hint}</p>
        )}
      </div>
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/70 bg-slate-50 text-slate-600 shadow-2xs">
        {icon}
      </div>
    </div>
  );
}

type EditorTab = "details" | "amenities" | "photos" | "inventory" | "rates";

function RoomEditor({
  propertyId,
  timezone,
  propertyHourlyEnabled,
  canAddPrices,
  onPricingReload,
  room,
  initialTab,
  media,
  policies,
  rates,
  onRoomUpdated,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
  onRateAdded,
  onRateUpdated,
  onDirty,
  onBusy,
  amenityOptions,
  rooms,
  onCreated,
}: {
  propertyId: string;
  timezone: string;
  propertyHourlyEnabled: boolean;
  canAddPrices: boolean;
  onPricingReload: () => void;
  room: ListingRoomType;
  initialTab: EditorTab;
  media: ListingMedia[];
  policies: ListingResponse["policies"];
  rates: ListingRatePlan[];
  onRoomUpdated: (room: ListingRoomType) => void;
  onPhotoAdded: (photo: ListingMedia, coverMediaId?: string | null) => void;
  onPhotoUpdated: (id: string, fields: Partial<ListingMedia>) => void;
  onPhotoRemoved: (id: string, coverMediaId: string | null) => void;
  onRateAdded: (rate: ListingRatePlan) => void;
  onRateUpdated: (rate: ListingRatePlan) => void;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
  amenityOptions: RoomAmenityOption[];
  rooms: ListingRoomType[];
  onCreated?: (room: ListingRoomType) => void;
}) {
  const [tab, setTab] = useState<EditorTab>(initialTab);
  const isNew = !room.id;
  const editorRef = useRef<HTMLDivElement>(null);
  const scrollEditorToTop = () => {
    requestAnimationFrame(() => {
      let node = editorRef.current?.parentElement;
      while (node) {
        const { overflowY } = getComputedStyle(node);
        if (overflowY === "auto" || overflowY === "scroll") {
          node.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        node = node.parentElement;
      }
    });
  };
  const [rateDirty, setRateDirty] = useState(false);
  const [dirtyTabs, setDirtyTabs] = useState<string[]>([]);
  const markDirty = () =>
    { if (tab !== "rates") setDirtyTabs((t) => (t.includes(tab) ? t : [...t, tab])); }
  const markSaved = () => setDirtyTabs((t) => t.filter((x) => x !== tab));
  useEffect(() => {
    onDirty(dirtyTabs.length > 0 || rateDirty);
  }, [dirtyTabs, rateDirty, onDirty]);
  const [saving, setSaving] = useState(false);

  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [name, setName] = useState(room.name);
  const [description, setDescription] = useState(room.description);
  const [adults, setAdults] = useState(String(room.maxAdults));
  const [children, setChildren] = useState(String(room.maxChildren));
  const [infants, setInfants] = useState(String(room.maxInfants));
  const [beds, setBeds] = useState(
    room.bedConfigurations.length
      ? room.bedConfigurations
      : [{ bedType: "double", count: 1 }],
  );
  const [size, setSize] = useState(
    room.roomSizeSqFt ? String(room.roomSizeSqFt) : "",
  );
  const [bathroom, setBathroom] = useState(room.bathroomType);
  const [inventory, setInventory] = useState(String(room.inventory));
  const [hourlyEnabled, setHourlyEnabled] = useState(
    room.bookingModes?.includes("hourly") ?? false,
  );
  const [cleaning, setCleaning] = useState(
    String(room.cleaningBufferMinutes ?? 30),
  );
  const [status, setStatus] = useState<"active" | "paused">(room.status);
  const [amenities, setAmenities] = useState(() => normalizeRoomAmenities(room.amenityIds, amenityOptions));
  const [customAmenities, setCustomAmenities] = useState<string[]>(room.customAmenities ?? []);
  const [customAmenityCategories, setCustomAmenityCategories] = useState(room.customAmenityCategories ?? {});
  const [mediaIds, setMediaIds] = useState(room.mediaIds);
  const savedRoomPhotos = useRef({ ids: [...room.mediaIds], cover: room.coverMediaId });
  const [savedPhotoIds, setSavedPhotoIds] = useState<string[]>(() => [...room.mediaIds]);
  const [uploadCategory, setUploadCategory] = useState<"room" | "bathroom">("room");
  const [photoUploads, setPhotoUploads] = useState<Array<{ id: number; name: string; progress: number; status: "queued" | "uploading" | "error"; error?: string }>>([]);
  const uploadQueue = useRef<Array<{ id: number; file: File; category: "room" | "bathroom" }>>([]);
  const uploadRunning = useRef(false);
  const nextUploadId = useRef(0);
  const activeUploads = photoUploads.some(upload => upload.status !== "error");
  useEffect(() => { onBusy(saving || activeUploads); return () => onBusy(false); }, [saving, activeUploads, onBusy]);
  const [coverMediaId, setCoverMediaId] = useState<string | null>(
    room.coverMediaId,
  );
  const [selectedRateId, setSelectedRateId] = useState(
    "overview",
  );
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const fetchedPreviewIds = useRef<Set<string>>(new Set());

  const availablePhotos = media.filter(
    (asset) => asset.kind === "property_image",
  );
  const activeUploadCategory = uploadCategory;
  const isRoomRelevantPhoto = (photo: ListingMedia) =>
    (photo.category === "room" || photo.category === "bathroom") &&
    (!photo.roomTypeId || photo.roomTypeId === room.id || mediaIds.includes(photo.id));
  const roomPhotoGroups = (["room", "bathroom"] as const)
    .map((category) => ({
      category,
      label: propertyPhotoCategories.find((item) => item.value === category)?.label ?? category,
      photos: availablePhotos.filter((photo) => photo.category === category && isRoomRelevantPhoto(photo)),
    }))
    .filter((group) => group.photos.length > 0);
  useEffect(() => {
    // Pending photos only have a private object; sign a preview for the editor.
    const missing = media
      .filter(
        (asset) =>
          asset.kind === "property_image" &&
          !asset.imageUrl &&
          !fetchedPreviewIds.current.has(asset.id),
      )
      .map((asset) => asset.id);
    if (!missing.length) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      const batch = missing.slice(0, 20);
      const search = batch
        .map((id) => `id=${encodeURIComponent(id)}`)
        .join("&");
      void fetch(
        `/api/partner/properties/${propertyId}/media/preview-urls?${search}`,
        { cache: "no-store" },
      )
        .then(async (response) => {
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
        })
        .catch(() => {
          if (!cancelled)
            setMessage(
              (current) =>
                current ?? {
                  ok: false,
                  text: "Your photos are saved, but their previews could not be loaded yet.",
                },
            );
        });
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [propertyId, media]);
  const setNotice = (ok: boolean, text: string) => setMessage({ ok, text });
  const changePhotoCategory = async (photo: ListingMedia, category: "room" | "bathroom") => {
    if (photo.category === category) return;
    setSaving(true);
    setMessage(null);
    try {
      await requestJson(`/api/partner/properties/${propertyId}/media/${photo.id}`, { category }, "PATCH");
      onPhotoUpdated(photo.id, { category });
      setNotice(true, "Photo category updated.");
    } catch (error) {
      setNotice(false, error instanceof Error ? error.message : "Unable to update photo.");
    } finally { setSaving(false); }
  };
  const deletePhoto = async (photo: ListingMedia) => {
    if (!window.confirm("Delete this photo? It will be removed from the property and every room that uses it.")) return;
    setSaving(true);
    setMessage(null);
    try {
      const result = await requestJson<{ coverMediaId: string | null }>(`/api/partner/properties/${propertyId}/media/${photo.id}`, undefined, "DELETE");
      onPhotoRemoved(photo.id, result.coverMediaId);
      const saved = savedRoomPhotos.current;
      saved.ids = saved.ids.filter(id => id !== photo.id);
      if (saved.cover === photo.id) saved.cover = saved.ids[0] ?? null;
      setSavedPhotoIds([...saved.ids]);
      setMediaIds(current => current.filter(id => id !== photo.id));
      setCoverMediaId(current => current === photo.id ? saved.cover : current);
      setNotice(true, "Photo deleted.");
    } catch (error) {
      setNotice(false, error instanceof Error ? error.message : "Unable to delete photo.");
    } finally { setSaving(false); }
  };
  const uploadRoomPhotos = (files: FileList | null) => {
    if (!files?.length) return;
    const items = Array.from(files);
    const pendingCount = uploadQueue.current.length + (uploadRunning.current ? 1 : 0);
    if (savedRoomPhotos.current.ids.length + pendingCount + items.length > 50) {
      setPhotoUploads(current => [...current, { id: ++nextUploadId.current, name: "", progress: 0, status: "error", error: "A room can have up to 50 photos. Select fewer photos and try again." }]);
      return;
    }
    const jobs = items.map(file => ({ id: ++nextUploadId.current, file, category: activeUploadCategory }));
    uploadQueue.current.push(...jobs);
    setPhotoUploads(current => [...current, ...jobs.map(job => ({ id: job.id, name: job.file.name, progress: 0, status: "queued" as const }))]);
    setMessage(null);
    if (uploadRunning.current) return;
    uploadRunning.current = true;
    void (async () => {
      while (uploadQueue.current.length) {
        const job = uploadQueue.current.shift()!;
        const update = (fields: Partial<(typeof photoUploads)[number]>) => setPhotoUploads(current => current.map(item => item.id === job.id ? { ...item, ...fields } : item));
        update({ status: "uploading" });
        try {
          if (!["image/jpeg", "image/png", "image/webp"].includes(job.file.type) || job.file.size === 0 || job.file.size > 12 * 1024 * 1024) throw new Error("Choose a JPG, PNG, or WebP image up to 12 MB.");
          const result = await uploadPropertyPhoto(propertyId, job.file, job.category, progress => update({ progress }), room.id);
          if (!result.media || !result.mediaId) throw new Error("The photo was saved but could not be displayed. Refresh the page to see it.");
          onPhotoAdded(result.media as ListingMedia, result.coverMediaId);
          const saved = savedRoomPhotos.current;
          saved.ids = [...new Set([...saved.ids, result.mediaId])];
          if (!saved.cover && job.category === "room") saved.cover = result.mediaId;
          setSavedPhotoIds([...saved.ids]);
          onRoomUpdated({ ...room, mediaIds: [...saved.ids], coverMediaId: saved.cover });
          setMediaIds(current => [...new Set([...current, result.mediaId])]);
          if (job.category === "room") setCoverMediaId(current => current ?? result.mediaId);
          setPhotoUploads(current => current.filter(item => item.id !== job.id));
          setNotice(true, `1 photo uploaded and assigned to ${room.name}. Photos will appear to guests after approval.`);
        } catch (error) {
          update({ status: "error", error: `${job.file.name}: ${uploadErrorMessage(error)} Select the photo again to retry.` });
        }
      }
      uploadRunning.current = false;
    })();
  };
  const saveRoom = async (
    body: Record<string, unknown>,
    success: string,
    nextTab?: EditorTab,
  ) => {
    setSaving(true);
    setMessage(null);
    try {
      const response = await requestJson<{ roomType: ListingRoomType }>(
        isNew ? `/api/partner/properties/${propertyId}/room-types` : `/api/partner/properties/${propertyId}/room-types/${room.id}`,
        isNew ? { ...body, totalInventory: integer(inventory, "Rooms available", 1) } : body,
        isNew ? "POST" : "PATCH",
      );
      if (!response.roomType)
        throw new Error("The room update was not returned.");
      if (body.amenityIds !== undefined) setAmenities(normalizeRoomAmenities(response.roomType.amenityIds, amenityOptions));
      if (body.customAmenities !== undefined) setCustomAmenities(response.roomType.customAmenities ?? []);
      if (body.customAmenityCategories !== undefined) setCustomAmenityCategories(response.roomType.customAmenityCategories ?? {});
      if (body.mediaIds !== undefined) {
        savedRoomPhotos.current = { ids: [...response.roomType.mediaIds], cover: response.roomType.coverMediaId };
        setSavedPhotoIds([...response.roomType.mediaIds]);
      }
      if (isNew) onCreated?.(response.roomType);
      else onRoomUpdated(response.roomType);
      markSaved();
      setNotice(true, success);
      if (nextTab) {
        setTab(nextTab);
        scrollEditorToTop();
      }
    } catch (cause) {
      setNotice(
        false,
        cause instanceof Error ? cause.message : "Could not save room changes.",
      );
    } finally {
      setSaving(false);
    }
  };
  const integer = (value: string, label: string, min = 0) => {
    const number = Number(value);
    if (!Number.isInteger(number) || number < min)
      throw new Error(`${label} must be a whole number of at least ${min}.`);
    return number;
  };
  const toggleMedia = (id: string) =>
    setMediaIds((current) => {
      const next = current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id];
      if (!next.includes(coverMediaId ?? "")) setCoverMediaId(next[0] ?? null);
      return next;
    });

  const selectedRate =
    rates.find((rate) => rate.id === selectedRateId) ??
    null;
  const editorTabs: { id: EditorTab; label: string; icon: React.ReactNode }[] =
    [
      {
        id: "details",
        label: "Details",
        icon: <BedDouble className="h-3.5 w-3.5" />,
      },
      {
        id: "amenities",
        label: "Amenities",
        icon: <ListChecks className="h-3.5 w-3.5" />,
      },
      {
        id: "photos",
        label: "Photos",
        icon: <ImageIcon className="h-3.5 w-3.5" />,
      },
      {
        id: "inventory",
        label: "Availability",
        icon: <Layers className="h-3.5 w-3.5" />,
      },
      {
        id: "rates",
        label: "Prices",
        icon: <IndianRupee className="h-3.5 w-3.5" />,
      },
    ];

  return (
    <div ref={editorRef} onChangeCapture={(event) => { if (tab !== "amenities" && !(event.target instanceof HTMLElement && event.target.hasAttribute("data-upload-control"))) markDirty(); }} className="space-y-4">
      {/* Segmented Tab Navigation */}
      <div
        aria-label="Room settings"
        className="sticky -top-5 z-10 border-b border-slate-200/80 bg-white/95 pb-3 pt-1 backdrop-blur-xs"
      >
        <div className="grid grid-cols-5 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/75 p-1">
          {editorTabs.map((item) => {
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (
                    saving || activeUploads ||
                    (rateDirty &&
                      !window.confirm(
                        "Discard unsaved changes to this price option?",
                      ))
                  )
                    return;
                  if (isNew && item.id !== "details") {
                    setNotice(false, "Create the room with its details first to continue setup.");
                    return;
                  }
                  setRateDirty(false);
                  setTab(item.id);
                  setMessage(null);
                }}
                aria-pressed={isActive}
                aria-label={item.label}
                className={`inline-flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg py-2 px-1 text-[11px] sm:flex-row sm:gap-1.5 sm:text-xs font-semibold transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] ${
                  isActive
                    ? "bg-[#061224] text-white shadow-xs"
                    : "text-slate-600 hover:bg-white/70 hover:text-[#061224]"
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <fieldset disabled={saving} className="min-w-0 space-y-4 pt-1">
        {tab === "details" && (
          <div className="space-y-4">
            {isNew && <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">Create the room with its details first, then continue setting up amenities, photos and availability here. Prices are available after hotel approval.</p>}
            {/* Identity & Guest Description */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3.5 shadow-2xs">
              <label className="block text-xs font-semibold text-slate-600">
                Room name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  minLength={2}
                  aria-label="Room name"
                  placeholder="e.g. Deluxe Room"
                  className="mt-1.5 block h-10 w-full rounded-xl border border-slate-200/90 bg-white px-3.5 text-sm font-semibold text-[#061224] placeholder:font-normal placeholder:text-slate-400 outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-600">
                Guest description
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  minLength={10}
                  rows={3}
                  aria-label="Guest description"
                  placeholder="Describe comfort, views, and room experience..."
                  className="mt-1.5 block w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-[13px] sm:text-sm font-medium leading-relaxed text-[#061224] placeholder:font-normal placeholder:text-slate-400 outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15"
                />
              </label>
            </section>

            {/* Occupancy Grid */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-[0.06em] block">
                Max guest occupancy
              </span>
              <div className="grid grid-cols-3 gap-2.5">
                <NumberField
                  label="Adults"
                  value={adults}
                  setValue={setAdults}
                  min={1}
                />
                <NumberField
                  label="Children"
                  value={children}
                  setValue={setChildren}
                  min={0}
                />
                <NumberField
                  label="Infants"
                  value={infants}
                  setValue={setInfants}
                  min={0}
                />
              </div>
            </section>

            {/* Bed Configurations */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-[0.06em] block">
                  Bed configurations
                </span>
                <span className="rounded-full border border-slate-200/80 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                  {beds.length} {beds.length === 1 ? "type" : "types"}
                </span>
              </div>
              <div className="space-y-2">
                {beds.map((bed, i) => (
                  <div
                    key={i}
                    className="flex items-end gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5"
                  >
                    <label className="flex-1 min-w-0 text-xs font-semibold text-slate-600">
                      Bed type
                      <select
                        aria-label={`Bed type ${i + 1}`}
                        className="mt-1.5 block h-9 w-full rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs sm:text-[13px] font-semibold text-[#061224] outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15 cursor-pointer"
                        value={bed.bedType}
                        onChange={(e) =>
                          setBeds(
                            beds.map((b, j) =>
                              j === i ? { ...b, bedType: e.target.value } : b,
                            ),
                          )
                        }
                      >
                        {[
                          "single",
                          "double",
                          "queen",
                          "king",
                          "sofa_bed",
                          ...(beds.some(
                            (b) =>
                              ![
                                "single",
                                "double",
                                "queen",
                                "king",
                                "sofa_bed",
                              ].includes(b.bedType),
                          )
                            ? beds
                                .map((b) => b.bedType)
                                .filter(
                                  (t) =>
                                    ![
                                      "single",
                                      "double",
                                      "queen",
                                      "king",
                                      "sofa_bed",
                                    ].includes(t),
                                )
                            : []),
                        ].map((t) => (
                          <option key={t} value={t}>
                            {t === "sofa_bed"
                              ? "Sofa bed"
                              : t.charAt(0).toUpperCase() + t.slice(1)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="w-20 text-xs font-semibold text-slate-600">
                      Count
                      <input
                        aria-label={`Bed count ${i + 1}`}
                        type="number"
                        min={1}
                        max={20}
                        className="mt-1.5 block h-9 w-full rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs sm:text-[13px] font-bold text-center tabular-nums text-[#061224] outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15"
                        value={bed.count}
                        onChange={(e) =>
                          setBeds(
                            beds.map((b, j) =>
                              j === i
                                ? { ...b, count: Number(e.target.value) }
                                : b,
                            ),
                          )
                        }
                      />
                    </label>
                    <button
                      type="button"
                      disabled={beds.length === 1}
                      onClick={() => {
                        setBeds(beds.filter((_, j) => j !== i));
                        markDirty();
                      }}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-slate-400 hover:border-rose-200 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-not-allowed"
                      title="Remove bed type"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span className="sr-only">Remove</span>
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={beds.length >= 10}
                onClick={() => {
                  setBeds([...beds, { bedType: "single", count: 1 }]);
                  markDirty();
                }}
                className="w-full inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/40 text-xs font-semibold text-slate-700 hover:border-[#c89b3c] hover:bg-amber-50/30 hover:text-[#061224] transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#c89b3c]" /> Add bed type
              </button>
            </section>

            {/* Room size & Bathroom */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Room size (sq ft)"
                  value={size}
                  setValue={setSize}
                  min={1}
                  optional
                  placeholder="e.g. 240"
                />
                <label className="block min-w-0 text-xs font-semibold text-slate-600">
                  <span className="block mb-1.5">Bathroom</span>
                  <select
                    value={bathroom}
                    onChange={(event) =>
                      setBathroom(event.target.value as "private" | "shared")
                    }
                    className="block h-10 w-full rounded-xl border border-slate-200/90 bg-white px-3 text-xs sm:text-sm font-semibold text-[#061224] outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15 cursor-pointer"
                  >
                    <option value="private">Private</option>
                    <option value="shared">Shared</option>
                  </select>
                </label>
              </div>
            </section>

            {isNew && <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
              <NumberField label="Rooms available to sell" value={inventory} setValue={setInventory} min={1} />
            </section>}

            <button
              type="button"
              disabled={saving}
              onClick={() => {
                try {
                  if (name.trim().length < 2) throw new Error("Enter a room name with at least 2 characters.");
                  if (description.trim().length < 10) throw new Error("Add a guest description with at least 10 characters.");
                  void saveRoom(
                    {
                      name: name.trim(),
                      description: description.trim(),
                      maxAdults: integer(adults, "Adults", 1),
                      maxChildren: integer(children, "Children"),
                      maxInfants: integer(infants, "Infants"),
                      bedConfigurations: beds,
                      roomSizeSqFt: size ? integer(size, "Room size", 1) : null,
                      bathroomType: bathroom,
                    },
                    "Room details saved.",
                    "amenities",
                  );
                } catch (error) {
                  setNotice(
                    false,
                    error instanceof Error
                      ? error.message
                      : "Check room details.",
                  );
                }
              }}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {isNew ? "Create room and continue" : "Save details"}
            </button>
          </div>
        )}

        {tab === "amenities" && (
          <div className="space-y-4">
            <RoomAmenitiesEditor room={room} rooms={rooms} options={amenityOptions} value={amenities} customValue={customAmenities}
              customCategories={customAmenityCategories} onCustomCategoriesChange={(next) => { setCustomAmenityCategories(next); markDirty(); setMessage(null); }}
              onChange={(next) => { setAmenities(next); markDirty(); setMessage(null); }} onCustomChange={(next) => { setCustomAmenities(next); markDirty(); setMessage(null); }} />
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void saveRoom(
                  { amenityIds: amenities, customAmenities, customAmenityCategories },
                  "Room amenities saved.",
                  "photos",
                )
              }
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#0c1f3b] transition-all disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              Save amenities
            </button>
          </div>
        )}

        {tab === "photos" && (() => {
          const renderPhotoCard = (
            photo: ListingMedia,
            groupLabel: string,
          ) => {
            const isAssigned = mediaIds.includes(photo.id);
            const isCover = coverMediaId === photo.id;
            const photoUrl = photo.imageUrl || previewUrls[photo.id];
            const photoRoom = photo.roomTypeId
              ? rooms.find((item) => item.id === photo.roomTypeId)
              : null;
            const isSaved = savedPhotoIds.includes(photo.id);
            const isOtherRoom = Boolean(
              photo.roomTypeId && photo.roomTypeId !== room.id,
            );
            const statusText =
              photo.moderationStatus === "approved"
                ? "Approved"
                : photo.moderationStatus === "rejected"
                  ? "Rejected"
                  : "Pending review";
            const statusStyle =
              photo.moderationStatus === "approved"
                ? "bg-emerald-950/80 text-emerald-200 border-emerald-400/30"
                : photo.moderationStatus === "rejected"
                  ? "bg-rose-950/85 text-rose-200 border-rose-400/30"
                  : "bg-slate-900/75 text-white border-white/20";

            return (
              <div
                key={photo.id}
                className={`group relative overflow-hidden rounded-xl border-2 bg-white transition-all ${
                  isAssigned
                    ? "border-[#c89b3c] shadow-xs"
                    : "border-slate-200/90 hover:border-slate-300"
                }`}
              >
                <div className="relative">
                  <label className="relative block cursor-pointer overflow-hidden bg-slate-100">
                    {photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photoUrl}
                        alt={photo.altText || "Room photo"}
                        className="h-28 w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="grid h-28 place-items-center bg-slate-100 text-xs font-medium text-slate-400">
                        Photo
                      </div>
                    )}
                    <input
                      type="checkbox"
                      aria-label={`Select ${groupLabel} photo ${photo.fileName || photo.id} for ${room.name}`}
                      checked={isAssigned}
                      onChange={() => toggleMedia(photo.id)}
                      className="absolute left-2 top-2 h-4 w-4 rounded border-slate-300 bg-white/95 text-[#061224] shadow-2xs focus:ring-[#c89b3c] cursor-pointer"
                    />
                  </label>

                  {/* Overlaid Moderation Status Pill */}
                  <span
                    className={`pointer-events-none absolute right-2 top-2 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-xs ${statusStyle}`}
                  >
                    {statusText}
                  </span>

                  {/* Cover Button */}
                  {isAssigned && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        setCoverMediaId(photo.id);
                        markDirty();
                      }}
                      className={`absolute bottom-2 right-2 rounded-lg px-2 py-1 text-[10px] font-bold shadow-xs transition-all cursor-pointer ${
                        isCover
                          ? "bg-[#061224] text-white"
                          : "bg-white/95 text-[#061224] hover:bg-white"
                      }`}
                    >
                      {isCover ? "★ Cover" : "Set cover"}
                    </button>
                  )}
                </div>

                {/* Minimal Card Footer */}
                {(isSaved || isOtherRoom) && (
                  <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 bg-white px-2 py-1.5">
                    {isSaved &&
                    (photo.category === "room" ||
                      photo.category === "bathroom") ? (
                      <select
                        aria-label={`Category for ${photo.fileName || photo.id}`}
                        disabled={saving}
                        value={photo.category}
                        onChange={(event) =>
                          void changePhotoCategory(
                            photo,
                            event.target.value as "room" | "bathroom",
                          )
                        }
                        className="h-7 min-w-0 flex-1 rounded-lg border border-slate-200/90 bg-slate-50/70 px-1.5 text-[11px] font-semibold text-slate-700 outline-none focus:border-[#c89b3c] cursor-pointer"
                      >
                        <option value="room">Bedroom / room</option>
                        <option value="bathroom">Bathroom</option>
                      </select>
                    ) : isOtherRoom ? (
                      <span className="truncate text-[11px] font-medium text-slate-500">
                        {photoRoom
                          ? `In ${photoRoom.name}`
                          : "Other room"}
                      </span>
                    ) : (
                      <span className="truncate text-[11px] font-medium text-slate-400">
                        Saved
                      </span>
                    )}

                    {isSaved && (
                      <button
                        type="button"
                        disabled={saving}
                        aria-label="Delete photo"
                        title="Delete photo"
                        onClick={() => void deletePhoto(photo)}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          };

          return (
            <div className="space-y-4">
              {/* Compact Photo Upload Card */}
              <section
                className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3 shadow-2xs"
                aria-labelledby="upload-room-photos-heading"
              >
                <div>
                  <h3
                    id="upload-room-photos-heading"
                    className="text-sm font-bold text-[#061224]"
                  >
                    Upload photos for {room.name}
                  </h3>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                    JPG, PNG or WebP · up to 12 MB · Reviewed before going live
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-end">
                  <label className="block text-xs font-semibold text-slate-600">
                    Photo type
                    <select
                      data-upload-control
                      disabled={saving}
                      value={activeUploadCategory}
                      onChange={(event) =>
                        setUploadCategory(
                          event.target.value as "room" | "bathroom",
                        )
                      }
                      className="mt-1.5 block h-10 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 text-xs sm:text-sm font-semibold text-[#061224] outline-none focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15 disabled:opacity-60 cursor-pointer"
                    >
                      <option value="room">Bedroom / room</option>
                      <option value="bathroom">Bathroom</option>
                    </select>
                  </label>

                  <label
                    className={`inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs font-bold text-white shadow-xs focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#c89b3c] transition-all ${
                      saving
                        ? "cursor-not-allowed opacity-60"
                        : "cursor-pointer hover:bg-[#0c1f3b]"
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5 text-[#c89b3c]" aria-hidden="true" />
                    <span>Choose photos</span>
                    <input
                      data-upload-control
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={saving}
                      className="sr-only"
                      aria-label="Choose room photos"
                      onChange={(event) => {
                        const files = event.currentTarget.files;
                        void uploadRoomPhotos(files);
                        event.currentTarget.value = "";
                      }}
                    />
                  </label>
                </div>

                {photoUploads.map(upload => upload.status === "error" ? (
                  <div key={upload.id} role="alert" className="flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
                    <span>{upload.error}</span>
                    <button type="button" aria-label={`Dismiss upload error for ${upload.name || "photos"}`} onClick={() => setPhotoUploads(current => current.filter(item => item.id !== upload.id))}>×</button>
                  </div>
                ) : (
                  <div key={upload.id} role="status" aria-live="polite" className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs text-slate-600">
                    <div className="flex items-center justify-between gap-3 font-semibold text-[#061224]">
                      <span>{upload.status === "queued" ? "Waiting to upload…" : upload.progress >= 100 ? "Saving photo…" : "Uploading photo…"}</span>
                      {upload.status === "uploading" && upload.progress < 100 && <span className="tabular-nums">{upload.progress}%</span>}
                    </div>
                    <p className="mt-1 truncate text-[11px] text-slate-500">{upload.name}</p>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full bg-[#c89b3c] transition-all ${upload.progress >= 100 ? "animate-pulse" : ""}`} style={{ width: `${upload.progress}%` }} /></div>
                  </div>
                ))}
              </section>

              {/* Room-Relevant Photos */}
              {roomPhotoGroups.length > 0 ? (
                <div className="space-y-4">
                  {roomPhotoGroups.map((group) => (
                    <section
                      key={group.category}
                      aria-label={group.label}
                      className="space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold uppercase tracking-[0.06em] text-slate-500">
                          {group.label}
                        </h3>
                        <span className="rounded-full border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                          {group.photos.length}{" "}
                          {group.photos.length === 1 ? "photo" : "photos"}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {group.photos.map((photo) =>
                          renderPhotoCard(photo, group.label),
                        )}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-5 text-center space-y-1">
                  <p className="text-xs font-bold text-[#061224]">
                    No room photos yet
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Upload bedroom and bathroom photos above.
                  </p>
                </div>
              )}

              {/* Optional Room Video (Secondary) */}
              <RoomVideoEditor
                propertyId={propertyId}
                roomId={room.id}
                roomName={room.name}
              />

              {/* Sticky Save Footer */}
              <div className="sticky -bottom-5 z-10 -mx-5 space-y-2 border-t border-slate-200/80 bg-white/95 px-5 pb-4 pt-3 backdrop-blur-sm">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 tabular-nums">
                  <span>{mediaIds.length} of 50 photos selected</span>
                  <span>
                    {coverMediaId ? "Cover photo set" : "No cover selected"}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={saving || activeUploads}
                  onClick={() =>
                    // This handler runs only on click; saveRoom updates the saved-photo ref after the request.
                    // eslint-disable-next-line react-hooks/refs
                    void saveRoom(
                      { mediaIds, coverMediaId },
                      "Room photos saved.",
                      "inventory",
                    )
                  }
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4 text-[#c89b3c]" />
                  )}
                  Save photos
                </button>
              </div>
            </div>
          );
        })()}

        {tab === "inventory" && (
          <div className="space-y-4">
            <CapacityControls
              propertyId={propertyId}
              roomTypeId={room.id}
              timezone={timezone}
            />

            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3.5 shadow-2xs">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 cursor-pointer select-none">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50/80 border border-amber-200/60 text-[#c89b3c]">
                    <Clock3 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[#061224] block leading-tight">
                      Hourly Stays
                    </span>
                    <span className="text-[11px] text-slate-500 font-medium block mt-0.5">
                      Enable daytime hourly bookings for this room
                    </span>
                  </div>
                </div>
                <span className="relative inline-flex shrink-0 items-center">
                  <input
                    type="checkbox"
                    checked={hourlyEnabled}
                    onChange={(e) => setHourlyEnabled(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span className="h-5 w-9 rounded-full bg-slate-200 transition-colors peer-checked:bg-[#061224] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#c89b3c]" />
                  <span className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-4" />
                </span>
              </label>
              <NumberField
                label="Cleaning buffer (minutes, in 15-minute steps)"
                value={cleaning}
                setValue={setCleaning}
                min={0}
              />
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void saveRoom(
                    {
                      bookingModes: hourlyEnabled
                        ? ["overnight", "hourly"]
                        : ["overnight"],
                      cleaningBufferMinutes: Number(cleaning),
                    },
                    "Booking settings saved.",
                    "rates",
                  )
                }
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-[#c89b3c]" />
                )}
                Save booking settings
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-3.5 shadow-2xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <NumberField
                  label="Rooms available to sell"
                  value={inventory}
                  setValue={setInventory}
                  min={1}
                />
                <label className="block min-w-0 text-[10px] sm:text-xs font-semibold text-slate-500">
                  <span className="block mb-1">Selling status</span>
                  <select
                    value={status}
                    onChange={(event) =>
                      setStatus(event.target.value as "active" | "paused")
                    }
                    className="w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-[#061224] outline-none transition-colors focus:border-[#c89b3c]"
                  >
                    <option value="active">Active and sellable</option>
                    <option value="paused">Paused / closed to sale</option>
                  </select>
                </label>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  try {
                    void saveRoom(
                      {
                        totalInventory: integer(
                          inventory,
                          "Rooms available",
                          1,
                        ),
                        status,
                      },
                      "Inventory saved.",
                      "rates",
                    );
                  } catch (error) {
                    setNotice(
                      false,
                      error instanceof Error
                        ? error.message
                        : "Check inventory.",
                    );
                  }
                }}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
              >
                Save availability
              </button>
            </div>
          </div>
        )}
        {tab === "rates" && (
          <PriceOptionEditor
            key={selectedRateId}
            propertyId={propertyId}
            selection={selectedRateId}
            hourlyEnabled={propertyHourlyEnabled && (room.bookingModes?.includes("hourly") ?? false)}
            canAddPrices={canAddPrices}
            onPricingReload={onPricingReload}
            roomTypeId={room.id}
            policies={policies}
            rates={rates}
            selectedRate={selectedRate}
            selectRate={setSelectedRateId}
            onDirty={setRateDirty}
            saving={saving}
            setSaving={setSaving}
            onMessage={setNotice}
            onRateAdded={(r) => {
              onRateAdded(r);
              markSaved();
            }}
            onRateUpdated={(r) => {
              onRateUpdated(r);
              markSaved();
            }}
          />
        )}
        {message && tab !== "rates" && (
          <p
            role={message.ok ? "status" : "alert"}
            className={`rounded-lg px-3 py-2 font-semibold ${message.ok ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}
          >
            {message.text}
          </p>
        )}
      </fieldset>
    </div>
  );
}

function NumberField({
  label,
  value,
  setValue,
  min,
  optional = false,
  placeholder,
}: {
  label: string;
  value: string;
  setValue: (value: string) => void;
  min: number;
  optional?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="block min-w-0 text-xs font-semibold text-slate-600">
      <span className="block mb-1.5">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        required={!optional}
        placeholder={placeholder}
        onChange={(event) => setValue(event.target.value)}
        className="block h-10 w-full min-w-0 rounded-xl border border-slate-200/90 bg-white px-3 text-xs sm:text-sm font-bold tabular-nums text-[#061224] placeholder:font-normal placeholder:text-slate-400 outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15"
      />
    </label>
  );
}

export function PartnerRoomsRatesView({
  propertyId,
  propertyName = "The Balmoral Hotel",
}: {
  propertyId?: string;
  propertyName?: string;
}) {
  const [editorDirty, setEditorDirty] = useState(false);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (editorDirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [editorDirty]);
  const [editorBusy, setEditorBusy] = useState(false);
  const [photoEditor, setPhotoEditor] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [settingsError, setSettingsError] = useState("");
  const listing = usePropertyListing(propertyId, "rooms");
  const { data, property } = listing;
  const amenityOptions = data?.amenityOptions ?? BUILTIN_ROOM_AMENITIES;
  // The platform is INR-only; narrow the string to the currency literal.
  const currency = listing.currency as CurrencyCode;

  const [cardPreviewUrls, setCardPreviewUrls] = useState<Record<string, string>>(
    {},
  );
  const fetchedCardPreviewIds = useRef(new Set<string>());

  useEffect(() => {
    if (!data) return;
    const roomCandidateIds = new Set<string>();
    for (const room of data.roomTypes) {
      if (room.coverMediaId) roomCandidateIds.add(room.coverMediaId);
      else if (room.mediaIds[0]) roomCandidateIds.add(room.mediaIds[0]);
      else {
        const roomAsset = data.media.find(
          (asset) =>
            asset.kind === "property_image" && asset.roomTypeId === room.id,
        );
        if (roomAsset) roomCandidateIds.add(roomAsset.id);
      }
    }
    const missing = data.media
      .filter(
        (asset) =>
          asset.kind === "property_image" &&
          roomCandidateIds.has(asset.id) &&
          !asset.imageUrl &&
          !fetchedCardPreviewIds.current.has(asset.id),
      )
      .map((asset) => asset.id);
    if (!missing.length) return;

    let cancelled = false;
    const batch = missing.slice(0, 20);
    const query = batch.map((id) => `id=${encodeURIComponent(id)}`).join("&");
    void fetch(
      `/api/partner/properties/${propertyId}/media/preview-urls?${query}`,
      { cache: "no-store" },
    )
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) return;
        if (cancelled) return;
        batch.forEach((id) => fetchedCardPreviewIds.current.add(id));
        const previews = Array.isArray(json.previews)
          ? (json.previews as { id: string; url: string }[])
          : [];
        if (!previews.length) return;
        setCardPreviewUrls((current) => ({
          ...current,
          ...Object.fromEntries(
            previews.map((item) => [item.id, item.url]),
          ),
        }));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [data, propertyId]);

  const rows = useMemo<RoomRow[]>(() => {
    if (!data) return [];
    return data.roomTypes.map((room) => ({
      room,
      rate: cheapestRate(data.ratePlans, room.id),
      image: roomImage(room, data.media, cardPreviewUrls),
    }));
  }, [data, cardPreviewUrls]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("tab") === "inventory"
      ? "inventory"
      : "details",
  );
  const [editorOpen, setEditorOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("tab") === "inventory",
  );
  const [createOpen, setCreateOpen] = useState(false);
  const selected =
    rows.find((row) => row.room.id === selectedId) ??
    (editorOpen && editorTab === "inventory" ? rows[0] : null);
  const openEditor = (roomId: string, tab: EditorTab) => {
    setSelectedId(roomId);
    setEditorTab(tab);
    setEditorOpen(true);
  };
  const closeEditor = () => {
    if (editorBusy) return;
    if (editorDirty && !window.confirm("Discard unsaved room changes?")) return;
    setEditorDirty(false);
    setEditorOpen(false);
    setSelectedId(null);
  };
  const openNewRoom = () => {
    setEditorOpen(false);
    setSelectedId(null);
    setCreateOpen(true);
  };
  const onRoomCreated = (room: ListingRoomType) => {
    listing.addRoomType(room);
    setSelectedId(room.id);
  };
  const newRoom: ListingRoomType = { id: "", name: "", description: "", inventory: 1, maxAdults: 2, maxChildren: 0, maxInfants: 0, bedConfigurations: [{ bedType: "double", count: 1 }], roomSizeSqFt: null, bathroomType: "private", amenityIds: [], mediaIds: [], coverMediaId: null, status: "active" };

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleteRoom = async (roomId: string, roomName: string) => {
    if (deletingId) return;
    const relatedRates =
      data?.ratePlans.filter((rate) => rate.roomTypeId === roomId).length ?? 0;
    const rateNote =
      relatedRates > 0
        ? ` Its ${relatedRates} rate plan(s) will also be archived.`
        : "";
    if (
      !window.confirm(
        `Archive "${roomName}"?${rateNote} Booking history is preserved. Pause this type instead if it has active reservations.`,
      )
    )
      return;
    setDeletingId(roomId);
    setDeleteError(null);
    try {
      await requestJson(
        `/api/partner/properties/${propertyId}/room-types/${roomId}`,
        undefined,
        "DELETE",
      );
      // Close the drawer if the deleted room was open, then drop it locally.
      if (selectedId === roomId) closeEditor();
      listing.removeRoomType(roomId);
    } catch (cause) {
      setDeleteError(
        cause instanceof Error
          ? cause.message
          : "Could not archive this room type.",
      );
    } finally {
      setDeletingId(null);
    }
  };

  /* ---------- derived metrics (real data only) ---------- */
  const totalRooms = rows.reduce(
    (sum, row) => sum + (row.room.inventory || 0),
    0,
  );
  const activeCategories = rows.filter(
    (r) => r.room.status === "active",
  ).length;
  const startingPaise = listing.startingNightlyPaise ?? listing.startingPricePaise;
  const [savingHourly, setSavingHourly] = useState(false);

  /* ---------- loading / empty states ---------- */
  if (!propertyId) {
    return (
      <div className="grid min-h-[50vh] place-items-center text-slate-400">
        <p className="text-sm font-semibold">
          Select a property from the top bar to manage its rooms.
        </p>
      </div>
    );
  }

  if (listing.loading && !data) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="h-7 w-7 animate-spin text-[#c89b3c]" />
          <p className="text-sm font-semibold">Loading rooms…</p>
        </div>
      </div>
    );
  }

  const backgroundRefreshing = listing.loading && Boolean(data);
  const filteredRows = rows.filter(
    ({ room }) =>
      room.name.toLowerCase().includes(search.toLowerCase()) &&
      (statusFilter === "all" || room.status === statusFilter),
  );

  return (
    <div className="space-y-6 text-[#061224] pb-16">
      {backgroundRefreshing && (
        <div
          className="fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-[#c89b3c]/15"
          role="status"
          aria-label="Refreshing"
        >
          <div className="hk-loading-bar h-full w-1/4 rounded-full bg-[#c89b3c]" />
        </div>
      )}

      {/* Sub-header / Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg sm:text-xl font-bold tracking-[-0.015em] text-[#061224]">
            Room configurations & rate plans
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-0.5 leading-relaxed font-medium">
            Manage your physical room types, pricing models, and guest-facing details
            for {property?.name ?? propertyName}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Integrated Hourly Stays Switch Chip */}
          <label
            title="Toggle flexible hourly stays (3h, 6h, 12h) for this property"
            className={`inline-flex h-9 items-center gap-2.5 rounded-xl border px-3 text-[13px] font-semibold shadow-2xs transition-all select-none ${
              savingHourly
                ? "opacity-60 cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500"
                : property?.bookingModes?.includes("hourly")
                  ? "border-amber-200/90 bg-amber-50/70 text-[#061224] hover:bg-amber-100/60 cursor-pointer"
                  : "border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            }`}
          >
            {savingHourly ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#c89b3c]" />
            ) : (
              <Clock3
                className={`h-4 w-4 ${
                  property?.bookingModes?.includes("hourly")
                    ? "text-[#b78929]"
                    : "text-slate-400"
                }`}
              />
            )}
            <span>Hourly stays</span>
            <input
              type="checkbox"
              disabled={savingHourly}
              checked={property?.bookingModes?.includes("hourly") ?? false}
              onChange={async (e) => {
                if (savingHourly) return;
                const checked = e.target.checked;
                const bookingModes: ("overnight" | "hourly")[] = checked
                  ? ["overnight", "hourly"]
                  : ["overnight"];
                setSettingsError("");
                setSavingHourly(true);
                try {
                  await requestJson(
                    `/api/partner/properties/${propertyId}`,
                    { bookingModes },
                    "PATCH",
                  );
                  listing.patchProperty({ bookingModes });
                } catch (error) {
                  setSettingsError(
                    error instanceof Error
                      ? error.message
                      : "Unable to save booking modes",
                  );
                } finally {
                  setSavingHourly(false);
                }
              }}
              className="sr-only peer"
              aria-label="Offer hourly stays at this property"
            />
            <div className="relative h-4 w-7 rounded-full bg-slate-300 transition-colors peer-checked:bg-[#061224] peer-focus:outline-none after:absolute after:start-[2px] after:top-[2px] after:h-3 after:w-3 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-3" />
          </label>

          <Link
            href={`/hotels/${property?.slug || property?.id || ""}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 text-[13px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 hover:border-slate-300 hover:text-[#061224] transition-all whitespace-nowrap"
          >
            <Eye className="h-4 w-4 text-slate-500" />
            Preview Guest View
          </Link>

          <button
            type="button"
            onClick={openNewRoom}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-[#061224] px-4 text-[13px] font-semibold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Room Type
          </button>
        </div>
      </div>

      {settingsError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
          {settingsError}
        </div>
      )}
      {property?.inventoryEngine !== "interval_v1" &&
        property?.bookingModes?.includes("hourly") && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-700">
            Hourly settings are saved, but hourly stays require Helpkey
            availability verification.
          </div>
        )}

      {/* Metrics (Executive Reserve Design) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <MetricCard
          icon={<BedDouble className="h-[18px] w-[18px]" />}
          label="Active room types"
          value={`${activeCategories} ${activeCategories === 1 ? "Type" : "Types"}`}
          hint="Room types currently enabled"
        />
        <MetricCard
          icon={<CheckCircle2 className="h-[18px] w-[18px]" />}
          label="Configured capacity"
          value={`${totalRooms} ${totalRooms === 1 ? "Room" : "Rooms"}`}
          valueClass="text-emerald-700"
          hint="Total capacity, not current availability"
        />
        <MetricCard
          icon={<IndianRupee className="h-[18px] w-[18px]" />}
          label="Base price from"
          value={
            startingPaise !== null
              ? formatPaise(startingPaise, { currency })
              : "Not set"
          }
          hint={
            listing.startingNightlyPaise !== null
              ? listing.startingHourlyPaise !== null
                ? `Hourly from ${formatPaise(listing.startingHourlyPaise, { currency })} / 2h`
                : "Nightly before overrides & taxes"
              : property?.approvalStatus === "approved" ? "Add a rate plan" : "Available after hotel approval"
          }
        />
        <MetricCard
          icon={<KeyRound className="h-[18px] w-[18px]" />}
          label="Rate Plans"
          value={String(data?.ratePlans.length ?? 0)}
          hint="Across all room types"
        />
      </div>

      {/* Room Types Toolbar */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] max-w-sm flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
              <input
                aria-label="Search room types"
                placeholder="Search room types..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full rounded-xl border border-slate-200/90 bg-white pl-9 pr-8 text-xs sm:text-[13px] font-medium text-[#061224] placeholder-slate-400 outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15 shadow-2xs"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Status Filter */}
            <div className="relative inline-flex items-center rounded-xl border border-slate-200/90 bg-white shadow-2xs">
              <select
                aria-label="Room type status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 appearance-none rounded-xl bg-transparent pl-3 pr-8 text-xs sm:text-[13px] font-semibold text-slate-700 outline-none cursor-pointer focus:ring-2 focus:ring-[#c89b3c]/15"
              >
                <option value="all">All room types ({rows.length})</option>
                <option value="active">
                  Active ({rows.filter((r) => r.room.status === "active").length})
                </option>
                <option value="paused">
                  Paused ({rows.filter((r) => r.room.status === "paused").length})
                </option>
              </select>
              <div className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400">
                <ChevronDown className="h-3.5 w-3.5" />
              </div>
            </div>
          </div>

          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 text-xs sm:text-[13px] font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 hover:text-[#061224] transition-all shadow-2xs cursor-pointer whitespace-nowrap"
            onClick={() => setPhotoEditor(true)}
          >
            <ImageIcon className="h-4 w-4 text-slate-500" />
            Upload & manage photos
          </button>
        </div>

        {deleteError && (
          <div
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
            role="alert"
          >
            <span>{deleteError}</span>
            <button
              type="button"
              onClick={() => setDeleteError(null)}
              className="shrink-0 rounded-md px-2 py-1 text-rose-600 hover:bg-rose-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {rows.length === 0 ? (
          <div className="grid min-h-[220px] place-items-center rounded-2xl border border-dashed border-slate-200 bg-white/60 p-8 text-center">
            <div>
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
                <BedDouble className="h-5 w-5" />
              </span>
              <h3 className="mt-3 text-base font-bold text-[#061224]">
                No room types yet
              </h3>
              <p className="mt-1 max-w-sm text-xs sm:text-sm font-medium text-slate-500">
                Add room types to get your property ready for review.
              </p>
              <button
                type="button"
                onClick={openNewRoom}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#061224] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0c1f3b] transition-colors"
              >
                <Plus className="h-4 w-4" /> Add Room Type
              </button>
            </div>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="grid min-h-[200px] place-items-center rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center">
            <div>
              <Search className="mx-auto h-8 w-8 text-slate-300" />
              <h3 className="mt-2 text-sm font-bold text-[#061224]">
                No room types match &ldquo;{search}&rdquo;
              </h3>
              <p className="mt-1 text-xs text-slate-500 font-medium">
                Try adjusting your search query or status filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("all");
                }}
                className="mt-3 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          </div>
        ) : (
          <div className="@container">
            <div className="grid grid-cols-1 gap-5 @[640px]:grid-cols-2 @[1060px]:grid-cols-3">
            {filteredRows.map(({ room, rate, image }) => {
              const selectedAmenities = [
                ...roomAmenitySelections(room.amenityIds, amenityOptions),
                ...(room.customAmenities ?? []).map(label => ({ id: `custom:${label}`, label })),
              ];
              const photoCount = room.mediaIds?.length || (image ? 1 : 0);
              const bedDesc = room.bedConfigurations?.length
                ? `${room.bedConfigurations[0].count} ${room.bedConfigurations[0].bedType}`
                : null;

              const overnightRate = cheapestRate(
                data?.ratePlans || [],
                room.id,
                "overnight",
              );
              const hourlyRate = cheapestRate(
                data?.ratePlans || [],
                room.id,
                "hourly",
              );
              const hourlyDuration = hourlyRate?.durationPrices?.reduce<DurationPrice | null>(
                (min, p) => (!min || p.pricePaise < min.pricePaise ? p : min),
                null,
              );

              return (
                <article
                  key={room.id}
                  className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white shadow-2xs hover:border-[#c89b3c]/80 hover:shadow-md transition-all duration-200 overflow-hidden"
                >
                  {/* Top Cover Media Header */}
                  <div className="relative h-44 w-full overflow-hidden bg-slate-100 border-b border-slate-100 shrink-0">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={image}
                        alt={room.name}
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="grid h-full place-items-center text-slate-300 bg-slate-50">
                        <div className="flex flex-col items-center gap-1.5">
                          <BedDouble className="h-8 w-8 text-slate-300" />
                          <span className="text-[11px] font-semibold text-slate-400">
                            No cover photo
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Overlaid Status Badge */}
                    <div className="absolute top-3 left-3 z-10">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-[0.01em] shadow-xs backdrop-blur-md ${
                          room.status === "paused"
                            ? "bg-slate-900/80 text-white border border-white/20"
                            : rate
                              ? "bg-emerald-950/80 text-emerald-300 border border-emerald-400/30"
                              : "bg-amber-950/80 text-amber-300 border border-amber-400/30"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            room.status === "paused"
                              ? "bg-slate-400"
                              : rate
                                ? "bg-emerald-400"
                                : "bg-amber-400"
                          }`}
                        />
                        {room.status === "paused"
                          ? "Paused"
                          : rate
                            ? "Rate configured"
                            : "No rate plan"}
                      </span>
                    </div>

                    {/* Overlaid Photo Management Trigger */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditor(room.id, "photos");
                      }}
                      title="Manage room photos"
                      className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-slate-900/75 hover:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs backdrop-blur-md transition-all cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5 text-slate-300" />
                      <span className="tabular-nums">
                        {photoCount} {photoCount === 1 ? "photo" : "photos"}
                      </span>
                    </button>
                  </div>

                  {/* Card Content Body */}
                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-3.5">
                      {/* Room Title & Specs */}
                      <div>
                        <h3 className="text-base sm:text-[17px] font-bold tracking-[-0.015em] text-[#061224] group-hover:text-[#0b1f3a] transition-colors truncate">
                          {room.name}
                        </h3>

                        {/* Spec Pills Strip */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                            <Layers className="h-3 w-3 text-slate-500" />
                            {room.inventory} {room.inventory === 1 ? "Room" : "Rooms"}
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                            <Users className="h-3 w-3 text-slate-500" />
                            {room.maxAdults} Guests max
                          </span>

                          {bedDesc && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 capitalize">
                              <BedDouble className="h-3 w-3 text-slate-400" />
                              {bedDesc}
                            </span>
                          )}

                          {room.roomSizeSqFt ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                              {room.roomSizeSqFt} sq ft
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Pricing Summary Box */}
                      <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 p-3 space-y-1.5">
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium text-slate-500">Night rate</span>
                          {overnightRate ? (
                            <span className="tabular-nums">
                              <strong className="text-[13px] font-bold text-[#b78929]">
                                {formatPaise(overnightRate.basePricePaise, { currency })}
                              </strong>{" "}
                              <span className="text-[11px] font-medium text-slate-500">
                                / night (from)
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-600">
                              Not configured
                            </span>
                          )}
                        </div>

                        <div className="flex items-baseline justify-between text-xs pt-1 border-t border-slate-200/50">
                          <span className="font-medium text-slate-500">Hourly rate</span>
                          {hourlyRate && hourlyDuration ? (
                            <span className="tabular-nums">
                              <strong className="text-[13px] font-bold text-[#b78929]">
                                {formatPaise(hourlyDuration.pricePaise, { currency })}
                              </strong>{" "}
                              <span className="text-[11px] font-medium text-slate-500">
                                / {hourlyDuration.hours}h (from)
                              </span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400">
                              {property?.bookingModes?.includes("hourly")
                                ? "Hourly plan not set"
                                : "Hourly disabled"}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Amenities Row */}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          {selectedAmenities.length === 0 ? (
                            <span className="text-slate-400 font-medium">
                              No amenities added
                            </span>
                          ) : (
                            <>
                              {selectedAmenities.slice(0, 3).map((amenity) => (
                                <span
                                  key={amenity.id}
                                  className="rounded-md border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 shadow-2xs truncate max-w-[110px]"
                                >
                                  {amenity.label}
                                </span>
                              ))}
                              {selectedAmenities.length > 3 && (
                                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                                  +{selectedAmenities.length - 3}
                                </span>
                              )}
                            </>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label={`Amenities for ${room.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditor(room.id, "amenities");
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                            selectedAmenities.length === 0
                              ? "border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 shadow-2xs"
                              : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 shadow-2xs"
                          }`}
                        >
                          {selectedAmenities.length === 0
                            ? "+ Add amenities"
                            : "Amenities"}
                        </button>
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="pt-3 border-t border-slate-100 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditor(room.id, "details");
                        }}
                        className="inline-flex h-9 flex-1 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#061224] px-2.5 text-[11px] sm:text-xs font-semibold text-white shadow-2xs hover:bg-[#0c1f3b] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all cursor-pointer whitespace-nowrap"
                      >
                        <Edit3 className="h-3.5 w-3.5 shrink-0" />
                        <span>Edit room</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditor(room.id, "inventory");
                        }}
                        className="inline-flex h-9 flex-1 min-w-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white px-2.5 text-[11px] sm:text-xs font-semibold text-[#061224] shadow-2xs hover:bg-slate-50 hover:border-slate-300 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all cursor-pointer whitespace-nowrap"
                      >
                        Availability
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditor(room.id, "rates");
                        }}
                        className="inline-flex h-9 flex-1 min-w-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white px-2.5 text-[11px] sm:text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 hover:border-slate-300 hover:text-[#061224] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all cursor-pointer whitespace-nowrap"
                      >
                        Manage prices
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteRoom(room.id, room.name);
                        }}
                        disabled={deletingId === room.id}
                        aria-label={`Archive ${room.name}`}
                        title="Archive room type"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-600 shadow-2xs hover:bg-rose-50 hover:border-rose-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all cursor-pointer"
                      >
                        {deletingId === room.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
            </div>
          </div>
        )}
      </div>

      {selected && (
        <Drawer
          open={editorOpen}
          onClose={closeEditor}
          title={`Edit ${selected.room.name}`}
          description="Room details, availability and guest prices"
          badge={<span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${selected.room.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{selected.room.status === "active" ? "Live" : "Paused"}</span>}
        >
          <RoomEditor
            key={`${selected.room.id}-${editorTab}`}
            propertyId={propertyId}
            timezone={property?.timezone ?? "Asia/Kolkata"}
            propertyHourlyEnabled={property?.bookingModes?.includes("hourly") ?? false}
            canAddPrices={property?.approvalStatus === "approved"}
            onPricingReload={listing.reload}
            room={selected.room}
            initialTab={editorTab}
            media={data?.media ?? []}
            policies={data?.policies ?? []}
            rates={(data?.ratePlans ?? []).filter(
              (rate) => rate.roomTypeId === selected.room.id,
            )}
            amenityOptions={amenityOptions}
            rooms={data?.roomTypes ?? []}
            onBusy={setEditorBusy}
            onDirty={setEditorDirty}
            onRoomUpdated={(room) => listing.updateRoomType(room.id, room)}
            onPhotoAdded={listing.addMedia}
            onPhotoUpdated={listing.updateMedia}
            onPhotoRemoved={listing.removeMedia}
            onRateAdded={listing.addRatePlan}
            onRateUpdated={(rate) => listing.updateRatePlan(rate.id, rate)}
          />
        </Drawer>
      )}

      <Drawer
        open={createOpen}
        onClose={() => {
          if (editorBusy) return;
          if (editorDirty && !window.confirm("Discard unsaved room changes?")) return;
          setEditorDirty(false);
          setCreateOpen(false);
          setSelectedId(null);
        }}
        title="Add room type"
        description="Set up room details, amenities, photos, availability and prices."
      >
        {createOpen && <RoomEditor
          propertyId={propertyId}
          timezone={property?.timezone ?? "Asia/Kolkata"}
          propertyHourlyEnabled={property?.bookingModes?.includes("hourly") ?? false}
          canAddPrices={property?.approvalStatus === "approved"}
          onPricingReload={listing.reload}
          room={selected?.room ?? newRoom}
          initialTab="details"
          media={data?.media ?? []}
          policies={data?.policies ?? []}
          rates={(data?.ratePlans ?? []).filter(rate => rate.roomTypeId === selectedId)}
          amenityOptions={amenityOptions}
          rooms={data?.roomTypes ?? []}
          onBusy={setEditorBusy}
          onDirty={setEditorDirty}
          onCreated={onRoomCreated}
          onRoomUpdated={room => listing.updateRoomType(room.id, room)}
          onPhotoAdded={listing.addMedia}
          onPhotoUpdated={listing.updateMedia}
          onPhotoRemoved={listing.removeMedia}
          onRateAdded={listing.addRatePlan}
          onRateUpdated={rate => listing.updateRatePlan(rate.id, rate)}
        />}
      </Drawer>

      <Drawer
        open={photoEditor}
        onClose={() => {
          if (!photoBusy) setPhotoEditor(false);
        }}
        title="Room photos"
        description="Upload photos and assign them to room types."
      >
        {data && propertyId && (
          <PhotosEditor
            propertyId={propertyId}
            listing={data}
            mutations={listing}
            onSaved={listing.reload}
            onBusyChange={setPhotoBusy}
          />
        )}
      </Drawer>
      {/* Sync footer */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs font-medium text-slate-500">
        <button
          type="button"
          onClick={() => listing.reload()}
          className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-slate-400 ${backgroundRefreshing ? "animate-spin" : ""}`}
          />
          <span>Refresh</span>
        </button>

        <div className="flex items-center gap-1.5 text-slate-600">
          {property?.approvalStatus === "approved" ? (
            <>
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>
                Approved listing. Guest availability depends on active rates and
                remaining capacity.
              </span>
            </>
          ) : (
            <>
              <Clock3 className="h-4 w-4 text-[#c89b3c]" />
              <span>Changes apply once your listing is approved.</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
