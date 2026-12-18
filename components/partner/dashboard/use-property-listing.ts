"use client";
import type { TieredCancellationPolicy } from "@/lib/booking/cancellation-policy";
import type { RoomAmenityOption } from "@/lib/partner/room-amenities";
import type { PropertyAmenityOption } from "@/lib/amenities/catalog";
import type { GuestPolicies } from "@/lib/partner/guest-policies";

import { eligiblePricing } from "@/lib/booking/duration-pricing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { photoRequirements } from "@/lib/partner/photo-requirements";
import { DEFAULT_CURRENCY } from "@/lib/currency";
import { apiFetch } from "@/lib/api/client";
import { queryKeys } from "@/lib/query/keys";

export type ListingMedia = {
  id: string;
  kind: string;
  category: string | null;
  roomTypeId?: string | null;
  fileName: string | null;
  altText: string;
  moderationStatus: string;
  isCover: boolean;
  imageUrl: string | null;
};

export type ListingRatePlan = {
  minimumDurationMinutes?: number | null;
  maximumDurationMinutes?: number | null;
  minimumAdvanceMinutes?: number | null;
  maximumAdvanceDays?: number | null;
  eligibleWeekdays?: number[];
  datePricingEnabled?: boolean;
  breakfastIncluded?: boolean;
  bookingMode?: "overnight" | "hourly";
  pricingModel?: "nightly" | "duration";
  durationPrices?: { hours: number; pricePaise: number }[];
  allowMidnightCrossing?: boolean;
  arrivalWindow?: { start: string; end: string };
  operatingWindow?: { start: string; end: string };
  id: string;
  name: string;
  code: string;
  basePricePaise: number;
  roomTypeId: string;
  cancellationPolicyId: string;
  paymentMode?: string;
  gstPriceTreatment?: "included" | "extra";
  customerFeePaise?: number;
  depositBasisPoints?: number;
  minimumNights?: number;
  maximumNights?: number | null;
  status: "active" | "paused";
};

export type ListingRoomType = {
  bookingModes?: ("overnight" | "hourly")[];
  cleaningBufferMinutes?: number;
  id: string;
  name: string;
  description: string;
  inventory: number;
  maxAdults: number;
  maxChildren: number;
  maxInfants: number;
  bedConfigurations: Array<{ bedType: string; count: number }>;
  roomSizeSqFt: number | null;
  bathroomType: "private" | "shared";
  amenityIds: string[];
  customAmenities?: string[];
  customAmenityCategories?: Record<string, import("@/lib/partner/room-amenities").RoomAmenityCategory>;
  mediaIds: string[];
  coverMediaId: string | null;
  status: "active" | "paused";
};

export type ListingProperty = GuestPolicies & {
  slug?: string;
  bookingModes?: ("overnight" | "hourly")[];
  cleaningBufferMinutes?: number;
  inventoryEngine?: string;
  id: string;
  name: string;
  propertyType: string;
  description: string;
  address?: { line1?: string; city?: string; state?: string; postalCode?: string; countryCode?: string };
  latitude?: number;
  longitude?: number;
  googlePlaceId?: string;
  timezone?: string;
  coverMediaId: string | null;
  amenityIds: string[];
  cancellationPolicyIds: string[];
  checkInTime?: string;
  checkOutTime?: string;
  publicPhone?: string;
  publicEmail?: string;

  status: string;
  approvalStatus: string;
  reviewStage?: "preliminary" | "final" | null;
  rejectionReason: string | null;
  ratingAverage: number;
  ratingCount: number;
  currency: string;
  submittedAt: string | null;
  updatedAt: string | null;
};

export type RoomWithPrice = {
  id: string;
  name: string;
  inventory: number;
  fromPaise: number | null;
  paymentMode: string | null;
};

export type ListingResponse = {
  amenityOptions?: RoomAmenityOption[];
  propertyAmenityOptions?: PropertyAmenityOption[];
  amenityLabels?: Record<string, string>;
  property: ListingProperty;
  roomTypes: ListingRoomType[];
  ratePlans: ListingRatePlan[];
  policies: Array<{ id: string; name?: string; description?: string; refundableUntilHours?: number; cancellationFeePercent?: number } & Partial<Pick<TieredCancellationPolicy, "version" | "boundariesHours" | "charges">>>;
  media: ListingMedia[];
  documents: Array<{ id: string; documentType?: string; status?: string }>;
};

export type ChecklistItem = {
  id: "photos" | "amenities" | "basicInfo" | "location" | "rooms" | "policies" | "safetyDocs";
  label: string;
  complete: boolean;
  hint: string;
};

