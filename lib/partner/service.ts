import { gstPriceTreatmentSchema } from "@/lib/finance-settings/booking-tax";
import { guestPolicyFields } from "@/lib/partner/guest-policies";
import { eligiblePricing, validDurationPrices } from "@/lib/booking/duration-pricing";
import { listingPhotoRequirements, photoRequirements } from "@/lib/partner/photo-requirements";
import "server-only";

import { FieldValue, GeoPoint, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { recordReviewEvent } from "@/lib/partner/review-events";
import { getUserByUid } from "@/lib/auth/users";
import { apiContext } from "@/lib/api/context";
import { cacheKey, withRedis } from "@/lib/redis";
import { invalidateUserSessions } from "@/lib/auth/session";
import { enqueueProjection } from "@/lib/projections";

const propertyTypes = ["hotel", "apartment", "villa", "resort", "hostel", "guest_house", "homestay", "other"] as const;
const startDraftOptionsSchema = z.object({ propertyType: z.enum(propertyTypes).optional(), city: z.string().trim().min(2).max(120).optional(), countryCode: z.literal("IN").optional() }).strict();
const address = z.object({ line1: z.string().min(2), line2: z.string().nullable().default(null), landmark: z.string().nullable().default(null), city: z.string().min(2), district: z.string().nullable().default(null), state: z.string().min(2), postalCode: z.string().min(4), countryCode: z.literal("IN") });
const bookingSettings = {
  bookingModes: z.array(z.enum(["overnight", "hourly"])).min(1).max(2).optional(),
  cleaningBufferMinutes: z.number().int().min(0).max(1440).multipleOf(15).optional(),
};
const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const rateTiming = {
  bookingMode: z.enum(["overnight", "hourly"]).optional(),
  pricingModel: z.enum(["nightly", "duration"]).optional(),
  durationPrices: z.array(z.object({ hours: z.number().int().min(1).max(24), pricePaise: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }).strict()).min(1).max(24).refine(validDurationPrices, "Enter a unique, positive price for each duration.").optional(),
  allowMidnightCrossing: z.boolean().optional(),
  arrivalWindow: z.object({ start: timeOfDay, end: timeOfDay }).strict().optional(),
  operatingWindow: z.object({ start: timeOfDay, end: timeOfDay }).strict().optional(),
  eligibleWeekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
  minimumDurationMinutes: z.number().int().min(15).max(1440).multipleOf(15).optional(),
  maximumDurationMinutes: z.number().int().min(15).max(1440).multipleOf(15).optional(),
  minimumAdvanceMinutes: z.number().int().min(0).max(525600).optional(),
  maximumAdvanceDays: z.number().int().min(0).max(365).optional(),
};
export const onboardingSchema = z.object({ createNew: z.boolean().optional().default(false), businessName: z.string().min(2).max(120), businessEmail: z.string().email(), businessPhone: z.string().regex(/^\+\d{6,15}$/), businessAddress: address, property: z.object({ name: z.string().min(2).max(140), propertyType: z.enum(propertyTypes), roomCount: z.number().int().min(1).max(500), address, latitude: z.number().gte(-90).lte(90), longitude: z.number().gte(-180).lte(180), googlePlaceId: z.string().min(1), timezone: z.string().refine((value) => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }, "INVALID_TIMEZONE") }) }).strict();
export const verificationContactSchema = z.object({ verificationPhone: z.string().regex(/^\+\d{6,15}$/), verificationEmail: z.string().email() });
export const propertyPatchSchema = z.object({ verificationPhone: verificationContactSchema.shape.verificationPhone.optional(), verificationEmail: verificationContactSchema.shape.verificationEmail.optional(), ...bookingSettings, name: z.string().min(2).max(140).optional(), propertyType: z.enum(propertyTypes).optional(), description: z.string().min(20).max(6000).optional(), checkInTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), publicPhone: z.string().regex(/^\+\d{6,15}$/).optional(), publicEmail: z.string().email().optional(), floors: z.number().int().min(0).max(200).optional(), totalPhysicalRooms: z.number().int().min(1).max(500).optional(), otaUrls: z.array(z.string().url()).max(10).optional(), amenityIds: z.array(z.string()).max(100).optional(), roomAmenityIds: z.array(z.string()).max(100).optional(), mediaIds: z.array(z.string()).max(50).optional(), coverMediaId: z.string().nullable().optional(), cancellationPolicyIds: z.array(z.string()).max(10).optional(), ...guestPolicyFields, address: address.optional(), latitude: z.number().gte(-90).lte(90).optional(), longitude: z.number().gte(-180).lte(180).optional(), googlePlaceId: z.string().min(1).optional(), timezone: z.string().refine((value) => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }, "INVALID_TIMEZONE").optional() }).strict();
export const roomTypeSchema = z.object({ ...bookingSettings, name: z.string().min(2), description: z.string().min(10).max(3000), totalInventory: z.number().int().min(1).max(500), maxAdults: z.number().int().min(1).max(20), maxChildren: z.number().int().min(0).max(20), maxInfants: z.number().int().min(0).max(10), bedConfigurations: z.array(z.object({ bedType: z.string().min(1), count: z.number().int().min(1) })).min(1).max(10), roomSizeSqFt: z.number().int().min(1).max(10000).nullable().optional(), bathroomType: z.enum(["private", "shared"]).optional(), amenityIds: z.array(z.string()).max(50).optional() }).strict();
export const ratePlanSchema = z.object({ enableHourly: z.boolean().optional(), ...rateTiming, gstPriceTreatment: gstPriceTreatmentSchema.default("extra"), breakfastIncluded: z.boolean().default(false), roomTypeId: z.string().min(1), name: z.string().min(2), code: z.string().regex(/^[A-Z0-9_-]{2,32}$/).optional(), basePricePaise: z.number().int().min(1).optional(), cancellationPolicyId: z.string().min(1), paymentMode: z.enum(["full", "deposit", "pay_at_property"]).default("full"), customerFeePaise: z.number().int().min(0).default(0), depositBasisPoints: z.number().int().min(0).max(10000).default(2500), minimumNights: z.number().int().min(1).max(365).default(1), maximumNights: z.number().int().min(1).max(365).nullable().default(null) }).strict().refine(eligiblePricing, { message: "Enter a valid hourly duration price list or nightly rate.", path: ["durationPrices"] }).refine(value => value.bookingMode === "hourly" || (value.basePricePaise ?? 0) > 0, { message: "Enter a nightly price.", path: ["basePricePaise"] }).refine((value) => value.maximumNights === null || value.maximumNights >= value.minimumNights, { message: "MAXIMUM_NIGHTS_TOO_LOW" });
const bedConfigurationSchema = z.object({ bedType: z.string().min(1).max(60), count: z.number().int().min(1).max(10) });
export const roomTypePatchSchema = z.object({ customAmenityCategories: z.record(z.string().min(2).max(80), z.string().trim().min(2).max(80).regex(/^[^\u0000-\u001f\u007f]+$/)).optional(), customAmenities: z.array(z.string().trim().min(2).max(80)).max(50).optional(), ...bookingSettings, name: z.string().min(2).max(140).optional(), description: z.string().min(10).max(3000).optional(), totalInventory: z.number().int().min(1).max(500).optional(), maxAdults: z.number().int().min(1).max(20).optional(), maxChildren: z.number().int().min(0).max(20).optional(), maxInfants: z.number().int().min(0).max(10).optional(), bedConfigurations: z.array(bedConfigurationSchema).min(1).max(10).optional(), roomSizeSqFt: z.number().int().min(1).max(10000).nullable().optional(), bathroomType: z.enum(["private", "shared"]).optional(), amenityIds: z.array(z.string()).max(50).optional(), mediaIds: z.array(z.string().min(1)).max(50).optional(), coverMediaId: z.string().min(1).nullable().optional(), status: z.enum(["active", "paused"]).optional() }).strict().refine((value) => Object.keys(value).length > 0, { message: "NOTHING_TO_UPDATE" });
export const ratePlanPatchSchema = z.object({ ...rateTiming, gstPriceTreatment: gstPriceTreatmentSchema.optional(), breakfastIncluded: z.boolean().optional(), name: z.string().min(2).max(140).optional(), code: z.string().regex(/^[A-Z0-9_-]{2,32}$/).optional(), basePricePaise: z.number().int().min(1).optional(), paymentMode: z.enum(["full", "deposit", "pay_at_property"]).optional(), cancellationPolicyId: z.string().min(1).optional(), customerFeePaise: z.number().int().min(0).optional(), depositBasisPoints: z.number().int().min(0).max(10000).optional(), minimumNights: z.number().int().min(1).max(365).optional(), maximumNights: z.number().int().min(1).max(365).nullable().optional(), status: z.enum(["active", "paused"]).optional() }).strict().refine((value) => Object.keys(value).length > 0, { message: "NOTHING_TO_UPDATE" }).refine((value) => !value.minimumNights || value.maximumNights === undefined || value.maximumNights === null || value.maximumNights >= value.minimumNights, { message: "MAXIMUM_NIGHTS_TOO_LOW" });
export const cancellationPolicySchema = z.object({ name: z.string().min(2).max(100), description: z.string().min(10).max(2000), refundableUntilHours: z.number().int().min(0).max(8760), cancellationFeePercent: z.number().int().min(0).max(100) }).strict();
export const stepSchema = z.object({ step: z.number().int().min(1).max(8), completed: z.boolean().default(true) }).strict();

