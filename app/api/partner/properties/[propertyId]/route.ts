import { roomGstPriceTreatment } from "@/lib/finance-settings/booking-tax";
import { loadRoomAmenityOptions } from "@/lib/partner/room-amenities-server";
import { loadPropertyAmenityCatalog } from "@/lib/amenities/catalog-server";
import { validatePropertyAmenities } from "@/lib/amenities/catalog";
import { invalidatePublic } from "@/lib/api/cache";
import { withApiHandler } from "@/lib/api/handler";
import { FieldValue, GeoPoint } from "firebase-admin/firestore";
import { ZodError } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { propertyOwner, propertyPatchSchema } from "@/lib/partner/service";
import { resolvePublicImage } from "@/lib/media-resolver";
import { enqueueProjection } from "@/lib/projections";

function serializeDate(value: unknown): string | null {
  if (value && typeof value === "object" && "toDate" in value && typeof (value as { toDate: unknown }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

function fieldLabel(path: Array<PropertyKey>) {
  const key = String(path[0] ?? "field");
  return ({
    name: "Property name",
    description: "Description",
    publicPhone: "Public phone",
    publicEmail: "Public email",
    verificationPhone: "Verification phone",
    verificationEmail: "Verification email",
    checkInTime: "Check-in time",
    checkOutTime: "Check-out time",
    floors: "Floors",
    totalPhysicalRooms: "Total rooms",
    address: "Address",
    googlePlaceId: "Map location",
    timezone: "Timezone",
  } as Record<string, string>)[key] ?? key;
}

function validationMessage(error: unknown) {
  if (!(error instanceof ZodError)) return error instanceof Error ? error.message : "Unable to save property.";
  const issue = error.issues[0];
  if (!issue) return "Check the highlighted details and try again.";
  const label = fieldLabel(issue.path);
  if (issue.path[0] === "publicPhone") return "Enter the public phone in international format, for example +919876543210.";
  if (issue.path[0] === "publicEmail") return "Enter a valid public email address.";
  if (issue.path[0] === "verificationPhone") return "Enter a valid verification contact phone number.";
  if (issue.path[0] === "verificationEmail") return "Enter a valid verification contact email address.";
  if (issue.path[0] === "description") return "Add a description of at least 20 characters.";
  return `${label}: ${issue.message}`;
}

const rawGET = async function GET(request: Request, { params }: RouteContext<"/api/partner/properties/[propertyId]">) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const { propertyId } = await params;
    const view = new URL(request.url).searchParams.get("view") === "rooms" ? "rooms" : "listing";
    const { propertyAccess } = await import("@/lib/partner/pms/access");
    await propertyAccess(user.uid, propertyId, view === "rooms" ? "rooms.read" : "listing.manage");
    const ref = adminDb.collection("properties").doc(propertyId);
    const [property, rooms, rates, policies, media, documents, amenityOptions, propertyAmenityCatalog, contact] = await Promise.all([
      ref.get(),
      adminDb.collection("roomTypes").where("propertyId", "==", propertyId).limit(50).get(),
      adminDb.collection("ratePlans").where("propertyId", "==", propertyId).limit(100).get(),
      adminDb.collection("cancellationPolicies").where("propertyId", "==", propertyId).limit(50).get(),
      adminDb.collection("mediaAssets").where("propertyId", "==", propertyId).get(),
      view === "listing" ? adminDb.collection("verificationDocuments").where("propertyId", "==", propertyId).limit(50).get() : Promise.resolve(null),
      loadRoomAmenityOptions(),
      loadPropertyAmenityCatalog(),
      view === "listing" ? adminDb.collection("propertyVerificationContacts").doc(propertyId).get() : Promise.resolve(null),
    ]);
    const p = property.data() ?? {};
    return Response.json({
      amenityOptions,
      propertyAmenityOptions: propertyAmenityCatalog.options,
      amenityLabels: propertyAmenityCatalog.labels,
      property: {
        id: property.id,
        name: p.name,
        slug: p.slug,
        propertyType: p.propertyType,
        description: p.description,
        address: p.address,
        latitude: p.geoPoint?.latitude,
        longitude: p.geoPoint?.longitude,
        googlePlaceId: p.googlePlaceId,
        timezone: p.timezone,
        bookingModes: p.bookingModes ?? ["overnight"],
        cleaningBufferMinutes: p.cleaningBufferMinutes ?? 30,
        inventoryEngine: p.inventoryEngine ?? "legacy",
        checkInTime: p.checkInTime,
        checkOutTime: p.checkOutTime,
        publicPhone: p.publicPhone,
        publicEmail: p.publicEmail,
        verificationPhone: contact?.get("verificationPhone") ?? null,
        verificationEmail: contact?.get("verificationEmail") ?? null,
        floors: p.floors ?? 0,
        totalPhysicalRooms: p.totalPhysicalRooms,
        otaUrls: p.otaUrls ?? [],
        amenityIds: p.amenityIds ?? [],
        roomAmenityIds: p.roomAmenityIds ?? [],
        childrenPolicy: p.childrenPolicy ?? {},
        petPolicy: p.petPolicy ?? {},
        smokingPolicy: p.smokingPolicy ?? {},
        identityRequirements: p.identityRequirements ?? {},
        minimumCheckInAge: p.minimumCheckInAge ?? null,
        additionalHouseRules: p.additionalHouseRules ?? null,
        coverMediaId: p.coverMediaId ?? null,
        cancellationPolicyIds: p.cancellationPolicyIds ?? [],
        onboarding: p.onboarding ?? { currentStep: 1, completedSteps: [] },
        status: p.status,
        approvalStatus: p.approvalStatus,
        reviewStage: p.reviewStage ?? null,
        rejectionReason: p.rejectionReason ?? null,
        ratingAverage: typeof p.ratingAverage === "number" ? p.ratingAverage : 0,
        ratingCount: typeof p.ratingCount === "number" ? p.ratingCount : 0,
        currency: typeof p.currency === "string" ? p.currency : "INR",
        submittedAt: serializeDate(p.submittedAt),
        updatedAt: serializeDate(p.updatedAt),
      },
      roomTypes: rooms.docs.filter((doc) => doc.data().status !== "archived").map((doc) => {
        const room = doc.data();
        return {
          id: doc.id,
          name: room.name,
          description: room.description,
          inventory: room.totalInventory,
          bookingModes: room.bookingModes ?? p.bookingModes ?? ["overnight"],
          cleaningBufferMinutes: room.cleaningBufferMinutes ?? p.cleaningBufferMinutes ?? 30,
          maxAdults: room.maxAdults,
          maxChildren: room.maxChildren ?? 0,
          maxInfants: room.maxInfants ?? 0,
          bedConfigurations: room.bedConfigurations ?? [],
          roomSizeSqFt: typeof room.roomSizeSqFt === "number" ? room.roomSizeSqFt : null,
          bathroomType: room.bathroomType === "shared" ? "shared" : "private",
          amenityIds: room.amenityIds ?? [],
          customAmenities: room.customAmenities ?? [],
          customAmenityCategories: room.customAmenityCategories ?? {},
          mediaIds: room.mediaIds ?? [],
          coverMediaId: room.coverMediaId ?? null,
          status: room.status === "paused" ? "paused" : "active",
        };
      }),
      ratePlans: rates.docs.filter((doc) => doc.data().status !== "archived").map((doc) => {
        const rate = doc.data();
        return {
          id: doc.id,
          name: rate.name,
          code: rate.code,
          bookingMode: rate.bookingMode ?? "overnight",
          pricingModel: rate.pricingModel ?? "nightly",
          durationPrices: rate.durationPrices ?? [],
          datePricingEnabled: rate.datePricingEnabled === true,
          arrivalWindow: rate.arrivalWindow ?? null,
          operatingWindow: rate.operatingWindow ?? null,
          allowMidnightCrossing: rate.allowMidnightCrossing ?? false,
          eligibleWeekdays: rate.eligibleWeekdays ?? null,
          minimumAdvanceMinutes: rate.stayRules?.minimumAdvanceMinutes ?? null,
          maximumAdvanceDays: rate.stayRules?.maximumAdvanceDays ?? null,
          minimumDurationMinutes: rate.stayRules?.minimumDurationMinutes ?? null,
          maximumDurationMinutes: rate.stayRules?.maximumDurationMinutes ?? null,
          basePricePaise: rate.basePricePaise,
          roomTypeId: rate.roomTypeId,
          breakfastIncluded: rate.breakfastIncluded === true,
          cancellationPolicyId: rate.cancellationPolicyId,
          paymentMode: rate.paymentMode ?? null,
          gstPriceTreatment: roomGstPriceTreatment(rate),
          customerFeePaise: rate.customerFeePaise ?? 0,
          depositBasisPoints: rate.depositBasisPoints ?? 2500,
          minimumNights: rate.stayRules?.minimumNights ?? 1,
          maximumNights: rate.stayRules?.maximumNights ?? null,
          status: rate.status === "paused" ? "paused" : "active",
        };
      }),
      policies: policies.docs.filter((doc) => doc.data().status !== "archived").map((doc) => ({ id: doc.id, ...doc.data() })),
      media: await Promise.all(media.docs.map(async (doc) => {
        const data = doc.data();
        const published = data.kind === "property_image"
          ? await resolvePublicImage(doc.id, data, typeof data.altText === "string" ? data.altText : "")
          : null;
        return {
          id: doc.id,
          kind: data.kind,
          category: data.category ?? null,
          roomTypeId: data.roomTypeId ?? null,
          fileName: data.fileName ?? null,
          altText: typeof data.altText === "string" ? data.altText : "",
          moderationStatus: data.moderationStatus ?? data.status ?? "pending",
          isCover: doc.id === (p.coverMediaId ?? null),
          imageUrl: published?.imageUrl ?? null,
        };
      })),
      documents: documents?.docs.map((doc) => { const data = doc.data(); return { id: doc.id, documentType: data.documentType, fileName: data.fileName ?? null, mimeType: data.mimeType ?? null, sizeBytes: data.sizeBytes ?? null, status: data.status ?? "pending", reviewReason: data.reviewReason ?? null, createdAt: serializeDate(data.createdAt) }; }) ?? [],
    });
  } catch {
    return Response.json({ error: "Property access required." }, { status: 403 });
  }
}

const rawPATCH = async function PATCH(request: Request, { params }: RouteContext<"/api/partner/properties/[propertyId]">) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const { propertyId } = await params;
    const ref = await propertyOwner(user.uid, propertyId);
    const patch = propertyPatchSchema.parse(await request.json());
    const location = patch.latitude !== undefined || patch.longitude !== undefined || patch.address || patch.googlePlaceId || patch.timezone;
    if (location && (patch.latitude === undefined || patch.longitude === undefined || !patch.address || !patch.googlePlaceId || !patch.timezone)) throw new Error("COMPLETE_PLACE_REQUIRED");
    if (patch.timezone) {
      try {
        Intl.DateTimeFormat(undefined, { timeZone: patch.timezone });
      } catch {
        throw new Error("INVALID_TIMEZONE");
      }
    }
    if (patch.mediaIds || patch.coverMediaId) {
      const current = await ref.get();
      const ids = patch.mediaIds ?? (Array.isArray(current.data()?.mediaIds) ? current.data()?.mediaIds : []);
      const required = [...new Set([...(ids as string[]), ...(patch.coverMediaId ? [patch.coverMediaId] : [])])];
      if (patch.coverMediaId && !ids.includes(patch.coverMediaId)) throw new Error("PROPERTY_COVER_MUST_BE_ASSIGNED");
      const assets = await Promise.all(required.map((id) => adminDb.collection("mediaAssets").doc(id).get()));
      if (assets.some((asset) => !asset.exists || asset.data()?.propertyId !== propertyId || asset.data()?.kind !== "property_image")) throw new Error("INVALID_PROPERTY_MEDIA");
    }
    if (patch.amenityIds !== undefined) {
      const [current, catalog] = await Promise.all([ref.get(), loadPropertyAmenityCatalog()]);
      const existingAmenityIds = Array.isArray(current.data()?.amenityIds)
        ? current.data()!.amenityIds.filter((id: unknown): id is string => typeof id === "string")
        : [];
      patch.amenityIds = validatePropertyAmenities(patch.amenityIds, existingAmenityIds, catalog.options);
    }
    const { verificationPhone, verificationEmail, ...propertyPatch } = patch;
    const update: Record<string, unknown> = { ...propertyPatch, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
    if (patch.latitude !== undefined && patch.longitude !== undefined) {
      update.geoPoint = new GeoPoint(patch.latitude, patch.longitude);
      update.geohash = `${patch.latitude.toFixed(4)}:${patch.longitude.toFixed(4)}`;
      delete update.latitude;
      delete update.longitude;
    }
    const batch = adminDb.batch();
    await adminDb.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data();
      if (patch.timezone && current?.inventoryEngine === "interval_v1" && patch.timezone !== current.timezone) {
        const calendars = await tx.get(adminDb.collection("inventoryCalendars").where("propertyId", "==", propertyId).limit(1));
        if (current.inventoryCutoverAt || !calendars.empty) throw new Error("TIMEZONE_LOCKED_AFTER_INVENTORY_CUTOVER");
      }
      tx.update(ref, update);
      if (verificationPhone !== undefined || verificationEmail !== undefined) {
        tx.set(adminDb.collection("propertyVerificationContacts").doc(propertyId), { ...(verificationPhone !== undefined ? { verificationPhone } : {}), ...(verificationEmail !== undefined ? { verificationEmail } : {}), updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid }, { merge: true });
      }
    });
    enqueueProjection(batch, "property_search", propertyId);
    await batch.commit(); await invalidatePublic("home", "search:*", "property:*", "bookable:*");
    return Response.json({ ok: true, property: { ...patch, updatedAt: new Date().toISOString() } });
  } catch (error) {
    return Response.json({ error: validationMessage(error) }, { status: 422 });
  }
}

export const GET = withApiHandler(rawGET, { route: "/api/partner/properties/[propertyId]", auth: "read", requireAuth: true, cache: "private" });
export const PATCH = withApiHandler(rawPATCH, { route: "/api/partner/properties/[propertyId]", auth: "strict", requireAuth: true, cache: "private" });