/** Maps a wizard editor step to each listing concern. Steps: 2 Location, 3 Details, 4 Rooms&Rates, 5 Facilities, 6 Photos, 7 Verification. */
export const EDIT_STEP = {
  basicInfo: 3,
  location: 2,
  photos: 6,
  rooms: 4,
  amenities: 5,
  policies: 4,
  safetyDocs: 7,
} as const;


/** Property-image assets that count toward the listing (pending or approved). */
function sellablePhotos(media: ListingMedia[]): ListingMedia[] {
  return media.filter(
    (asset) =>
      asset.kind === "property_image" &&
      ["pending", "approved"].includes(asset.moderationStatus),
  );
}

/**
 * Builds the submission checklist. Mirrors the server-side `submit()` validator
 * so the UI never promises readiness the backend would reject.
 */
function buildChecklist(data: ListingResponse): ChecklistItem[] {
  const { property, roomTypes, media, documents } = data;
  const photoCheck = photoRequirements(media, roomTypes, property.coverMediaId);

  const sellableRooms = new Set(roomTypes.map((room) => room.id));
  const documentKinds = new Set(
    documents
      .filter((doc) => ["pending", "approved"].includes(doc.status ?? ""))
      .map((doc) => doc.documentType),
  );

  const missingBasic = [
    !property.name && "hotel name",
    (!property.description || property.description.trim().length < 20) && "description",
    !property.publicPhone && "public phone",
    !property.publicEmail && "public email",
    !property.checkInTime && "check-in time",
    !property.checkOutTime && "check-out time",
  ].filter(Boolean) as string[];
  const basicInfoComplete = missingBasic.length === 0;
  const locationComplete = Boolean(property.address?.city && property.googlePlaceId);
  const roomsComplete = sellableRooms.size > 0;
  const policiesComplete = property.cancellationPolicyIds.length > 0;

  const safetyDocsComplete = (
    ["pan", "government_id_front", "government_id_back"] as const
  ).every((kind) => documentKinds.has(kind));

  return [
    {
      id: "photos",
      label: "Photos and videos",
      complete: photoCheck.complete,
      hint: photoCheck.complete ? "Cover, exterior and room photos ready." : photoCheck.missing.join("; "),
    },
    {
      id: "amenities",
      label: "Amenities",
      complete: property.amenityIds.length > 0,
      hint: property.amenityIds.length > 0 ? "Facilities listed." : "Add your facilities.",
    },
    {
      id: "basicInfo",
      label: "Basic Info",
      complete: basicInfoComplete,
      hint: basicInfoComplete ? "Details complete." : `Add ${missingBasic.join(", ")}.`,
    },
    {
      id: "location",
      label: "Location",
      complete: locationComplete,
      hint: locationComplete ? "Property location confirmed." : "Add city and confirmed map location.",
    },
    {
      id: "rooms",
      label: "Rooms",
      complete: roomsComplete,
      hint: roomsComplete ? "Room types configured." : "Add at least one room type.",
    },
    {
      id: "policies",
      label: "Policies",
      complete: policiesComplete,
      hint: policiesComplete
        ? "Cancellation policy added."
        : "Add a cancellation policy.",
    },
    {
      id: "safetyDocs",
      label: "Safety Docs",
      complete: safetyDocsComplete,
      hint: safetyDocsComplete
        ? "Verification documents uploaded."
        : "Upload PAN card and Government ID (front & back).",
    },
  ];
}