export async function requireRole(uid: string, role: "partner" | "admin") { const contextual = apiContext.actor(); const user = contextual?.uid === uid ? contextual : await getUserByUid(uid); if (!user || !user.isActive || !user.roles.includes(role)) throw new Error("FORBIDDEN"); return user; }
export async function propertyOwner(uid: string, propertyId: string) {
  await requireRole(uid, "partner");
  const { propertyAccess } = await import("@/lib/partner/pms/access");
  try { await propertyAccess(uid, propertyId, "property.manage"); } catch (error) { if (error && typeof error === "object" && "status" in error && error.status === 403) throw new Error("FORBIDDEN"); throw error; }
  return adminDb.collection("properties").doc(propertyId);
}
const slug = (name: string, id: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 70)}-${id.slice(0, 6)}`;

export async function beginOnboarding(uid: string, raw: unknown) {
  const input = onboardingSchema.parse(raw); const userRef = adminDb.collection("users").doc(uid); const partnerRef = adminDb.collection("partnerProfiles").doc(uid);
  const result = await adminDb.runTransaction(async (tx) => { const user = await tx.get(userRef); const oldPartner = await tx.get(partnerRef); if (!user.exists || user.data()?.accountStatus !== "active") throw new Error("FORBIDDEN"); const propertyId = input.createNew ? adminDb.collection("properties").doc().id : oldPartner.data()?.primaryDraftPropertyId || adminDb.collection("properties").doc().id; const propertyRef = adminDb.collection("properties").doc(propertyId); const existingProperty = await tx.get(propertyRef); const allRoles = new Set(Array.isArray(user.data()?.roles) ? user.data()?.roles : ["customer"]); allRoles.add("partner");
    tx.set(userRef, { roles: [...allRoles], updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }, { merge: true });
    tx.set(partnerRef, { userId: uid, businessName: input.businessName, businessEmail: input.businessEmail.toLowerCase(), businessPhone: input.businessPhone, businessAddress: input.businessAddress, gstin: null, pan: null, onboardingStatus: "property_setup", kycStatus: "not_started", payoutEligibility: "blocked", defaultCommissionBps: null, primaryDraftPropertyId: propertyId, createdAt: oldPartner.exists ? oldPartner.data()?.createdAt : FieldValue.serverTimestamp(), createdBy: oldPartner.exists ? oldPartner.data()?.createdBy : uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, deletedAt: null }, { merge: true });
    tx.set(propertyRef, { ...(!existingProperty.exists ? { inventoryEngine: "interval_v1", marketplaceFirstActivationPending: true } : {}), ownerId: uid, partnerId: uid, name: input.property.name, slug: slug(input.property.name, propertyId), propertyType: input.property.propertyType, description: "", address: input.property.address, geoPoint: new GeoPoint(input.property.latitude, input.property.longitude), geohash: `${input.property.latitude.toFixed(4)}:${input.property.longitude.toFixed(4)}`, googlePlaceId: input.property.googlePlaceId, timezone: input.property.timezone, checkInTime: "14:00", checkOutTime: "11:00", bookingModes: ["overnight"], publicPhone: input.businessPhone, publicEmail: input.businessEmail.toLowerCase(), supportContact: null, floors: 0, otaUrls: [], onboarding: { currentStep: 1, completedSteps: [], lastSavedAt: FieldValue.serverTimestamp() }, roomTypeCount: 0, totalPhysicalRooms: input.property.roomCount, currency: "INR", customerFeeRule: null, partnerCommissionRule: { type: "percentage", basisPoints: 0 }, payAtPropertyEnabled: false, depositsEnabled: false, defaultLanguage: "en", supportedLanguages: ["en"], amenityIds: [], roomAmenityIds: [], mediaIds: [], coverMediaId: null, cancellationPolicyIds: [], childrenPolicy: {}, petPolicy: {}, smokingPolicy: {}, identityRequirements: {}, status: "draft", approvalStatus: "not_submitted", rejectionReason: null, submittedAt: null, approvedAt: null, pausedAt: null, suspendedUntil: null, ratingAverage: 0, ratingCount: 0, minimumDisplayPricePaise: null, isBookable: false, createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, deletedAt: null }, { merge: true });
    tx.set(adminDb.collection("propertyMemberships").doc(`${propertyId}_${uid}`), { propertyId, userId: uid, role: "owner", permissions: ["*"], status: "active", createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, deletedAt: null }, { merge: true }); return { propertyId }; });
  await Promise.all([invalidateUserSessions(uid), withRedis((redis) => redis.del(cacheKey("membership", uid, result.propertyId)))]);
  return result;
}
export async function startPropertyDraft(uid: string, name: string, rawOptions: unknown = {}) {
  if (name.trim().length < 2 || name.trim().length > 140) throw new Error("PROPERTY_NAME_REQUIRED");
  const options = startDraftOptionsSchema.parse(rawOptions);
  await requireRole(uid, "partner").catch(async () => { const userRef = adminDb.collection("users").doc(uid); await userRef.set({ roles: FieldValue.arrayUnion("partner"), updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }, { merge: true }); });
  const propertyRef = adminDb.collection("properties").doc();
  const hasExplicitType = Boolean(options.propertyType);
  await propertyRef.set({ marketplaceFirstActivationPending: true, inventoryEngine: "interval_v1", bookingModes: ["overnight"], ownerId: uid, partnerId: uid, name: name.trim(), slug: slug(name, propertyRef.id), propertyType: options.propertyType ?? "hotel", description: "", address: options.city ? { city: options.city, countryCode: options.countryCode ?? "IN" } : {}, geoPoint: null, geohash: null, googlePlaceId: null, timezone: "Asia/Kolkata", checkInTime: "14:00", checkOutTime: "11:00", publicPhone: null, publicEmail: null, floors: 0, totalPhysicalRooms: 1, otaUrls: [], amenityIds: [], roomAmenityIds: [], mediaIds: [], coverMediaId: null, cancellationPolicyIds: [], childrenPolicy: {}, petPolicy: {}, smokingPolicy: {}, identityRequirements: {}, onboarding: { currentStep: hasExplicitType ? 2 : 1, completedSteps: hasExplicitType ? [1] : [], initialBasicsConfirmed: true, lastSavedAt: FieldValue.serverTimestamp() }, status: "draft", approvalStatus: "not_submitted", rejectionReason: null, isBookable: false, createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, deletedAt: null });
  await adminDb.collection("propertyMemberships").doc(`${propertyRef.id}_${uid}`).set({ propertyId: propertyRef.id, userId: uid, role: "owner", permissions: ["*"], status: "active", createdAt: FieldValue.serverTimestamp(), createdBy: uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, deletedAt: null });
  const partnerRef = adminDb.collection("partnerProfiles").doc(uid);
  const existingPartner = await partnerRef.get();
  await partnerRef.set({ userId: uid, onboardingStatus: "property_setup", primaryDraftPropertyId: propertyRef.id, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid, ...(existingPartner.exists ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: uid }) }, { merge: true });
  await Promise.all([invalidateUserSessions(uid), withRedis((redis) => redis.del(cacheKey("membership", uid, propertyRef.id)))]);
  return { propertyId: propertyRef.id };
}
export async function submit(uid: string, propertyId: string, stage: "preliminary" | "final" = "final") { const ref = await propertyOwner(uid, propertyId); const [p, media] = await Promise.all([ref.get(), adminDb.collection("mediaAssets").where("propertyId", "==", propertyId).get()]); const data = p.data(); const contact = (await adminDb.collection("propertyVerificationContacts").doc(propertyId).get()).data();
  const photoCheck = listingPhotoRequirements(media.docs.map(doc => ({ id: doc.id, ...doc.data() })), data?.coverMediaId);
  const missing = [
    !data?.name || !data?.description || !data?.checkInTime || !data?.checkOutTime ? "property details and check-in and check-out times" : null,
    !verificationContactSchema.safeParse(contact).success ? "a valid verification contact phone number and email address" : null,
    !data?.address?.city || !data?.googlePlaceId ? "confirmed property location" : null,
    !data?.amenityIds?.length ? "facilities and guest policies" : null,
    ...photoCheck.missing,
  ].filter(Boolean);
  if (data?.status === "active") throw new Error("This property is already listed.");
  if (missing.length) throw new Error(`Before submitting, complete: ${missing.join(", ")}.`);

  // Atomic transition: re-read the property inside the transaction to guard
  // against races, then update the property + partner profile and write the
  // audit event in a single commit.
  const partnerRef = adminDb.collection("partnerProfiles").doc(uid);
  const submitted = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.data();
    if (!current) throw new Error("PROPERTY_NOT_FOUND");
    if (current.status === "active") throw new Error("This property is already listed.");
    if (current.approvalStatus === "pending" && (stage === "preliminary" || current.reviewStage !== "preliminary")) return false;
    if (stage === "final") {
      const [photos, rooms, verification] = await Promise.all([
        tx.get(adminDb.collection("mediaAssets").where("propertyId", "==", propertyId)),
        tx.get(adminDb.collection("roomTypes").where("propertyId", "==", propertyId)),
        tx.get(adminDb.collection("propertyVerificationContacts").doc(propertyId)),
      ]);
      const roomData = rooms.docs.map(doc => ({ ...doc.data(), id: doc.id, name: String(doc.get("name") ?? "Room") }));
      const photoCheck = photoRequirements(photos.docs.map(doc => ({ id: doc.id, ...doc.data() })), roomData, current.coverMediaId);
      const missingFinal = [
        !current.name || !current.description || current.description.trim().length < 20 || !current.publicPhone || !current.publicEmail || !current.checkInTime || !current.checkOutTime ? "basic details and guest contact" : null,
        !verificationContactSchema.safeParse(verification.data()).success ? "verification contact" : null,
        !current.address?.city || !current.googlePlaceId ? "confirmed location" : null,
        !current.amenityIds?.length ? "facilities" : null,
        ...photoCheck.missing,
        !roomData.length ? "at least one room type" : null,
        !current.cancellationPolicyIds?.length ? "a cancellation policy" : null,
      ].filter(Boolean);
      if (missingFinal.length) throw new Error(`Before submitting, complete: ${missingFinal.join(", ")}.`);
    }

    const fromApprovalStatus = String(current.approvalStatus ?? "not_submitted");
    const fromStatus = String(current.status ?? "draft");
    const submissionCount = (typeof current.submissionCount === "number" ? current.submissionCount : 0) + 1;
    const ownerId = typeof current.ownerId === "string" ? current.ownerId : uid;
    const [owner, verification] = await Promise.all([
      tx.get(adminDb.collection("users").doc(ownerId)),
      tx.get(adminDb.collection("propertyVerificationContacts").doc(propertyId)),
    ]);
    const now = FieldValue.serverTimestamp();

    tx.create(adminDb.collection("bookingNotificationOutbox").doc(`property_submission_${propertyId}_${submissionCount}`), {
      channel: "property_submission_whatsapp", propertyId, attempt: submissionCount, reviewStage: stage,
      propertyName: String(current.name || "Not provided"), propertyType: String(current.propertyType || "Not provided"),
      city: String(current.address?.city || ""), state: String(current.address?.state || ""),
      ownerName: String(owner?.get("fullName") || "Not provided"),
      phone: String(verification?.get("verificationPhone") || "Not provided"),
      email: String(verification?.get("verificationEmail") || "Not provided"),
      submittedAt: Timestamp.now(), status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: now,
    });

    tx.update(ref, {
      status: "pending_review",
      marketplaceActivationRequired: true,
      isBookable: false,
      approvalStatus: "pending",
      reviewStage: stage,
      rejectionReason: null,
      // First submission stamps `submittedAt`; every submission bumps the rest.
      ...(current.submittedAt ? {} : { submittedAt: now }),
      lastSubmittedAt: now,
      submissionCount,
      updatedAt: now,
      updatedBy: uid,
    });

    tx.set(
      partnerRef,
      { onboardingStatus: "submitted", updatedAt: now, updatedBy: uid },
      { merge: true },
    );

    recordReviewEvent(tx, {
      propertyId,
      actorId: uid,
      actorRole: "partner",
      action: "submitted",
      fromApprovalStatus,
      toApprovalStatus: "pending",
      fromStatus,
      toStatus: "pending_review",
      submissionAttempt: submissionCount,
      reason: stage === "preliminary" ? "Preliminary submission; dashboard setup pending." : "Dashboard listing submitted for final review.",
    });
    enqueueProjection(tx, "property_search", propertyId);
    return true;
  });

  return submitted ? { propertyId, propertyName: typeof data?.name === "string" ? data.name : "Your property", stage } : null;
}