export function usePropertyListing(propertyId: string | undefined, view: "listing" | "rooms" = "listing") {
  const queryClient = useQueryClient();
  const key = useMemo(() => propertyId
    ? (view === "rooms" ? queryKeys.partnerRooms(propertyId) : queryKeys.partnerListing(propertyId, view))
    : (["partner", "no-property", view] as const), [propertyId, view]);
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(propertyId),
    queryFn: ({ signal }) => apiFetch<ListingResponse>(`/api/partner/properties/${propertyId}?view=${view}`, { signal, cache: "no-store" }),
    staleTime: 30_000,
  });
  const data = query.data ?? null;
  const reload = useCallback(() => void queryClient.invalidateQueries({ queryKey: key, exact: true }), [key, queryClient]);

  /**
   * Applies a locally-known change to the in-memory snapshot without a network
   * refetch. Each write endpoint returns the affected entity, so the UI stays
   * consistent while avoiding the expensive full-listing GET on every action.
   */
  const applyPatch = useCallback((mutate: (current: ListingResponse) => ListingResponse) => {
    queryClient.setQueryData<ListingResponse>(key, (current) => current ? mutate(current) : current);
  }, [key, queryClient]);

  const patchProperty = useCallback(
    (fields: Partial<ListingProperty>) =>
      applyPatch((current) => ({ ...current, property: { ...current.property, ...fields } })),
    [applyPatch],
  );

  const addRoomType = useCallback(
    (room: ListingRoomType) =>
      applyPatch((current) => ({ ...current, roomTypes: [...current.roomTypes, room] })),
    [applyPatch],
  );

  const updateRoomType = useCallback(
    (roomTypeId: string, fields: Partial<ListingRoomType>) =>
      applyPatch((current) => ({
        ...current,
        roomTypes: current.roomTypes.map((room) => (room.id === roomTypeId ? { ...room, ...fields } : room)),
      })),
    [applyPatch],
  );

  const removeRoomType = useCallback(
    (roomTypeId: string) =>
      applyPatch((current) => ({
        ...current,
        roomTypes: current.roomTypes.filter((room) => room.id !== roomTypeId),
        // Rate plans are cascade-deleted server-side; drop them locally too so
        // metrics and the starting-rate derive correctly without a refetch.
        ratePlans: current.ratePlans.filter((rate) => rate.roomTypeId !== roomTypeId),
      })),
    [applyPatch],
  );

  const addRatePlan = useCallback(
    (rate: ListingRatePlan) =>
      applyPatch((current) => ({ ...current, ratePlans: [...current.ratePlans, rate] })),
    [applyPatch],
  );

  const updateRatePlan = useCallback(
    (ratePlanId: string, fields: Partial<ListingRatePlan>) =>
      applyPatch((current) => ({
        ...current,
        ratePlans: current.ratePlans.map((rate) => (rate.id === ratePlanId ? { ...rate, ...fields } : rate)),
      })),
    [applyPatch],
  );

  const addPolicy = useCallback(
    (policy: { id: string; name?: string }) =>
      applyPatch((current) => ({
        ...current,
        policies: [...current.policies, policy],
        property: {
          ...current.property,
          cancellationPolicyIds: current.property.cancellationPolicyIds.includes(policy.id)
            ? current.property.cancellationPolicyIds
            : [...current.property.cancellationPolicyIds, policy.id],
        },
      })),
    [applyPatch],
  );

  const removePolicy = useCallback(
    (policyId: string) => applyPatch((current) => ({
      ...current,
      policies: current.policies.filter((policy) => policy.id !== policyId),
      property: {
        ...current.property,
        cancellationPolicyIds: current.property.cancellationPolicyIds.filter((id) => id !== policyId),
      },
    })),
    [applyPatch],
  );

  const addMedia = useCallback(
    (media: ListingMedia, coverMediaId?: string | null) =>
      applyPatch((current) => ({
        ...current,
        media: [...current.media, media],
        property: {
          ...current.property,
          coverMediaId: coverMediaId ?? current.property.coverMediaId,
        },
      })),
    [applyPatch],
  );

  const setCoverMedia = useCallback(
    (mediaId: string) =>
      applyPatch((current) => ({
        ...current,
        property: { ...current.property, coverMediaId: mediaId },
        media: current.media.map((asset) => ({ ...asset, isCover: asset.id === mediaId })),
      })),
    [applyPatch],
  );

  const removeMedia = useCallback(
    (mediaId: string, coverMediaId: string | null) =>
      applyPatch((current) => ({
        ...current,
        media: current.media.filter((asset) => asset.id !== mediaId).map((asset) => ({ ...asset, isCover: asset.id === coverMediaId })),
        property: { ...current.property, coverMediaId },
        roomTypes: current.roomTypes.map((room) => {
          const mediaIds = room.mediaIds.filter((id) => id !== mediaId);
          return { ...room, mediaIds, coverMediaId: room.coverMediaId === mediaId ? mediaIds[0] ?? null : room.coverMediaId };
        }),
      })),
    [applyPatch],
  );

  const updateMedia = useCallback(
    (mediaId: string, fields: Partial<ListingMedia>) => applyPatch((current) => ({
      ...current,
      media: current.media.map((asset) => asset.id === mediaId ? { ...asset, ...fields } : asset),
    })),
    [applyPatch],
  );

  const addDocument = useCallback(
    (document: { id: string; documentType?: string; status?: string }) =>
      applyPatch((current) => ({
        ...current,
        documents: [
          ...current.documents.filter((existing) => existing.documentType !== document.documentType),
          document,
        ],
      })),
    [applyPatch],
  );

  const checklist = useMemo(() => (data ? buildChecklist(data) : []), [data]);

  const photos = useMemo(
    () => (data ? sellablePhotos(data.media) : []),
    [data],
  );

  const startingNightlyPaise = useMemo(() => {
    if (!data?.ratePlans.length) return null;
    const overnightPlans = data.ratePlans.filter(
      (rate) =>
        rate.status === "active" &&
        eligiblePricing(rate) &&
        rate.bookingMode !== "hourly" &&
        rate.basePricePaise > 0,
    );
    if (!overnightPlans.length) return null;
    return Math.min(...overnightPlans.map((r) => r.basePricePaise));
  }, [data]);

  const startingHourlyPaise = useMemo(() => {
    if (!data?.ratePlans.length) return null;
    const hourlyPlans = data.ratePlans.filter(
      (rate) =>
        rate.status === "active" &&
        eligiblePricing(rate) &&
        rate.bookingMode === "hourly",
    );
    if (!hourlyPlans.length) return null;
    const prices = hourlyPlans
      .map((r) => {
        const firstDuration = r.durationPrices?.[0];
        return firstDuration?.pricePaise || r.basePricePaise;
      })
      .filter((p): p is number => typeof p === "number" && p > 0);
    return prices.length ? Math.min(...prices) : null;
  }, [data]);

  const startingPricePaise = useMemo(() => {
    if (startingNightlyPaise !== null) return startingNightlyPaise;
    if (!data?.ratePlans.length) return null;
    const prices = data.ratePlans
      .filter((rate) => rate.status === "active" && eligiblePricing(rate))
      .map((rate) => rate.basePricePaise)
      .filter((value): value is number => typeof value === "number" && value > 0);
    return prices.length ? Math.min(...prices) : null;
  }, [data, startingNightlyPaise]);

  // Join room types with their cheapest rate plan for the Rooms Summary card.
  const roomsWithPricing = useMemo<RoomWithPrice[]>(() => {
    if (!data) return [];
    return data.roomTypes.map((room) => {
      const rates = data.ratePlans.filter((rate) => rate.roomTypeId === room.id && rate.status === "active" && eligiblePricing(rate) && rate.basePricePaise > 0);
      const cheapest = rates.reduce<ListingRatePlan | null>(
        (min, rate) => (!min || rate.basePricePaise < min.basePricePaise ? rate : min),
        null,
      );
      return {
        id: room.id,
        name: room.name,
        inventory: room.inventory,
        fromPaise: cheapest ? cheapest.basePricePaise : null,
        paymentMode: cheapest?.paymentMode ?? null,
      };
    });
  }, [data]);

  const currency = data?.property.currency ?? DEFAULT_CURRENCY;

  return {
    data,
    property: data?.property,
    photos,
    checklist,
    roomsWithPricing,
    startingPricePaise,
    startingNightlyPaise,
    startingHourlyPaise,
    currency,
    loading: query.isPending,
    error: query.error instanceof Error ? query.error.message : "",
    reload,
    patchProperty,
    addRoomType,
    updateRoomType,
    removeRoomType,
    addRatePlan,
    updateRatePlan,
    addPolicy,
    removePolicy,
    addMedia,
    updateMedia,
    setCoverMedia,
    removeMedia,
    addDocument,
  };
}

export type PropertyListingData = ReturnType<typeof usePropertyListing>;

/** Local-mutation callbacks editors use to update the snapshot without a refetch. */
export type ListingMutations = Pick<
  PropertyListingData,
  "patchProperty" | "addRoomType" | "updateRoomType" | "removeRoomType" | "addRatePlan" | "updateRatePlan" | "addPolicy" | "removePolicy" | "addMedia" | "setCoverMedia" | "removeMedia" | "addDocument" | "reload"
>;

/**
 * Fetches short-lived signed preview URLs for private (pending-review) property
 * images that do not yet have a published CDN `imageUrl`.
 */
export function usePrivatePhotoPreviews(
  propertyId: string | undefined,
  media: ListingMedia[],
): Record<string, string> {
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const fetchedIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!propertyId) return undefined;
    const missingIds = media
      .filter(
        (asset) =>
          asset.kind === "property_image" &&
          !asset.imageUrl &&
          !fetchedIds.current.has(asset.id),
      )
      .map((asset) => asset.id);
    if (!missingIds.length) return undefined;

    let cancelled = false;
    const batch = missingIds.slice(0, 20);
    const search = batch.map((id) => `id=${encodeURIComponent(id)}`).join("&");

    void fetch(
      `/api/partner/properties/${propertyId}/media/preview-urls?${search}`,
      { cache: "no-store" },
    )
      .then(async (response) => {
        if (!response.ok) return;
        const json = (await response.json()) as {
          previews?: Array<{ id: string; url: string }>;
        };
        if (cancelled) return;
        batch.forEach((id) => fetchedIds.current.add(id));
        const previews = Array.isArray(json.previews) ? json.previews : [];
        if (previews.length) {
          setPreviewUrls((current) => ({
            ...current,
            ...Object.fromEntries(previews.map((item) => [item.id, item.url])),
          }));
        }
      })
      .catch(() => {
        // Keep fallback placeholder if preview signing is temporarily unavailable.
      });

    return () => {
      cancelled = true;
    };
  }, [propertyId, media]);

  return previewUrls;
}
