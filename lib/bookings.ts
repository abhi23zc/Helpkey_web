import { prepareGuestIdShares } from "@/lib/guest-ids/service";
import { policySnapshot, readTieredPolicy, cancellationTierIndex, tieredRoomRefund } from "@/lib/booking/cancellation-policy";
import { approvedRule, priceRoomTax, priceBookingExtras, taxCalculationFacts } from "@/lib/finance-settings/booking-tax";
import { enforceMarketplaceDues } from "@/lib/dues/enforcement";
import { bookingFinancePolicy } from "@/lib/finance-settings/booking-policy";
import { applyGuestPaymentPolicy } from "@/lib/finance-settings/payments";
import { prepareCancellationReceipts } from "@/lib/booking/amendments/refunds";
import { releaseAttempt } from "@/lib/booking/amendments/service";
import {
  customerEditingAvailable,
  snapshotPolicy,
} from "@/lib/booking/amendments/domain";
import { registerOrder, routeMappedCapture } from "@/lib/booking/amendments/payments";
import { paymentSummary } from "@/lib/stay/payment-summary";
import { prepareCash } from "@/lib/partner/closing/shifts";
import { holdAllocationGroups, allocationCounts } from "@/lib/booking/assignment-segments";
import { ApiException } from "@/lib/api/errors";
import { loadEligibilityFacts, enforceEligibility } from "@/lib/partner/reservations/eligibility-server";
import { reservationEligibility } from "@/lib/partner/reservations/eligibility";
import { todayTransaction } from "@/lib/partner/today/cache";
import { creationRooms, prepareCreationAssignment } from "@/lib/partner/reservations/creation-rooms";
import { initialCollection } from "@/lib/partner/reservations/collection-amount";
import { features as reservationFeatures } from "@/lib/partner/reservations/access";
import { customerOwnsBooking } from "@/lib/booking/customer-access";
import { propertyAccess, operationalRestriction, operationalAccess } from "@/lib/partner/pms/access";
import { guestReservationDetails } from "@/lib/booking/guest-details";
import { withDatePrices } from "@/lib/booking/date-prices";
import { publicGuestPolicies } from "@/lib/partner/guest-policies";
import "server-only";
import { offeringsFor, readOffering } from "@/lib/stay/catalog";
import { prepareBookingAgreement, prepareCheckoutProof } from "@/lib/booking-finance/service";
import { agreedRequests, eligibleOffering, extraTotals, emptyPreCheckin, stayFinancials, cancelOutstandingRequests, remainingCancellationRefund } from "@/lib/stay/domain";
import { selectedRequests, StaySelectionError } from "@/lib/stay/domain";
import { unlistedSnapshots, cancelQuotePayments, hasCancellableQuotePayment } from "@/lib/stay/requests";
import { supplementalFinancials } from "@/lib/stay/agreements";
import { propertyAllowsPets } from "@/lib/stay/recommendations";
import type { StayRequest } from "@/lib/stay/contracts";

import { createHash, createHmac, timingSafeEqual, randomUUID } from "crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { resolvePublicImage } from "@/lib/media-resolver";
import { readPhysicalRelease } from "@/lib/partner/reservations/physical";
import { invalidatePublic } from "@/lib/api/cache";
import { providerFetch } from "@/lib/providers/http";
import { generateBookingReference } from "@/lib/booking/reference";
import { amenityLabel, canonicalAmenityKey } from "@/lib/customer/amenities";

import { bookingInput, createBookingInput, paymentVerificationInput } from "@/lib/booking/contracts";
export { bookingInput, createBookingInput, paymentVerificationInput } from "@/lib/booking/contracts";
import { enqueueBookingNotification } from "@/lib/booking/notifications";
import { evaluateStay, allocateIntervals, canonicalStatus } from "@/lib/booking/domain";
import { backfillUserPhoneNumber } from "@/lib/auth/users";
import { calendarRef, hasCapacity, readAvailability, writeAllocation } from "@/lib/booking/inventory";
import type { CheckoutDisplay, CheckoutInput } from "@/lib/booking/checkout";

const HOLD_TTL_MS = 10 * 60_000;
const BOOKING_REFERENCE_ATTEMPTS = 12;
const cancellableStatuses = new Set(["pending_payment", "confirmed"]);
const releaseStatuses = new Set(["pending_payment", "confirmed"]);

type BookingInput = z.infer<typeof bookingInput>;
type CreateBookingInput = z.infer<typeof createBookingInput>;

type AmenitySnapshotItem = { code: string; label: string };
type AmenitySnapshot = {
  version: 1;
  roomAmenities: AmenitySnapshotItem[];
  propertyAmenities: AmenitySnapshotItem[];
  rateInclusions: AmenitySnapshotItem[];
};

function dateRange(checkIn: string, checkOut: string) {
  const out: string[] = [];
  for (let value = new Date(`${checkIn}T00:00:00Z`), end = new Date(`${checkOut}T00:00:00Z`); value < end; value = new Date(value.getTime() + 86400000)) {
    out.push(value.toISOString().slice(0, 10));
  }
  return out;
}

function asNumber(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asIso(value: unknown) {
  return typeof (value as { toDate?: unknown })?.toDate === "function" ? (value as { toDate: () => Date }).toDate().toISOString() : null;
}

function searchableTokens(values: unknown[]) {
  return [...new Set(values.flatMap((value) => String(value ?? "").toLocaleLowerCase().trim().split(/\s+/)).filter(Boolean))].slice(0, 40);
}

function inventoryRef(propertyId: string, roomTypeId: string, day: string) {
  return adminDb.collection("roomNightInventory").doc(`${propertyId}_${roomTypeId}_${day}`);
}

function safeCompare(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function amenityIds(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 100) : [];
}

function amenitySnapshotItems(ids: readonly string[], amenities: ReadonlyMap<string, FirebaseFirestore.DocumentData>): AmenitySnapshotItem[] {
  const unique = new Map<string, AmenitySnapshotItem>();
  for (const id of ids) {
    const configured = amenities.get(id);
    const rawCode = typeof configured?.code === "string" && configured.code.trim() ? configured.code : id;
    const code = canonicalAmenityKey(rawCode);
    if (!code || unique.has(code)) continue;
    const configuredName = typeof configured?.name === "string" && configured.name.trim() ? configured.name.trim() : null;
    unique.set(code, { code, label: configuredName ?? amenityLabel(rawCode) });
  }
  return [...unique.values()];
}

export async function amenitySnapshotFor(property: FirebaseFirestore.DocumentData, room: FirebaseFirestore.DocumentData, rate: FirebaseFirestore.DocumentData, read: (ref: FirebaseFirestore.DocumentReference) => Promise<FirebaseFirestore.DocumentSnapshot>): Promise<AmenitySnapshot> {
  const roomIds = amenityIds(room.amenityIds);
  const propertyIds = amenityIds(property.amenityIds);
  const ids = [...new Set([...roomIds, ...propertyIds])];
  const docs = await Promise.all(ids.map((id) => read(adminDb.collection("amenities").doc(id))));
  const amenities = new Map(docs.filter((doc) => doc.exists).map((doc) => [doc.id, doc.data() ?? {}]));
  return {
    version: 1,
    roomAmenities: amenitySnapshotItems(roomIds, amenities),
    propertyAmenities: amenitySnapshotItems(propertyIds, amenities),
    rateInclusions: rate.breakfastIncluded === true ? [{ code: "breakfast", label: "Breakfast included" }] : [],
  };
}

function savedAmenitySnapshot(value: unknown): AmenitySnapshot | null {
  if (!value || typeof value !== "object" || (value as { version?: unknown }).version !== 1) return null;
  const read = (items: unknown): AmenitySnapshotItem[] => Array.isArray(items) ? items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const code = typeof (item as { code?: unknown }).code === "string" ? canonicalAmenityKey((item as { code: string }).code) : "";
    const label = typeof (item as { label?: unknown }).label === "string" ? (item as { label: string }).label.trim() : "";
    return code && label ? [{ code, label }] : [];
  }) : [];
  const snapshot = value as Record<string, unknown>;
  return { version: 1, roomAmenities: read(snapshot.roomAmenities), propertyAmenities: read(snapshot.propertyAmenities), rateInclusions: read(snapshot.rateInclusions) };
}

async function propertyCover(propertyData: FirebaseFirestore.DocumentData) {
  if (typeof propertyData.coverMediaId !== "string" || !propertyData.coverMediaId) return { id: null, checksum: null, url: null };
  const media = await adminDb.collection("mediaAssets").doc(propertyData.coverMediaId).get();
  const data = media.data();
  if (!media.exists || !data || (data.moderationStatus ?? data.status) !== "approved") return { id: null, checksum: null, url: null };
  const resolved = await resolvePublicImage(media.id, data, typeof data.altText === "string" ? data.altText : "");
  return { id: media.id, checksum: typeof data.checksum === "string" ? data.checksum : null, url: resolved?.imageUrl ?? null };
}

/**
 * Presentation-only data for checkout. It deliberately does not include a
 * price or availability claim; those are supplied by the short-lived quote.
 */
export async function checkoutDisplay(input: CheckoutInput): Promise<CheckoutDisplay | null> {
  const propertyPromise = adminDb.collection("properties").where("slug", "==", input.propertySlug).limit(1).get();
  const [propertyResult, room, rate] = await Promise.all([
    propertyPromise,
    adminDb.collection("roomTypes").doc(input.roomTypeId).get(),
    adminDb.collection("ratePlans").doc(input.ratePlanId).get(),
  ]);
  const property = propertyResult.docs[0];
  const propertyData = property?.data();
  const roomData = room.data();
  const rateData = rate.data();
  if (!property || !propertyData || !room.exists || !rate.exists || roomData?.propertyId !== property.id || rateData?.propertyId !== property.id || rateData?.roomTypeId !== room.id) return null;
  try {
    const evaluated = evaluateStay(input, propertyData, roomData, await withDatePrices(property.id, rate.id, rateData!, input));
    const cover = await propertyCover(propertyData);
    return {
      propertyName: propertyData.name ?? "Property",
      propertyCity: propertyData.address?.city ?? propertyData.city ?? null,
      propertyState: propertyData.address?.state ?? propertyData.state ?? null,
      propertyAddress: [propertyData.address?.line1, propertyData.address?.line2, propertyData.address?.landmark, propertyData.address?.city, propertyData.address?.state, propertyData.address?.postalCode].filter((value): value is string => typeof value === "string" && Boolean(value.trim())).join(", ") || null,
      propertyRatingAverage: typeof propertyData.reviewSummary?.average === "number" && propertyData.reviewSummary.count > 0 ? propertyData.reviewSummary.average : typeof propertyData.ratingAverage === "number" ? propertyData.ratingAverage : 0,
      propertyCoverImageUrl: cover.url,
      propertyRules: publicGuestPolicies(propertyData),
      timezone: propertyData.timezone ?? "Asia/Kolkata",
      roomType: { id: room.id, name: roomData.name ?? "Room" },
      // Same defaults the server applies when it validates capacity.
      capacity: {
        maxAdults: asNumber(roomData.maxAdults, 1),
        maxChildren: asNumber(roomData.maxChildren, 0),
        maxInfants: asNumber(roomData.maxInfants, 10),
        maxOccupancy: asNumber(roomData.maxOccupancy, asNumber(roomData.maxAdults, 1) + asNumber(roomData.maxChildren, 0)),
      },
      ratePlan: { id: rate.id, name: rateData.name ?? "Standard", paymentMode: evaluated.paymentMode === "deposit" || evaluated.paymentMode === "pay_at_property" ? evaluated.paymentMode : "full" },
      bookingMode: input.bookingMode,
      checkIn: input.checkIn,
      checkOut: evaluated.checkOut,
      arrivalTime: evaluated.arrivalTime,
      departureTime: evaluated.departureTime,
      nights: evaluated.nights,
      durationMinutes: evaluated.durationMinutes,
      adults: input.adults,
      children: input.children,
      infants: input.infants,
    };
  } catch {
    return null;
  }
}

export function bookingError(error: unknown) {
  if (error instanceof StaySelectionError) return error.message;
  if (error instanceof z.ZodError) {
    const field = error.issues[0]?.path.join(".");
    return field ? `Please check ${field.replaceAll(".", " ")} and try again.` : "Please review your booking details and try again.";
  }
  const code = error instanceof Error ? error.message : "";
  const messages: Record<string, string> = {
    IDEMPOTENCY_CONFLICT: "This submission key was already used for different booking details.",
    PAYMENT_ORDER_RECONCILIATION_REQUIRED: "Your checkout is being reconciled. Check your trips before trying another booking.",
    PAYMENT_NOT_CAPTURED: "Payment has not been captured yet. Please check again shortly.",
    PAYMENT_REFUND_PENDING: "Payment arrived after this booking closed. A refund has been queued; check Trips for its status.",
    PAYMENT_MISMATCH: "Payment details did not match this booking.",
    DURATION_NOT_PRICED: "This stay duration is not priced. Choose another duration.",
    WHOLE_HOUR_DURATION_REQUIRED: "Choose a whole-hour stay duration.",
    ROOM_GST_CATEGORY_REQUIRES_REVIEW: "GST setup is incomplete for this stay type. Choose another room price or contact the hotel.",
    TAX_CLASSIFICATION_REQUIRES_REVIEW: "This price needs an approved tax classification. Choose another rate or ask the hotel to review it.",
    TAX_BAND_REQUIRES_REVIEW: "This price is outside the approved tax bands. Choose another rate or ask the hotel to review it.",
    TAX_RULE_OUTSIDE_EFFECTIVE_DATES: "Approved tax settings are unavailable for these dates. Choose another stay or contact the hotel.",
    QUOTE_CHANGED: "The price or stay rules changed. Review your quote and try again.",
    HOTEL_DUES_PAYMENT_RESTRICTED: "This hotel currently accepts fully prepaid bookings only. Choose full online payment or another hotel.",
    HOTEL_DUES_MARKETPLACE_PAUSED: "New marketplace bookings for this hotel are temporarily paused. Existing reservations remain available.",
    HOTEL_PAYMENT_OPTION_NOT_AVAILABLE: "The hotel no longer permits this payment option. Refresh and choose another rate plan.",
    INVENTORY_CUTOVER_REQUIRED: "Hourly booking is not enabled for this property yet.",
    INVALID_LOCAL_TIME: "Choose a valid local arrival and departure time.",
    CHECK_IN_IN_PAST: "Choose a future check-in date.",
    CHECK_OUT_MUST_FOLLOW_CHECK_IN: "Check-out must be after check-in.",
    PROPERTY_NOT_AVAILABLE: "This stay is not available right now.",
    ROOM_NOT_AVAILABLE: "This room is not available right now.",
    RATE_NOT_AVAILABLE: "This rate is not available right now.",
    CHILDREN_NOT_ALLOWED: "This property does not allow children or infants.",
    ROOM_CAPACITY_EXCEEDED: "The selected room cannot host this many guests.",
    STAY_LENGTH_NOT_ALLOWED: "The selected rate does not allow this stay length.",
    SOLD_OUT_FOR_DATES: "This room is sold out for the selected dates.",
    ADULT_GUEST_NAMES_REQUIRED: "Add the name of every adult guest.",
    PAYMENT_METHOD_NOT_AVAILABLE: "This payment method is not available for the selected rate.",
    ONLINE_PAYMENT_NOT_CONFIGURED: "Online payment is not configured yet. Choose a pay-at-property rate.",
    PAYMENT_ORDER_CREATION_FAILED: "Unable to start secure payment. Please try again.",
    BOOKING_REFERENCE_UNAVAILABLE: "Unable to reserve a booking reference. Please try again.",
    BOOKING_NOT_FOUND: "Booking not found.",
    BILLING_REVIEW_REQUIRED: "Contact the property to review outstanding billing before cancelling.",
    BOOKING_NOT_CANCELLABLE: "This booking cannot be cancelled from here.",
    PAYMENT_NOT_EXPECTED: "Payment is not expected for this booking.",
    PAYMENT_SIGNATURE_INVALID: "Payment could not be verified.",
    WEBHOOK_NOT_CONFIGURED: "Payment webhook is not configured.",
    WEBHOOK_SIGNATURE_INVALID: "Payment webhook signature is invalid.",
    CRON_UNAUTHORIZED: "Unauthorized cleanup request.",
  };
  return messages[code] ?? "Unable to process this booking. Please try again.";
}

export async function quote(input: z.input<typeof bookingInput>) {
  return (await quoteWithTiming(input)).quote;
}

export type QuoteTiming = Record<"property" | "roomRate" | "inventory" | "policy" | "total", number>;

export async function quoteWithTiming(input: z.input<typeof bookingInput>): Promise<{ quote: Awaited<ReturnType<typeof buildQuote>>; timing: QuoteTiming }> {
  const started = performance.now();
  const timing: QuoteTiming = { property: 0, roomRate: 0, inventory: 0, policy: 0, total: 0 };
  // TypeScript's BookingInput type does not remove runtime properties. In
  // particular, createBooking passes a CreateBookingInput containing guest
  // data and the previous fingerprint. Parse at this shared boundary so both
  // callers evaluate and hash only the same ordered, defaulted stay fields.
  const quote = await buildQuote(bookingInput.parse(input), timing);
  timing.total = Math.round(performance.now() - started);
  if (process.env.NODE_ENV !== "production") console.info(JSON.stringify({ event: "booking.quote", timing }));
  return { quote, timing };
}

async function buildQuote(input: BookingInput, timing: QuoteTiming, staffUid?: string, walkIn?: { arrivalTime: string }, negotiatedPaise?: number) {
  let stage = performance.now();
  const propertyRead = (async () => {
    const started = performance.now();
    const result = await adminDb.collection("properties").where("slug", "==", input.propertySlug).limit(1).get();
    timing.property = Math.round(performance.now() - started);
    return result.docs[0];
  })();
  const roomRateRead = (async () => {
    const started = performance.now();
    const result = await Promise.all([
      adminDb.collection("roomTypes").doc(input.roomTypeId).get(),
      adminDb.collection("ratePlans").doc(input.ratePlanId).get(),
    ]);
    timing.roomRate = Math.round(performance.now() - started);
    return result;
  })();
  const [property, [room, rate]] = await Promise.all([propertyRead, roomRateRead]);
  const propertyData = property?.data();
  if (staffUid && property) await operationalAccess(staffUid, property.id, "reservation.create");
  if (!property || (!staffUid && (propertyData?.status !== "active" || propertyData?.approvalStatus !== "approved" || propertyData?.isBookable !== true || propertyData?.marketplaceOwnerPaused === true))) throw new Error("PROPERTY_NOT_AVAILABLE");

  const roomData = room.data();
  const rateData = rate.data();
  if (!room.exists || roomData?.propertyId !== property.id || roomData.status !== "active") throw new Error("ROOM_NOT_AVAILABLE");
  if (!rate.exists || rateData?.propertyId !== property.id || rateData.roomTypeId !== room.id || rateData.status !== "active") throw new Error("RATE_NOT_AVAILABLE");
  if (input.adults > asNumber(roomData.maxAdults, 1) || input.children > asNumber(roomData.maxChildren, 0) || input.infants > asNumber(roomData.maxInfants, 10) || input.adults + input.children > asNumber(roomData.maxOccupancy, asNumber(roomData.maxAdults, 1) + asNumber(roomData.maxChildren, 0))) {
    throw new Error("ROOM_CAPACITY_EXCEEDED");
  }

  const [datedRate, financePolicy] = await Promise.all([withDatePrices(property.id, rate.id, rateData, input), bookingFinancePolicy(property.id, undefined, propertyData)]);
  const rule = approvedRule(financePolicy.effective, Date.now(), financePolicy.previousGst);
  const evaluated = priceRoomTax(evaluateStay(input, propertyData ?? {}, roomData, { ...datedRate, taxBasisPoints: 0 }, Date.now(), walkIn), datedRate, rule, { negotiatedPaise });
  if (input.bookingMode === "hourly" && propertyData.inventoryEngine !== "interval_v1") throw new Error("INVENTORY_CUTOVER_REQUIRED");
  const nights = dateRange(evaluated.checkIn, evaluated.checkOut);
  const inventory = asNumber(roomData.totalInventory, 0);
  stage = performance.now();
  if (propertyData.inventoryEngine === "interval_v1") {
    if (!await readAvailability(property.id, room.id, evaluated, inventory)) throw new Error("SOLD_OUT_FOR_DATES");
  } else {
    const docs = await adminDb.getAll(...nights.map((day) => inventoryRef(property.id, room.id, day)));
    if (inventory <= 0 || docs.some((doc) => asNumber(doc.data()?.reserved) >= inventory)) throw new Error("SOLD_OUT_FOR_DATES");
  }
  timing.inventory = Math.round(performance.now() - stage);
  const { subtotalPaise, taxBasisPoints, taxPaise, customerFeePaise, totalPaise, payableNowPaise, paymentMode, depositBasisPoints } = evaluated;
  const nightlyPricePaise = evaluated.unitPricePaise;

  stage = performance.now();
  const policy = await (rateData.cancellationPolicyId ? adminDb.collection("cancellationPolicies").doc(rateData.cancellationPolicyId).get() : Promise.resolve(null));
  timing.policy = Math.round(performance.now() - stage);
  const policyData = policy?.data();
  if (rateData.cancellationPolicyId && (!policyData || policyData.propertyId !== property.id || policyData.status !== "active")) throw new Error("RATE_NOT_AVAILABLE");
  const cancellationPolicy = policySnapshot(policyData);
  const includedAmenities = await amenitySnapshotFor(propertyData ?? {}, roomData, rateData, ref => ref.get());
  const offerings = await offeringsFor(property.id);
  let customizations = selectedRequests(offerings, input.customizationSelections, room.id, evaluated.bookingMode, evaluated.startAt, cancellationPolicy, Date.now(), { startAt: evaluated.startAt, endAt: evaluated.endAt, nights: evaluated.nights, adults: input.adults, children: input.children, petsAllowed: propertyAllowsPets(propertyData ?? {}), includedCodes: [...includedAmenities.roomAmenities, ...includedAmenities.propertyAmenities, ...includedAmenities.rateInclusions].map(a => a.code) });
  customizations.push(...unlistedSnapshots(input.unlistedRequests, evaluated.startAt, evaluated.endAt));
  customizations = priceBookingExtras(customizations, offerings, rule, evaluated);
  const legacyTotals = extraTotals(totalPaise, payableNowPaise, paymentMode, customizations);
  const totals = staffUid ? legacyTotals : applyGuestPaymentPolicy({ ...legacyTotals, paymentMode }, financePolicy.effective);
  const useHotelPaymentTerms = !!financePolicy.effective.paymentPolicyEnabled || (paymentMode === "deposit" && !!financePolicy.effective.advance);
  const paymentPolicySnapshot = !staffUid && useHotelPaymentTerms ? {
    calculationVersion: 2, globalRevision: financePolicy.globalRevision, hotelRevision: financePolicy.hotelRevision,
    options: financePolicy.effective.guestPaymentOptions ?? [], advance: financePolicy.effective.advance ?? null,
  } : null;
  return {
    ...evaluated,
    roomPricingSnapshot: evaluated,
    paymentPolicySnapshot,
    inventoryEngine: propertyData.inventoryEngine ?? "legacy",
    propertyId: property.id,
    propertySlug: input.propertySlug,
    propertyName: propertyData?.name ?? "Property",
    propertyAddress: [propertyData?.address?.line1, propertyData?.address?.line2, propertyData?.address?.landmark, propertyData?.address?.locality, propertyData?.address?.city, propertyData?.address?.state, propertyData?.address?.postalCode, propertyData?.address?.countryCode]
      .filter((value): value is string => typeof value === "string" && Boolean(value.trim())).join(", ") || null,
    propertyPublicPhone: typeof propertyData?.publicPhone === "string" ? propertyData.publicPhone : null,
    propertyPublicEmail: typeof propertyData?.publicEmail === "string" ? propertyData.publicEmail : null,
    currency: propertyData?.currency ?? "INR",
    roomType: { id: room.id, name: roomData.name ?? "Room" },
    ratePlan: { id: rate.id, name: rateData.name ?? "Standard", paymentMode, depositBasisPoints },
    checkIn: input.checkIn,
    checkOut: evaluated.checkOut,
    nights: evaluated.nights,
    dates: nights,
    adults: input.adults,
    children: input.children,
    infants: input.infants,
    nightlyPricePaise,
    subtotalPaise,
    taxBasisPoints,
    taxPaise,
    customerFeePaise,
    ...totals,
    customizations,
    travelerPreferences: input.travelerPreferences,
    availableCustomizations: offerings.filter(o => (o.category !== "pets" || propertyAllowsPets(propertyData ?? {})) && eligibleOffering(o, room.id, evaluated.bookingMode, evaluated.startAt)),
    includedAmenities,
    breakfastIncluded: rateData.breakfastIncluded === true,
    cancellationPolicyId: rateData.cancellationPolicyId ?? null,
    cancellationPolicy,
    quotedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    financeRevisions: [financePolicy.globalRevision, financePolicy.hotelRevision],
    fingerprint: createHash("sha256").update(JSON.stringify({ input: { ...input, travelerPreferences: [] }, evaluated, paymentPolicySnapshot, financeRevisions: [financePolicy.globalRevision, financePolicy.hotelRevision], totals, includedAmenities, customizations: agreedRequests(customizations), extraTaxes: customizations.map(r => [r.gstClassification, r.addOnTaxRule, r.taxSnapshot]), policy: cancellationPolicy, breakfastIncluded: rateData.breakfastIncluded === true })).digest("hex"),
  };
}

async function holdInventoryAndCreateBooking(uid: string, input: CreateBookingInput, quoteData: Awaited<ReturnType<typeof quote>>, id: string, requestFingerprint: string, manual?: { negotiatedPaise?: number; totalPaise: number; subtotalPaise: number; taxPaise: number; customerFeePaise: number; collectedPaise: number; physicalUnitId?: string | null; reason: string; collectionMethod: string; collectionReference: string; walkIn?: { arrivalTime: string }; occupants?: { name: string; ageGroup: "adult" | "child" | "infant" }[]; bookingContact?: { name: string; email: string; phone: string }; purpose?: "reservation" | "walk_in" }) {
  const expiresAt = Timestamp.fromMillis(Math.min(Date.now() + HOLD_TTL_MS, Date.parse(quoteData.startAt)));

  for (let attempt = 0; attempt < BOOKING_REFERENCE_ATTEMPTS; attempt += 1) {
    try {
      const confirmationCode = await todayTransaction(async (tx, markTodayChanged) => {
    markTodayChanged(quoteData.propertyId);
    const existing = await tx.get(adminDb.collection("bookings").doc(id));
    if (existing.exists) {
      if (existing.data()?.requestFingerprint !== requestFingerprint) throw new Error("IDEMPOTENCY_CONFLICT");
      return String(existing.data()?.confirmationCode);
    }
    if ((await tx.get(adminDb.collection("bookingSubmissionClosures").doc(id))).exists) throw new Error("SUBMISSION_CLOSED");
    if (manual) {
      await operationalAccess(uid, quoteData.propertyId, "reservation.create", tx);
      if (manual.collectedPaise > 0) { if (!reservationFeatures().payments) throw new Error("PAYMENTS_DISABLED"); await operationalAccess(uid, quoteData.propertyId, "payment.collect", tx); }
      if (manual.physicalUnitId) { if (!reservationFeatures().allocation) throw new Error("ALLOCATION_DISABLED"); await operationalAccess(uid, quoteData.propertyId, "reservation.assign", tx); }
      if (manual.reason !== "Published rate") await operationalAccess(uid, quoteData.propertyId, "rates.manage", tx);
      const membership = await tx.get(adminDb.collection("propertyMemberships").doc(`${quoteData.propertyId}_${uid}`));
      if (membership.data()?.status !== "active") throw new Error("FORBIDDEN");
    }
    const propertyRef = adminDb.collection("properties").doc(quoteData.propertyId);
    const roomRef = adminDb.collection("roomTypes").doc(quoteData.roomType.id);
    const rateRef = adminDb.collection("ratePlans").doc(quoteData.ratePlan.id);
    const [propertySnap, roomSnap, rateSnap] = await Promise.all([tx.get(propertyRef), tx.get(roomRef), tx.get(rateRef)]);
    const property = propertySnap.data() ?? {}, room = roomSnap.data() ?? {}, rate = rateSnap.data() ?? {};
    if ((!manual && (property.status !== "active" || property.approvalStatus !== "approved" || !property.isBookable || property.marketplaceOwnerPaused === true)) || room.status !== "active" || room.propertyId !== propertyRef.id || rate.status !== "active" || rate.propertyId !== propertyRef.id || rate.roomTypeId !== roomRef.id) throw new Error("RATE_NOT_AVAILABLE");
    if ((rate.cancellationPolicyId ?? null) !== quoteData.cancellationPolicyId) throw new Error("QUOTE_CHANGED");
    if (rate.cancellationPolicyId) {
      const policy = (await tx.get(adminDb.collection("cancellationPolicies").doc(rate.cancellationPolicyId))).data();
      if (!policy || policy.propertyId !== propertyRef.id || policy.status !== "active") throw new Error("RATE_NOT_AVAILABLE");
      const snapshot = policySnapshot(policy);
      if (JSON.stringify(snapshot) !== JSON.stringify(quoteData.cancellationPolicy)) throw new Error("QUOTE_CHANGED");
    }
    if ((rate.breakfastIncluded === true) !== quoteData.breakfastIncluded) throw new Error("QUOTE_CHANGED");
    // Keep the exact guest-facing amenities promised at booking time. The
    // catalog is read inside this transaction so a concurrent listing edit
    // cannot silently change the record we create.
    const amenitySnapshot = await amenitySnapshotFor(property, room, rate, (ref) => tx.get(ref));
    if (JSON.stringify(amenitySnapshot) !== JSON.stringify(quoteData.includedAmenities)) throw new Error("QUOTE_CHANGED");
    const offeringIds = [...new Set(input.customizationSelections.map(s => s.offeringId))];
    const offeringDocs = await Promise.all(offeringIds.map(id => tx.get(propertyRef.collection("stayCustomizations").doc(id))));
    const offerings = offeringDocs.flatMap(d => { const o = d.exists ? readOffering(d.id, d.data()!) : null; return o ? [o] : []; });
    let customizations = selectedRequests(offerings, input.customizationSelections, roomRef.id, input.bookingMode, quoteData.startAt, quoteData.cancellationPolicy, Date.now(), { startAt: quoteData.startAt, endAt: quoteData.endAt, nights: quoteData.nights, adults: input.adults, children: input.children, petsAllowed: propertyAllowsPets(property), includedCodes: [...amenitySnapshot.roomAmenities, ...amenitySnapshot.propertyAmenities, ...amenitySnapshot.rateInclusions].map(a => a.code) });
    customizations.push(...unlistedSnapshots(input.unlistedRequests, quoteData.startAt, quoteData.endAt));
    const authoritativePolicy = await bookingFinancePolicy(propertyRef.id, tx, property);
    if (authoritativePolicy.globalRevision !== quoteData.financeRevisions[0] ||
        authoritativePolicy.hotelRevision !== quoteData.financeRevisions[1]) throw new Error("QUOTE_CHANGED");
    if (!manual) {
      if (input.quoteExpiresAt && Date.parse(input.quoteExpiresAt) <= Date.now()) throw new Error("QUOTE_CHANGED");
      await enforceMarketplaceDues(adminDb, tx, propertyRef.id, quoteData.payableNowPaise >= quoteData.totalPaise ? "full" : quoteData.paymentMode, authoritativePolicy.effective);
      const active = authoritativePolicy.effective.paymentPolicyEnabled === true || (quoteData.paymentMode === "deposit" && !!authoritativePolicy.effective.advance);
      if (active !== !!quoteData.paymentPolicySnapshot || (active && (
        authoritativePolicy.globalRevision !== quoteData.paymentPolicySnapshot?.globalRevision ||
        authoritativePolicy.hotelRevision !== quoteData.paymentPolicySnapshot?.hotelRevision))) throw new Error("QUOTE_CHANGED");
      const checked = applyGuestPaymentPolicy(quoteData, authoritativePolicy.effective);
      if (checked.payableNowPaise !== quoteData.payableNowPaise) throw new Error("QUOTE_CHANGED");
    }
    const datedRate = await withDatePrices(propertyRef.id, rateRef.id, rate, input, tx);
    const rule = approvedRule(authoritativePolicy.effective, Date.now(), authoritativePolicy.previousGst);
    const current = priceRoomTax(evaluateStay(input, property, room, { ...datedRate, taxBasisPoints: 0 }, Date.now(), manual?.walkIn), datedRate, rule, { negotiatedPaise: manual?.negotiatedPaise });
    customizations = priceBookingExtras(customizations, offerings, rule, current);
    if (JSON.stringify(agreedRequests(customizations)) !== JSON.stringify(agreedRequests(quoteData.customizations))) throw new Error("QUOTE_CHANGED");
    if (JSON.stringify(customizations.map(r => [r.gstClassification, r.addOnTaxRule, r.taxSnapshot])) !== JSON.stringify(quoteData.customizations.map(r => [r.gstClassification, r.addOnTaxRule, r.taxSnapshot]))) throw new Error("QUOTE_CHANGED");
    const roomQuote = { ...quoteData, totalPaise: quoteData.roomTotalPaise,
      payableNowPaise: quoteData.payableNowPaise - (quoteData.paymentMode === "pay_at_property" ? 0 : quoteData.extrasTotalPaise) };
    const expectedRoom = quoteData.roomPricingSnapshot ?? { ...roomQuote, balanceDuePaise: roomQuote.totalPaise - roomQuote.payableNowPaise };
    if (Object.entries(current).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(expectedRoom[key as keyof typeof expectedRoom])) ||
      (property.inventoryEngine ?? "legacy") !== quoteData.inventoryEngine) throw new Error("QUOTE_CHANGED");
    const configuredCity = typeof property.address?.city === "string" && property.address.city.trim() ? property.address.city : property.city;
    const confirmationCode = generateBookingReference(configuredCity, property.slug ?? quoteData.propertySlug);
    const referenceRef = adminDb.collection("bookingReferences").doc(confirmationCode);
    if ((await tx.get(referenceRef)).exists) throw new Error("BOOKING_REFERENCE_COLLISION");
    const attachGuestIds = !manual && input.guestIds ? await prepareGuestIdShares(tx, uid, id, input.adultGuestNames, input.guestIds.adults) : null;
    const initialCash = manual && manual.collectedPaise > 0 && manual.collectionMethod === "cash" ? await prepareCash(tx, quoteData.propertyId, uid, "collection", manual.collectedPaise) : null;
    const allocations = allocateIntervals(current.startAt, current.inventoryEndAt, current.timezone);
    const assign = manual?.physicalUnitId ? await prepareCreationAssignment(tx, id, { ...current, propertyId: propertyRef.id, roomType: { id: roomRef.id } }, manual.physicalUnitId, manual.purpose === "walk_in") : undefined;
    const saveAgreement = await prepareBookingAgreement(tx, id, {
      ...quoteData, customizations, quantity: 1,
      ...(manual ? { source: "manual_partner", reservationPurpose: manual.purpose || "reservation", totalPaise: manual.totalPaise, roomTotalPaise: manual.totalPaise, subtotalPaise: manual.subtotalPaise, taxPaise: manual.taxPaise, customerFeePaise: manual.customerFeePaise, payableNowPaise: 0 } : {}),
    }, property, offerings, authoritativePolicy);
    let assignment: Record<string, unknown> = {};
    if (quoteData.inventoryEngine === "interval_v1") {
      const docs = await Promise.all(allocations.map((a) => tx.get(calendarRef(propertyRef.id, roomRef.id, a.date))));
      if (!hasCapacity(allocations, docs.map((doc) => doc.data() ?? {}), room.totalInventory)) throw new Error("SOLD_OUT_FOR_DATES");
      if (assign) assignment = assign();
      writeAllocation(tx, propertyRef.id, roomRef.id, allocations, 1);
      tx.create(adminDb.collection("inventoryHolds").doc(id), { bookingId: id, propertyId: propertyRef.id, roomTypeId: roomRef.id, allocations, quantity: 1, status: input.paymentMethod === "online" ? "held" : "committed", expiresAt: input.paymentMethod === "online" ? expiresAt : null, createdAt: FieldValue.serverTimestamp() });
    } else {
      const refs = quoteData.dates.map((day) => inventoryRef(propertyRef.id, roomRef.id, day));
      const docs = await Promise.all(refs.map((ref) => tx.get(ref)));
      if (room.totalInventory <= 0 || docs.some((doc) => asNumber(doc.data()?.reserved) >= room.totalInventory)) throw new Error("SOLD_OUT_FOR_DATES");
      if (assign) assignment = assign();
      for (const ref of refs) tx.set(ref, { propertyId: propertyRef.id, roomTypeId: roomRef.id, reserved: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }

    attachGuestIds?.();
    initialCash?.apply();
    saveAgreement();
    const initialStatus = input.paymentMethod === "pay_at_property" ? "confirmed" : "pending_payment";
    tx.create(adminDb.collection("bookings").doc(id).collection("events").doc(), { from: null, to: initialStatus, actorId: uid, createdAt: FieldValue.serverTimestamp() });
    if (manual) tx.create(propertyRef.collection("guestProfiles").doc(id), { propertyId: propertyRef.id, name: input.adultGuestNames[0], email: input.leadEmail || null, phone: input.leadPhone || null, bookingIds: [id], createdBy: uid, createdAt: FieldValue.serverTimestamp() });
    enqueueBookingNotification(tx, id, quoteData.propertyId, manual ? "" : uid, initialStatus);
    tx.create(referenceRef, { bookingId: id, confirmationCode, propertyId: propertyRef.id, createdAt: FieldValue.serverTimestamp() });
    const persistedQuote = { ...quoteData, availableCustomizations: [], includedAmenities: amenitySnapshot };
    tx.create(adminDb.collection("bookings").doc(id), {
      ...persistedQuote,
      ...assignment,
      ...(!manual && quoteData.inventoryEngine === "interval_v1" ? { editPolicy: snapshotPolicy(quoteData, property, rate, input.paymentMethod === "online" ? expiresAt.toDate().toISOString() : null), checkoutRevision: 0, reservationRevision: 0, occupants: input.adultGuestNames.map(name => ({ name, ageGroup: "adult" })), bookingContact: input.bookingContact ?? { name: input.adultGuestNames[0], email: input.leadEmail.toLowerCase(), phone: input.leadPhone } } : {}),
      quoteSnapshot: persistedQuote,
      financeConfirmedAt: input.paymentMethod === "pay_at_property" ? FieldValue.serverTimestamp() : null,
      requestFingerprint,
      paymentReconciliationPending: input.paymentMethod === "online",
      nextReconcileAt: Timestamp.fromMillis(Date.now() + 60000),
      id,
      quantity: 1,
      confirmationCode,
      guestId: manual ? null : uid,
      ...(manual ? { identityVersion: 2, linkedCustomerId: null, createdByStaffId: uid, reservationPurpose: manual.purpose || "reservation", recordedArrivalAt: manual.walkIn ? current.startAt : null, occupants: manual.occupants || [], registrationIncomplete: (manual.occupants || []).length < input.adults + input.children + input.infants, guestProfileId: id } : {}),
      leadGuest: {
        name: input.adultGuestNames[0],
        email: input.leadEmail.toLowerCase(),
        phone: input.leadPhone,
        adultGuestNames: input.adultGuestNames,
        adultAadhaarLastFour: input.adultAadhaarLastFour ?? null,
      },
      bookingContact: manual?.bookingContact ?? input.bookingContact ?? null,
      specialRequest: input.specialRequest || null,
      customizations,
      travelerPreferences: input.travelerPreferences,
      stayRevision: 0,
      preCheckin: emptyPreCheckin(),
      customizationCreditPaise: 0,
      billing: input.billing,
      amenitySnapshot,
      termsAcceptance: { version: "2026-09", cancellationPolicyId: quoteData.cancellationPolicyId, acceptedAt: FieldValue.serverTimestamp() },
      paymentMethod: input.paymentMethod,
      paymentStatus: input.paymentMethod === "pay_at_property" ? "pay_at_property" : "pending",
      paidPaise: manual?.collectedPaise ?? 0,
      propertyLedgerPaise: manual?.collectedPaise ?? 0,
      originalPropertyPaidAt: null,
      bookingStatus: input.paymentMethod === "pay_at_property" ? "confirmed" : "pending_payment",
      ...(manual ? { source: "manual_partner", negotiatedPriceReason: manual.reason, publishedTotalPaise: quoteData.totalPaise, totalPaise: manual.totalPaise, roomTotalPaise: manual.totalPaise, subtotalPaise: manual.subtotalPaise, taxPaise: manual.taxPaise, customerFeePaise: manual.customerFeePaise, payableNowPaise: 0, balanceDuePaise: manual.totalPaise - manual.collectedPaise, paymentStatus: manual.collectedPaise > 0 ? manual.collectedPaise === manual.totalPaise ? "paid_at_property" : "partially_paid" : "pay_at_property", paidAt: manual.collectedPaise > 0 ? FieldValue.serverTimestamp() : null } : {}),
      inventoryReleased: false,
      searchTokens: searchableTokens([confirmationCode, quoteData.propertyName, quoteData.roomType.name, input.adultGuestNames[0], input.leadEmail, input.leadPhone, ...(manual?.occupants || []).map(o => o.name), manual?.bookingContact?.name, manual?.bookingContact?.email, manual?.bookingContact?.phone]),
      expiresAt: input.paymentMethod === "pay_at_property" ? null : expiresAt,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: uid,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: uid,
    });
    if (manual?.physicalUnitId) tx.create(adminDb.collection("bookings").doc(id).collection("events").doc(`${id}_assignment`), { type: "room_assigned", unitId: assignment.physicalUnitId, label: assignment.physicalUnitLabel, actorId: uid, createdAt: FieldValue.serverTimestamp() });
    if (manual && manual.collectedPaise > 0) {
      tx.create(adminDb.collection("propertyPayments").doc(`${id}_initial`), { ...initialCash?.fields, propertyId: propertyRef.id, bookingId: id, type: "collection", amountPaise: manual.collectedPaise, method: manual.collectionMethod, reference: manual.collectionReference, reason: "Collected when manual reservation was created", receiptId: null, actorId: uid, createdAt: FieldValue.serverTimestamp() });
      tx.create(adminDb.collection("bookings").doc(id).collection("events").doc(`${id}_initial`), { type: "property_collection", receiptId: `${id}_initial`, amountPaise: manual.collectedPaise, method: manual.collectionMethod, actorId: uid, createdAt: FieldValue.serverTimestamp() });
    }
    return confirmationCode;
      });

      await invalidatePublic("search:*");
      return { id, confirmationCode };
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "BOOKING_REFERENCE_COLLISION") throw error;
    }
  }

  throw new Error("BOOKING_REFERENCE_UNAVAILABLE");
}

export async function releaseBookingHold(bookingId: string, actorId: string, nextStatus: "cancelled" | "expired" | "payment_failed" | "no_show", reason: string, options: { expectedEligibilityVersion?: string; idempotencyKey?: string; cancellationPreviewToken?: string; requireCancellationPreview?: boolean } = {}) {
  options = z.object({ expectedEligibilityVersion: z.string().min(1).max(256).optional(), idempotencyKey: z.string().min(1).max(180).optional(), cancellationPreviewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(), requireCancellationPreview: z.boolean().optional() }).strict().parse(options);
  const result = await todayTransaction(async (tx, markTodayChanged) => {
    const ref = adminDb.collection("bookings").doc(bookingId);
    const snap = await tx.get(ref);
    const data = snap.data();
    markTodayChanged(data?.propertyId);
    if (!snap.exists || !data) throw new Error("BOOKING_NOT_FOUND");
    const receiptRef = reason.startsWith("PARTNER_") && options.idempotencyKey ? ref.collection("lifecycleReceipts").doc(createHash("sha256").update(`${actorId}\0${options.idempotencyKey}`).digest("hex")) : null;
    const now = Date.now();
    if (reason.startsWith("PARTNER_")) {
      const access = await propertyAccess(actorId, data.propertyId, "reservation.cancel", tx);
      const restriction = await operationalRestriction(access, data.propertyId, "reservation.cancel", tx);
      if (restriction) throw new ApiException(restriction.code, 403, restriction.message);
      const previous = receiptRef ? await tx.get(receiptRef) : null;
      if (previous?.exists) {
        if (previous.get("action") !== nextStatus) throw new ApiException("IDEMPOTENCY_CONFLICT", 409, "This request key was used for a different lifecycle action.");
        return false;
      }
      if (!receiptRef && data.inventoryReleased === true && data.bookingStatus === nextStatus) return false;
      if (nextStatus === "cancelled" || nextStatus === "no_show") {
        const eligibility = reservationEligibility(data, access.permissions, reservationFeatures(), now, await loadEligibilityFacts(bookingId, data, access.property, tx))[nextStatus];
        enforceEligibility(eligibility, options.expectedEligibilityVersion);
      }
    }
    if (["cancelled", "no_show"].includes(nextStatus) && (data.billingOpenCount ?? 0) > 0) throw new ApiException("BILLING_REVIEW_REQUIRED", 409, "An owner or manager must neutralize outstanding billing entries before cancellation or no-show.");
    if (data.inventoryReleased === true) return false;
    if (!releaseStatuses.has(String(data.bookingStatus))) throw new Error("BOOKING_NOT_CANCELLABLE");
    if (reason === "CUSTOMER_CANCELLED" && !customerOwnsBooking(data, actorId)) throw new Error("BOOKING_NOT_FOUND");
    if (nextStatus === "expired" && (data.backgroundAttention?.expiry || data.expiryRetryAt?.toMillis() > now || !(data.expiresAt instanceof Timestamp) || data.expiresAt.toMillis() > now || data.bookingStatus !== "pending_payment")) return false;
    if (reason === "CUSTOMER_CANCELLED" && data.startAt && Date.parse(data.startAt) <= now) throw new Error("BOOKING_NOT_CANCELLABLE");
    if (nextStatus === "no_show" && (!data.startAt || Date.parse(data.startAt) > now)) throw new Error("INVALID_BOOKING_TRANSITION");
    const cancellation = ["cancelled", "no_show"].includes(nextStatus)
      ? cancellationPreview(bookingId, data, now, reason)
      : null;
    if (reason === "CUSTOMER_CANCELLED" && (options.requireCancellationPreview || options.cancellationPreviewToken !== undefined || data.cancellationPolicy?.version === 2) &&
        options.cancellationPreviewToken !== cancellation?.token) {
      throw new CancellationPreviewChanged(cancellation!);
    }
    const applyRefunds = await prepareCancellationReceipts(tx, bookingId, data);
    const amendment = data.activeAmendmentId ? (await tx.get(ref.collection("amendments").doc(data.activeAmendmentId))).data() : null;
    const releasePhysical = await readPhysicalRelease(tx, bookingId, data);
    const holdRef = adminDb.collection("inventoryHolds").doc(bookingId);
    if (data.inventoryEngine === "interval_v1") {
      const hold = (await tx.get(holdRef)).data();
      if (!hold || hold.status === "released") throw new Error("INVENTORY_ALLOCATION_MISSING");
      const groups = holdAllocationGroups(hold);
      const counts = allocationCounts(groups);
      const refs = [...new Map([...counts.keys()].map(k => { const [type, date] = k.split("/"); const r = calendarRef(data.propertyId, type, date); return [r.path, r] as const; })).values()];
      const calendars = new Map((await tx.getAll(...refs)).map(d => [d.ref.path, d.data() ?? {}]));
      for (const [k, count] of counts) { const [type, date, slot] = k.split("/"); if ((calendars.get(calendarRef(data.propertyId, type, date).path)?.reserved?.[slot] ?? 0) < count) throw new Error("INVENTORY_DRIFT"); }
      if (receiptRef) tx.create(receiptRef, { action: nextStatus, actorId, createdAt: FieldValue.serverTimestamp() });
      for (const g of groups) writeAllocation(tx, data.propertyId, g.roomTypeId, g.allocations, -1);
      tx.update(holdRef, { status: "released", releasedAt: FieldValue.serverTimestamp() });
    } else {
      if (receiptRef) tx.create(receiptRef, { action: nextStatus, actorId, createdAt: FieldValue.serverTimestamp() });
      const days = Array.isArray(data.dates) ? data.dates : dateRange(String(data.checkIn), String(data.checkOut));
      for (const day of days) tx.set(inventoryRef(String(data.propertyId), String(data.roomType?.id), String(day)), { reserved: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
    releasePhysical();
    if (amendment) releaseAttempt(tx, bookingId, amendment, data, "cancelled", "BOOKING_CLOSED");
    const refundPaise = cancellation?.onlineRefundPaise ?? 0;
    if (refundPaise > 0 && applyRefunds) applyRefunds(refundPaise, reason);
    if (refundPaise > 0 && !applyRefunds) tx.set(adminDb.collection("refunds").doc(`${bookingId}_cancellation`), { bookingId, propertyId: data.propertyId, paymentId: data.razorpayPaymentId, amountPaise: refundPaise, status: "pending", nextAttemptAt: Timestamp.now(), reason, updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() });
    tx.create(ref.collection("events").doc(receiptRef?.id || randomUUID()), { from: data.bookingStatus, to: nextStatus, reason, actorId, ...(cancellation ? { cancellationChargePaise: cancellation.chargePaise, cancellationRefundPaise: refundPaise } : {}), createdAt: FieldValue.serverTimestamp() });
    enqueueBookingNotification(tx, bookingId, data.propertyId, data.guestId, nextStatus);
    tx.update(ref, {
      bookingStatus: nextStatus,
      balanceDuePaise: 0,
      paymentStatus: refundPaise > 0 ? "refund_pending" : data.paymentStatus,
      refundDuePaise: (data.refundDuePaise ?? 0) + refundPaise,
      stayPaymentReceipts: (data.stayPaymentReceipts ?? []).map((r: import("@/lib/stay/contracts").StayPaymentReceipt) => r.status === "paid" && (data.customizations ?? []).some((c: StayRequest)=>c.id===r.requestId && c.status!=="fulfilled") ? {...r,status:"refund_pending"} : r),
      customizations: cancelOutstandingRequests(cancelQuotePayments(tx, bookingId, data.propertyId, (data.customizations ?? []) as StayRequest[]), now),
      stayRevision: (data.stayRevision ?? 0) + 1,
      inventoryReleased: true,
      statusReason: reason,
      cancelledAt: ["cancelled", "no_show"].includes(nextStatus) ? FieldValue.serverTimestamp() : data.cancelledAt ?? null,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: actorId,
    });
    return true;
  });
  await invalidatePublic("search:*");
  return result;
}

export async function createBooking(uid: string, raw: unknown, idempotencyKey?: string, { legacyMobile = false } = {}) {
  const input = createBookingInput.parse(raw);
  const bookingTerms = { ...input };
  delete bookingTerms.quoteExpiresAt;
  const requestFingerprint = createHash("sha256").update(JSON.stringify(bookingTerms)).digest("hex");
  const id = createHash("sha256").update(`${uid}\0${idempotencyKey ?? requestFingerprint}`).digest("hex");
  const existing = await adminDb.collection("bookings").doc(id).get();
  if (existing.exists) {
    const data = existing.data()!;
    if (data.requestFingerprint !== requestFingerprint) throw new Error("IDEMPOTENCY_CONFLICT");
    return existingBookingResponse(id, data);
  }
  if (!input.termsAccepted) throw new Error("TERMS_ACCEPTANCE_REQUIRED");
  if (input.adultGuestNames.length !== input.adults) throw new Error("ADULT_GUEST_NAMES_REQUIRED");
  if (input.adultAadhaarLastFour && input.adultAadhaarLastFour.length !== input.adults) throw new Error("ADULT_AADHAAR_REQUIRED");
  if (input.quoteExpiresAt && Date.parse(input.quoteExpiresAt) <= Date.now()) throw new Error("QUOTE_CHANGED");
  const quoteData = await quote(input);
  if (quoteData.cancellationPolicy && "version" in quoteData.cancellationPolicy) {
    if (legacyMobile) throw new ApiException("TIERED_POLICY_WEB_REQUIRED", 409, "Review this rate’s cancellation tiers and book on the Helpkey website.");
    if (!input.quoteFingerprint) throw new Error("QUOTE_CHANGED");
  }
  if (input.expectedTotalPaise !== undefined && input.expectedTotalPaise !== quoteData.totalPaise) throw new Error("QUOTE_CHANGED");
  if (input.quoteFingerprint !== undefined && input.quoteFingerprint !== quoteData.fingerprint) throw new Error("QUOTE_CHANGED");
  if ((quoteData.ratePlan.paymentMode === "pay_at_property") !== (input.paymentMethod === "pay_at_property")) throw new Error("PAYMENT_METHOD_NOT_AVAILABLE");
  if (input.paymentMethod === "online" && quoteData.payableNowPaise < 100) throw new Error("MINIMUM_ONLINE_PAYMENT_1_RUPEE");
  if (input.paymentMethod === "online" && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET)) throw new Error("ONLINE_PAYMENT_NOT_CONFIGURED");

  const booking = await holdInventoryAndCreateBooking(uid, input, quoteData, id, requestFingerprint);
  // Remember the mobile number a guest first provides so later bookings prefill
  // it. Non-destructive and best-effort: never fail a booking over this.
  try { await backfillUserPhoneNumber(uid, input.leadPhone); } catch { /* ignore */ }
  if (input.paymentMethod === "online") {
    try {
      const orderRef = adminDb.collection("bookings").doc(booking.id);
      const already = await todayTransaction(async (tx, markTodayChanged) => {
        const data = (await tx.get(orderRef)).data()!;
        markTodayChanged(data?.propertyId);
        if (data.razorpayOrderId) return data;
        if (data.orderCreationStartedAt) throw new Error("PAYMENT_ORDER_RECONCILIATION_REQUIRED");
        tx.update(orderRef, { orderCreationStartedAt: FieldValue.serverTimestamp() });
        return null;
      });
      if (already) return existingBookingResponse(booking.id, already);
      const credentials = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
      const response = await providerFetch("razorpay", "https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: quoteData.payableNowPaise, currency: quoteData.currency, receipt: booking.confirmationCode, notes: { bookingId: booking.id } }), timeoutMs: 8_000, idempotent: false,
      });
      const order = await response.json() as { id?: string };
      if (!response.ok || !order.id) throw new Error("PAYMENT_ORDER_CREATION_FAILED");
      await adminDb.runTransaction(async tx => {
        const ref = adminDb.collection("bookings").doc(booking.id);
        const saved = (await tx.get(ref)).data()!;
        if (saved.editPolicy) registerOrder(tx, order.id!, saved, booking.id);
        tx.update(ref, { razorpayOrderId: order.id, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
      });
      const saved = (await adminDb.collection("bookings").doc(booking.id).get()).data()!;
      return { bookingId: booking.id, confirmationCode: booking.confirmationCode, quote: publicBookingQuote(quoteData), requiresPayment: true, expiresAt: asIso(saved.expiresAt), razorpay: { keyId: process.env.RAZORPAY_KEY_ID, orderId: order.id, amount: quoteData.payableNowPaise, currency: quoteData.currency, name: "Helpkey" } };
    } catch (error) {
      // An ambiguous network failure may have created an order. Keep the durable
      // identity and hold for reconciliation/expiry; never submit a second order.
      await adminDb.collection("bookings").doc(booking.id).set({ orderReconciliationRequired: true }, { merge: true });
      throw error instanceof Error ? error : new Error("PAYMENT_ORDER_CREATION_FAILED");
    }
  }
  return { bookingId: booking.id, confirmationCode: booking.confirmationCode, quote: publicBookingQuote(quoteData), requiresPayment: false };
}

/** Guest quote responses carry calculated figures, with the approval record kept on the server. */
export function publicBookingQuote<T extends FirebaseFirestore.DocumentData>(quote: T) {
  const { roomTaxSnapshot, financeRevisions: _financeRevisions, ...publicQuote } = quote;
  delete publicQuote.roomPricingSnapshot;
  return {
    ...publicQuote,
    ...(roomTaxSnapshot ? { roomTaxSnapshot: roomTaxSnapshot.rule ? taxCalculationFacts(roomTaxSnapshot) : roomTaxSnapshot } : {}),
  };
}

function existingBookingResponse(id: string, data: FirebaseFirestore.DocumentData) {
  if (!["pending_payment", "confirmed", "checked_in", "checked_out", "completed"].includes(data.bookingStatus)) throw new Error("BOOKING_NOT_ACTIVE");
  const requiresPayment = data.bookingStatus === "pending_payment";
  if (requiresPayment && (data.checkoutAttempt || data.checkoutReplacement || data.paymentReplacementUnresolved || data.checkoutNeedsReplacement)) throw new Error("PAYMENT_ATTEMPT_ACTIVE");
  if (requiresPayment && (!data.razorpayOrderId || !(data.expiresAt instanceof Timestamp) || data.expiresAt.toMillis() <= Date.now())) throw new Error("PAYMENT_ORDER_RECONCILIATION_REQUIRED");
  return { bookingId: id, confirmationCode: data.confirmationCode as string, quote: data.quoteSnapshot ? publicBookingQuote(data.quoteSnapshot) : { totalPaise: data.totalPaise, payableNowPaise: data.payableNowPaise, currency: data.currency }, requiresPayment, expiresAt: asIso(data.expiresAt), ...(requiresPayment ? { razorpay: { keyId: process.env.RAZORPAY_KEY_ID, orderId: data.razorpayOrderId as string, amount: data.payableNowPaise as number, currency: data.currency as string, name: "Helpkey" } } : {}) };
}

export async function verifyBookingPayment(uid: string, bookingId: string, raw: unknown) {
  const input = paymentVerificationInput.parse(raw);
  const expected = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET ?? "").update(`${input.razorpay_order_id}|${input.razorpay_payment_id}`).digest("hex");
  if (!process.env.RAZORPAY_KEY_SECRET || !safeCompare(expected, input.razorpay_signature)) throw new Error("PAYMENT_SIGNATURE_INVALID");
  const confirmed = await confirmPaidBooking(bookingId, {
    actorId: uid,
    orderId: input.razorpay_order_id,
    paymentId: input.razorpay_payment_id,
    source: "customer_verify",
    checkoutAttemptId: input.checkoutAttemptId,
  });
  if (!confirmed) throw new Error("PAYMENT_REFUND_PENDING");
}

export async function confirmPaidBooking(bookingId: string, input: { actorId: string; orderId: string; paymentId: string; source: string; checkoutAttemptId?: string }) {
  const initial = await adminDb.collection("bookings").doc(bookingId).get();
  if (!initial.exists || (input.source === "customer_verify" && !customerOwnsBooking(initial.data(), input.actorId))) throw new Error("BOOKING_NOT_FOUND");
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new Error("ONLINE_PAYMENT_NOT_CONFIGURED");
  const credentials = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const response = await providerFetch("razorpay", `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.paymentId)}`, { headers: { Authorization: `Basic ${credentials}` }, timeoutMs: 8_000, idempotent: true });
  const payment = await response.json() as { id: string; order_id: string; amount: number; currency: string; status: string; captured: boolean };
  if (!response.ok || payment.id !== input.paymentId || payment.order_id !== input.orderId || payment.status !== "captured" || payment.captured !== true) throw new Error("PAYMENT_NOT_CAPTURED");
  const mapped = await routeMappedCapture(bookingId, input, payment);
  if (mapped !== null) { await invalidatePublic("search:*"); return mapped; }
  const result = await todayTransaction(async (tx, markTodayChanged) => {
    const ref = adminDb.collection("bookings").doc(bookingId);
    const snap = await tx.get(ref);
    const data = snap.data();
    markTodayChanged(data?.propertyId);
    if (!snap.exists || !data) throw new Error("BOOKING_NOT_FOUND");
    if (input.source === "customer_verify" && !customerOwnsBooking(data, input.actorId)) throw new Error("BOOKING_NOT_FOUND");
    if (data.editPolicy && (data.paymentReplacementUnresolved || data.checkoutNeedsReplacement)) throw new Error("PAYMENT_UNRESOLVED");
    if (input.checkoutAttemptId && data.checkoutAttempt?.id !== input.checkoutAttemptId) throw new Error("PAYMENT_ATTEMPT_ACTIVE");
    if (data.razorpayOrderId !== input.orderId || payment.amount !== data.payableNowPaise || payment.currency !== data.currency) throw new Error("PAYMENT_MISMATCH");
    const receiptRef = adminDb.collection("paymentAttempts").doc(input.paymentId);
    const receipt = await tx.get(receiptRef);
    if (receipt.exists) {
      if (receipt.data()?.bookingId !== bookingId) throw new Error("PAYMENT_MISMATCH");
      return ["confirmed", "checked_in", "checked_out", "completed"].includes(data.bookingStatus) && data.razorpayPaymentId === input.paymentId;
    }
    const holdRef = adminDb.collection("inventoryHolds").doc(bookingId);
    const hold = data.inventoryEngine === "interval_v1" ? await tx.get(holdRef) : null;
    const active = data.bookingStatus === "pending_payment" && data.inventoryReleased !== true && data.expiresAt instanceof Timestamp && data.expiresAt.toMillis() > Date.now();
    const expireNow = !active && data.bookingStatus === "pending_payment" && data.inventoryReleased !== true;
    const allocations = expireNow && hold ? hold.data()?.allocations as ReturnType<typeof allocateIntervals> | undefined : undefined;
    if (expireNow && hold) {
      if (!allocations || hold.data()?.status !== "held") throw new Error("INVENTORY_ALLOCATION_MISSING");
      const calendars = await Promise.all(allocations.map((allocation) => tx.get(calendarRef(data.propertyId, data.roomType.id, allocation.date))));
      if (allocations.some((allocation, index) => allocation.intervals.some((key) => Number(calendars[index].data()?.reserved?.[key] ?? 0) < 1))) throw new Error("INVENTORY_DRIFT");
    }
    if (expireNow && !hold) {
      const dates = Array.isArray(data.dates) ? data.dates : dateRange(data.checkIn, data.checkOut);
      await Promise.all(dates.map((day: string) => tx.get(inventoryRef(data.propertyId, data.roomType.id, day))));
    }
    tx.create(receiptRef, { bookingId, propertyId: data.propertyId, orderId: input.orderId, paymentId: input.paymentId, amountPaise: payment.amount, serviceAmountPaise: data.editPolicy ? Math.min(payment.amount, data.extrasTotalPaise ?? 0) : 0, currency: payment.currency, status: "captured", createdAt: FieldValue.serverTimestamp() });
    if (!active) {
      if (expireNow) {
        if (allocations) { writeAllocation(tx, data.propertyId, data.roomType.id, allocations, -1); tx.update(holdRef, { status: "released", releasedAt: FieldValue.serverTimestamp() }); }
        else for (const day of data.dates ?? dateRange(data.checkIn, data.checkOut)) tx.set(inventoryRef(data.propertyId, data.roomType.id, day), { reserved: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        tx.update(ref, { bookingStatus: "expired", inventoryReleased: true, statusReason: "CAPTURE_AFTER_HOLD", customizations: cancelOutstandingRequests(data.customizations ?? []), stayRevision: (data.stayRevision ?? 0) + 1 });
        tx.create(ref.collection("events").doc(), { from: "pending_payment", to: "expired", actorId: input.actorId, reason: "CAPTURE_AFTER_HOLD", createdAt: FieldValue.serverTimestamp() });
        enqueueBookingNotification(tx, bookingId, data.propertyId, data.guestId, "expired");
      }
      tx.create(adminDb.collection("refunds").doc(`${bookingId}_${input.paymentId}_late`), { bookingId, propertyId: data.propertyId, paymentId: input.paymentId, amountPaise: payment.amount, status: "pending", nextAttemptAt: Timestamp.now(), reason: "CAPTURE_AFTER_HOLD", updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() });
      tx.update(ref, { paymentReconciliationPending: false, paymentStatus: "refund_pending", paidPaise: FieldValue.increment(payment.amount), refundDuePaise: FieldValue.increment(payment.amount), updatedAt: FieldValue.serverTimestamp() });
      return false;
    }
    if (hold && hold.data()?.status !== "held") throw new Error("INVENTORY_ALLOCATION_MISSING");
    if (hold) tx.update(holdRef, { status: "committed", committedAt: FieldValue.serverTimestamp() });
    tx.create(ref.collection("events").doc(), { from: data.bookingStatus, to: "confirmed", actorId: input.actorId, createdAt: FieldValue.serverTimestamp() });
    enqueueBookingNotification(tx, bookingId, data.propertyId, data.guestId, "confirmed");
    tx.update(ref, {
      bookingStatus: "confirmed",
      financeConfirmedAt: data.financeConfirmedAt ?? FieldValue.serverTimestamp(),
      paymentStatus: payment.amount < data.totalPaise ? "partially_paid" : "paid",
      paidPaise: data.editPolicy ? (data.paidPaise ?? 0) + payment.amount : data.payableNowPaise ?? data.totalPaise ?? 0,
      razorpayPaymentId: input.paymentId,
      paymentVerifiedAt: FieldValue.serverTimestamp(),
      paidAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: input.actorId,
      paymentSource: input.source,
      paymentReconciliationPending: false,
    });
    return true;
  });
  await invalidatePublic("search:*");
  return result;
}

function cancellationPreview(bookingId: string, data: FirebaseFirestore.DocumentData, now: number, reason: string) {
  const partnerCaused = ["PARTNER_CANCELLED", "ADMIN_CANCELLED"].includes(reason);
  const propertyPaidPaise = Math.max(0, (data.propertyLedgerPaise ?? 0) - (data.propertyRefundedPaise ?? 0));
  const onlinePaidPaise = Math.max(0, (data.paidPaise ?? 0) - (data.propertyLedgerPaise ?? 0));
  const onlineRefundedPaise = Math.max(0, (data.refundedPaise ?? 0) - (data.propertyRefundedPaise ?? 0));
  const onlineRefundPendingPaise = data.refundDuePaise ?? 0;
  const tiered = readTieredPolicy(data.cancellationPolicy);
  const startAt = data.startAt ?? `${data.checkIn}T00:00:00Z`;
  const startTimes: string[] = reason === "PARTNER_NO_SHOW" ? [startAt] : [...new Set<string>([...(data.cancellationStartTimes ?? []), startAt])];
  const roomTotalPaise = data.roomTotalPaise ?? Math.max(0, (data.totalPaise ?? 0) - (data.extrasTotalPaise ?? 0));
  const policyNow = reason === "PARTNER_NO_SHOW" ? Math.max(now, Date.parse(startAt) + 1) : now;
  const tiers = tiered ? startTimes.map(start => cancellationTierIndex(tiered, start, policyNow)) : null;
  const result = tiered && !partnerCaused ? tieredRoomRefund({
    policy: tiered, startTimes, roomTotalPaise, onlinePaidPaise, onlineRefundedPaise, onlineRefundPendingPaise, now: policyNow,
  }) : null;
  const legacy = data.cancellationPolicy;
  const legacyDeadline = Date.parse(startAt) - Math.max(0, legacy?.refundableUntilHours ?? 0) * 3600_000;
  const savedDeadline = data.editPolicy?.cancellationDeadline;
  const legacyEligible = !!legacy && now <= legacyDeadline &&
    !data.editPolicy?.cancellationExpired && (!savedDeadline || now < Date.parse(savedDeadline));
  const legacyBase = data.totalPaise ?? data.paidPaise ?? 0;
  const legacyEligibleTotal = Math.max(0, legacyBase - (data.customizationCreditPaise ?? 0));
  const chargePaise = partnerCaused ? 0 : result?.chargePaise ??
    legacyEligibleTotal - remainingCancellationRefund({
      ...data, checkIn: data.checkIn, paidPaise: legacyBase, refundedPaise: 0, refundDuePaise: 0,
    }, now, false);
  const onlineRefundPaise = data.paymentMethod !== "online" ? 0 : result?.refundPaise ??
    remainingCancellationRefund({ ...data, checkIn: data.checkIn, paidPaise: onlinePaidPaise, refundedPaise: onlineRefundedPaise }, now, partnerCaused);
  const separateExtrasRefundPaise = ((data.customizations ?? []) as StayRequest[])
    .filter(hasCancellableQuotePayment)
    .reduce((total, request) => total + request.quote.amountPaise, 0);
  const preview = { chargePaise, onlineRefundPaise, separateExtrasRefundPaise, propertyPaidPaise, currency: String(data.currency ?? "INR") };
  const token = createHash("sha256").update(JSON.stringify([
    bookingId, data.bookingStatus, startTimes, tiers, legacyEligible, data.cancellationPolicyId,
    data.reservationRevision, data.stayRevision, onlinePaidPaise, onlineRefundedPaise, onlineRefundPendingPaise, preview,
  ])).digest("hex");
  return { ...preview, token };
}

export class CancellationPreviewChanged extends Error {
  constructor(public readonly preview: ReturnType<typeof cancellationPreview>) {
    super("CANCELLATION_PREVIEW_CHANGED");
  }
}

export async function previewBookingCancellation(uid: string, bookingId: string) {
  const data = (await adminDb.collection("bookings").doc(bookingId).get()).data();
  if (!data || !customerOwnsBooking(data, uid)) throw new Error("BOOKING_NOT_FOUND");
  const now = Date.now();
  if (!cancellableStatuses.has(data.bookingStatus) || data.inventoryReleased || (data.startAt && Date.parse(data.startAt) <= now)) throw new Error("BOOKING_NOT_CANCELLABLE");
  if ((data.billingOpenCount ?? 0) > 0) throw new Error("BILLING_REVIEW_REQUIRED");
  return cancellationPreview(bookingId, data, now, "CUSTOMER_CANCELLED");
}

export async function cancelBookingForUser(uid: string, bookingId: string, cancellationPreviewToken?: string, requireCancellationPreview = false) {
  const snap = await adminDb.collection("bookings").doc(bookingId).get();
  if (!snap.exists || !customerOwnsBooking(snap.data(), uid)) throw new Error("BOOKING_NOT_FOUND");
  if (snap.data()?.bookingStatus === "cancelled" && snap.data()?.inventoryReleased) return;
  if (!cancellableStatuses.has(String(snap.data()?.bookingStatus))) throw new Error("BOOKING_NOT_CANCELLABLE");
  await releaseBookingHold(bookingId, uid, "cancelled", "CUSTOMER_CANCELLED", { cancellationPreviewToken, requireCancellationPreview });
}

export async function adminCancelBooking(adminId: string, bookingId: string) {
  await releaseBookingHold(bookingId, adminId, "cancelled", "ADMIN_CANCELLED");
}

export async function expirePendingBookings(actorId: string, bookingId?: string) {
  const now = Timestamp.now();
  const snap = bookingId ? { docs: [await adminDb.collection("bookings").doc(bookingId).get()], size: 1 } : await adminDb.collection("bookings").where("bookingStatus", "==", "pending_payment").where("expiresAt", "<=", now).limit(50).get();
  let expired = 0;
  const failures: string[] = [];
  const eligible = snap.docs.filter(doc => !doc.get("backgroundAttention.expiry") && !(doc.get("expiryRetryAt")?.toMillis() > Date.now()));
  for (const doc of eligible) {
    await releaseBookingHold(doc.id, actorId, "expired", "PAYMENT_HOLD_EXPIRED").then((released) => { if (released) expired += 1; }).catch(() => { failures.push(doc.id); });
  }
  return { examined: eligible.length, expired, failures, hasMore: !bookingId && eligible.length === 50 && failures.length === 0 };
}

export function serializeBooking(id: string, data: FirebaseFirestore.DocumentData) {
  const billing = data.billing && typeof data.billing === "object" ? data.billing as Record<string, unknown> : null;
  const billingAddress = billing?.address && typeof billing.address === "object" ? billing.address as Record<string, unknown> : null;
  return {
    id,
    source: data.source ?? "web",
    physicalUnitLabel: data.physicalUnitLabel ?? null,
    originalStay: data.originalStay ?? null,
    assignmentHistory: (data.assignmentSegments ?? []).map((s: import("@/lib/booking/assignment-segments").AssignmentSegment) => ({ id: s.id, changeId: s.changeId, room: s.unitLabel, category: s.roomTypeName, startAt: s.startAt, endAt: s.endAt })),
    reservationRevision: data.reservationRevision ?? 0,
    confirmationCode: data.confirmationCode,
    quantity: 1,
    propertyId: data.propertyId,
    propertySlug: data.propertySlug ?? null,
    propertyName: data.propertyName,
    propertyCity: data.propertyCity ?? data.city ?? null,
    propertyState: data.propertyState ?? data.state ?? null,
    propertyCoverImageUrl: data.propertyCoverImageUrl ?? data.coverImageUrl ?? null,
    propertyAddress: data.propertyAddress ?? null,
    propertyPublicPhone: data.propertyPublicPhone ?? null,
    propertyPublicEmail: data.propertyPublicEmail ?? null,
    checkInTime: data.arrivalTime ?? data.checkInTime ?? "14:00",
    checkOutTime: data.departureTime ?? data.checkOutTime ?? "11:00",
    roomTypeId: data.roomType?.id ?? null,
    roomName: data.roomType?.name ?? "Room",
    ratePlanName: data.ratePlan?.name ?? "Rate",
    checkIn: data.checkIn,
    checkOut: data.checkOut,
    nights: data.nights ?? 0,
    adults: data.adults ?? 1,
    children: data.children ?? 0,
    infants: data.infants ?? 0,
    customerEditingVersion: data.editPolicy?.version ?? null,
    customerEditingAvailable: customerEditingAvailable(data),
    accommodationPricing: data.accommodationPricing ? { publishedTotalPaise: data.accommodationPricing.published.totalPaise, acceptedTotalPaise: data.accommodationPricing.accepted.totalPaise, retainedDifferencePaise: data.accommodationPricing.retainedDifferencePaise } : null,
    cancellationDeadline: data.editPolicy?.cancellationDeadline ?? null,
    cancellationStartTimes: data.cancellationStartTimes ?? [],
    leadGuest: data.leadGuest ? {
      name: data.leadGuest.name ?? "Guest",
      email: data.leadGuest.email ?? "",
      phone: data.leadGuest.phone ?? "",
    } : null,
    bookingContact: data.bookingContact ? {
      name: data.bookingContact.name ?? "",
      email: data.bookingContact.email ?? "",
      phone: data.bookingContact.phone ?? "",
    } : null,
    billing: billing && billingAddress && typeof billing.legalName === "string" && typeof billing.gstin === "string" ? {
      legalName: billing.legalName,
      gstin: billing.gstin,
      address: {
        line1: typeof billingAddress.line1 === "string" ? billingAddress.line1 : "",
        city: typeof billingAddress.city === "string" ? billingAddress.city : "",
        state: typeof billingAddress.state === "string" ? billingAddress.state : "",
        postalCode: typeof billingAddress.postalCode === "string" ? billingAddress.postalCode : "",
      },
    } : null,
    amenitySnapshot: savedAmenitySnapshot(data.amenitySnapshot),
    specialRequest: data.specialRequest ?? null,
    travelerPreferences: data.travelerPreferences ?? [],
    customizations: data.customizations ?? [],
    stayPaymentReceipts: data.stayPaymentReceipts ?? [],
    paymentSummary: paymentSummary(data),
    supplementalPayments: supplementalFinancials(data.customizations ?? [], data.stayPaymentReceipts),
    stayRevision: data.stayRevision ?? 0,
    preCheckin: data.preCheckin ?? emptyPreCheckin(),
    guestNames: data.leadGuest?.adultGuestNames ?? [data.leadGuest?.name ?? "Guest"],
    occupants: Array.isArray(data.occupants) ? data.occupants.flatMap((o: Record<string, unknown>) => typeof o.name === "string" && ["adult", "child", "infant"].includes(String(o.ageGroup)) ? [{ name: o.name, ageGroup: String(o.ageGroup) }] : []) : [],
    registrationIncomplete: data.registrationIncomplete === true,
    recordedArrivalAt: data.recordedArrivalAt || null,
    actualCheckInAt: data.actualCheckInAt?.toDate?.().toISOString() || null,
    actualCheckOutAt: data.actualCheckOutAt?.toDate?.().toISOString() || null,
    extrasTotalPaise: data.extrasTotalPaise ?? 0,
    customizationCreditPaise: data.customizationCreditPaise ?? 0,
    billingNetPaise: data.billingNetPaise ?? 0,
    ...stayFinancials(data),
    subtotalPaise: data.subtotalPaise ?? 0,
    taxPaise: data.taxPaise ?? 0,
    customerFeePaise: data.customerFeePaise ?? 0,
    totalPaise: data.totalPaise ?? 0,
    payableNowPaise: data.payableNowPaise ?? 0,
    paidPaise: data.paidPaise ?? 0,
    currency: data.currency ?? "INR",
    bookingMode: data.bookingMode ?? "overnight",
    pricingModel: data.pricingModel ?? "nightly",
    timezone: data.timezone ?? "Asia/Kolkata",
    startAt: data.startAt ?? null,
    endAt: data.endAt ?? null,
    durationMinutes: data.durationMinutes ?? null,
    billedHours: data.billedHours ?? 0,
    balanceDuePaise: stayFinancials(data).balanceDuePaise,
    refundDuePaise: data.refundDuePaise ?? 0,
    refundedPaise: data.refundedPaise ?? 0,
    bookingStatus: canonicalStatus(data.bookingStatus ?? "pending_payment"),
    allowedActions: data.bookingStatus === "confirmed" ? ["checked_in", ...(data.startAt && Date.parse(data.startAt) <= Date.now() ? ["no_show"] : ["cancel"])] : data.bookingStatus === "checked_in" ? ["checked_out"] : data.bookingStatus === "pending_payment" ? ["pay", "cancel"] : [],
    overdue: data.bookingStatus === "checked_in" && Boolean(data.endAt && Date.parse(data.endAt) < Date.now()),
    paymentStatus: data.paymentStatus ?? "pending",
    paymentMethod: data.paymentMethod ?? null,
    cancellationPolicy: data.cancellationPolicy ?? null,
    razorpayOrderId: data.razorpayOrderId ?? null,
    razorpayPaymentId: data.razorpayPaymentId ?? null,
    expiresAt: asIso(data.expiresAt),
    createdAt: asIso(data.createdAt),
    updatedAt: asIso(data.updatedAt),
  };
}

export async function serializeBookingWithResolvedMedia(id: string, data: FirebaseFirestore.DocumentData) {
  let imageUrl: string | null = null;
  const mediaIds = [data.propertyCoverMediaId].filter((value): value is string => typeof value === "string" && Boolean(value));
  const property = typeof data.propertyId === "string" ? await adminDb.collection("properties").doc(data.propertyId).get() : null;
  const propertyData = property?.data() ?? {};
  const currentCoverId = propertyData.coverMediaId;
  if (typeof currentCoverId === "string" && !mediaIds.includes(currentCoverId)) mediaIds.push(currentCoverId);
  for (const mediaId of mediaIds) {
    const media = await adminDb.collection("mediaAssets").doc(mediaId).get(); const raw = media.data();
    if (!raw || raw.propertyId !== data.propertyId) continue;
    const resolved = await resolvePublicImage(media.id, raw, typeof raw.altText === "string" ? raw.altText : "");
    if (resolved) { imageUrl = resolved.imageUrl; break; }
  }
  const address = propertyData.address && typeof propertyData.address === "object" ? propertyData.address as Record<string, unknown> : {};
  const addressParts = [address.line1, address.line2, address.landmark, address.locality, address.city, address.state, address.postalCode, address.countryCode]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  const snapshot = savedAmenitySnapshot(data.amenitySnapshot);
  // Legacy bookings predate the snapshot. Resolve the room only for those
  // records; this is intentionally a fallback, never a replacement for a
  // booked snapshot.
  if (!snapshot) {
    const room = typeof data.roomType?.id === "string" ? await adminDb.collection("roomTypes").doc(data.roomType.id).get() : null;
    const legacy = await amenitySnapshotFor(propertyData, room?.data() ?? {}, { breakfastIncluded: data.breakfastIncluded === true }, (ref) => ref.get());
    return {
      ...serializeBooking(id, {
        ...data,
        amenitySnapshot: legacy,
        propertyCity: data.propertyCity ?? address.city ?? null,
        propertyState: data.propertyState ?? address.state ?? null,
        propertyAddress: data.propertyAddress ?? (addressParts.join(", ") || null),
        propertyPublicPhone: data.propertyPublicPhone ?? (typeof propertyData.publicPhone === "string" ? propertyData.publicPhone : null),
        propertyPublicEmail: data.propertyPublicEmail ?? (typeof propertyData.publicEmail === "string" ? propertyData.publicEmail : null),
        propertyCoverImageUrl: imageUrl,
      }),
      amenitySource: "legacy_fallback",
      propertyCoverImageUrl: imageUrl,
    };
  }
  return {
    ...serializeBooking(id, {
      ...data,
      amenitySnapshot: snapshot,
      propertyCity: data.propertyCity ?? address.city ?? null,
      propertyState: data.propertyState ?? address.state ?? null,
      propertyAddress: data.propertyAddress ?? (addressParts.join(", ") || null),
      propertyPublicPhone: data.propertyPublicPhone ?? (typeof propertyData.publicPhone === "string" ? propertyData.publicPhone : null),
      propertyPublicEmail: data.propertyPublicEmail ?? (typeof propertyData.publicEmail === "string" ? propertyData.publicEmail : null),
      propertyCoverImageUrl: imageUrl,
    }),
    // A booking detail must not present an unrelated hotel image when this
    // property has no public cover media.
    propertyCoverImageUrl: imageUrl,
  };
}

/** Customer-safe booking lookup for itinerary pages and private API responses. */
export async function bookingForGuest(uid: string, bookingId: string) {
  const snap = await adminDb.collection("bookings").doc(bookingId).get();
  if (!snap.exists || !customerOwnsBooking(snap.data(), uid)) throw new Error("BOOKING_NOT_FOUND");
  const data = snap.data()!;
  const [media, online, propertyPayments] = await Promise.allSettled([
    serializeBookingWithResolvedMedia(snap.id, data),
    adminDb.collection("paymentAttempts").where("bookingId", "==", bookingId).get(),
    adminDb.collection("propertyPayments").where("bookingId", "==", bookingId).get(),
  ]);
  // Missing or unavailable optional media must not hide the saved reservation.
  const serialized = media.status === "fulfilled" ? media.value : { ...serializeBooking(snap.id, { ...data, propertyCoverImageUrl: null, customizations: [], stayPaymentReceipts: [] }), paymentSummary: paymentSummary(data) };
  const { razorpayOrderId: _orderId, razorpayPaymentId: _paymentId, ...booking } = serialized;
  const records = [online, propertyPayments].flatMap(result => result.status === "fulfilled" ? result.value.docs.map(doc => doc.data()) : []);
  return { ...booking, ...guestReservationDetails(data, records) };
}

/** Resolves booking covers with two getAll calls, independent of page size. */
export async function serializeBookingsWithResolvedMedia(rows: FirebaseFirestore.QueryDocumentSnapshot[]) {
  const propertyIds = [...new Set(rows.map((row) => row.data().propertyId).filter((id): id is string => typeof id === "string" && Boolean(id)))];
  const properties = propertyIds.length ? await adminDb.getAll(...propertyIds.map((id) => adminDb.collection("properties").doc(id))) : [];
  const propertyById = new Map(properties.map((doc) => [doc.id, doc.data() ?? {}]));
  const mediaIds = [...new Set(rows.flatMap((row) => {
    const data = row.data();
    const current = propertyById.get(data.propertyId)?.coverMediaId;
    return [data.propertyCoverMediaId, current].filter((id): id is string => typeof id === "string" && Boolean(id));
  }))];
  const media = mediaIds.length ? await adminDb.getAll(...mediaIds.map((id) => adminDb.collection("mediaAssets").doc(id))) : [];
  const mediaById = new Map(media.map((doc) => [doc.id, doc]));
  return Promise.all(rows.map(async (row) => {
    const data = row.data();
    const ids = [propertyById.get(data.propertyId)?.coverMediaId, data.propertyCoverMediaId].filter((id): id is string => typeof id === "string");
    let imageUrl: string | null = null;
    for (const id of ids) {
      const asset = mediaById.get(id); const raw = asset?.data();
      if (!asset || !raw || raw.propertyId !== data.propertyId) continue;
      const resolved = await resolvePublicImage(asset.id, raw, typeof raw.altText === "string" ? raw.altText : "");
      if (resolved) { imageUrl = resolved.imageUrl; break; }
    }
    return { ...serializeBooking(row.id, { ...data, propertyCoverImageUrl: imageUrl }), propertyCoverImageUrl: imageUrl ?? "/balmoral_hotel.png" };
  }));
}

/** Canonical lifecycle actions are checked again inside the transaction. */
export async function transitionBooking(bookingId: string, actorId: string, next: "checked_in" | "checked_out", options: { expectedEligibilityVersion?: string; idempotencyKey?: string } = {}) {
  options = z.object({ expectedEligibilityVersion: z.string().min(1).max(256).optional(), idempotencyKey: z.string().min(1).max(180).optional() }).strict().parse(options);
  await todayTransaction(async (tx, markTodayChanged) => {
    const ref = adminDb.collection("bookings").doc(bookingId);
    const snap = await tx.get(ref);
    const data = snap.data();
    markTodayChanged(data?.propertyId);
    if (!data) throw new Error("BOOKING_NOT_FOUND");
    const membership = await tx.get(adminDb.collection("propertyMemberships").doc(`${data.propertyId}_${actorId}`));
    if (membership.data()?.status !== "active") throw new Error("FORBIDDEN");
    const access = await propertyAccess(actorId, data.propertyId, "reservation.operate", tx);
    const restriction = await operationalRestriction(access, data.propertyId, "reservation.operate", tx);
    if (restriction) throw new ApiException(restriction.code, 403, restriction.message);
    const receiptRef = options.idempotencyKey ? ref.collection("lifecycleReceipts").doc(createHash("sha256").update(`${actorId}\0${options.idempotencyKey}`).digest("hex")) : null;
    const receipt = receiptRef ? await tx.get(receiptRef) : null;
    if (receipt?.exists) {
      if (receipt.get("action") !== next) throw new ApiException("IDEMPOTENCY_CONFLICT", 409, "This request key was used for a different lifecycle action.");
      return;
    }
    const facts = await loadEligibilityFacts(bookingId, data, access.property, tx);
    const eligibility = reservationEligibility(data, access.permissions, reservationFeatures(), Date.now(), facts)[next];
    enforceEligibility(eligibility, options.expectedEligibilityVersion);
    if (next === "checked_out" && facts.policies?.requireSettledBalance) {
      const { readBillingSources, requireReconciled } = await import("@/lib/partner/billing/service");
      requireReconciled(data, await readBillingSources(tx, bookingId));
    }
    const saveCheckoutProof = next === "checked_out" ? await prepareCheckoutProof(tx, bookingId, data, actorId) : null;
    if (next === "checked_out" && data.physicalUnitId) {
      const unitRef = adminDb.collection("physicalUnits").doc(data.physicalUnitId);
      const unit = await tx.get(unitRef);
      if (unit.get("propertyId") === data.propertyId) {
        tx.update(unitRef, { housekeepingStatus: "dirty", housekeepingNote: "Guest checked out", housekeepingUpdatedAt: FieldValue.serverTimestamp(), housekeepingUpdatedBy: actorId, revision: FieldValue.increment(1) });
        tx.create(unitRef.collection("events").doc(receiptRef?.id || randomUUID()), { type: "housekeeping", status: "dirty", bookingId, actorId, createdAt: FieldValue.serverTimestamp() });
      }
    }
    saveCheckoutProof?.();
    if (receiptRef) tx.create(receiptRef, { action: next, actorId, createdAt: FieldValue.serverTimestamp() });
    tx.update(ref, { ...(data.activeAmendmentId ? { amendmentExpiresAt: Timestamp.now() } : {}), reservationRevision: (data.reservationRevision ?? 0) + 1, stayRevision: (data.stayRevision ?? 0) + 1, bookingStatus: next, [next === "checked_in" ? "actualCheckInAt" : "actualCheckOutAt"]: next === "checked_in" && data.reservationPurpose === "walk_in" && data.recordedArrivalAt ? Timestamp.fromDate(new Date(data.recordedArrivalAt)) : FieldValue.serverTimestamp(), ...(next === "checked_in" ? { checkInRecordedAt: FieldValue.serverTimestamp() } : {}), updatedAt: FieldValue.serverTimestamp(), updatedBy: actorId });
    tx.create(ref.collection("events").doc(receiptRef?.id || randomUUID()), { from: canonicalStatus(data.bookingStatus), to: next, actorId, createdAt: FieldValue.serverTimestamp() });
    enqueueBookingNotification(tx, bookingId, data.propertyId, data.guestId, next);
  });
}

export const manualReservationInput = bookingInput.omit({ propertySlug: true }).extend({
  reservationPurpose: z.enum(["reservation", "walk_in"]).optional(),
  recordedArrivalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  accompanyingGuests: z.array(z.object({ name: z.string().trim().min(2).max(120), ageGroup: z.enum(["adult", "child", "infant"]) }).strict()).max(31).optional(),
  bookingContact: z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().or(z.literal("")), phone: z.string().max(25) }).strict().optional(),
  initialCollectionPaise: z.number().int().safe().nonnegative().optional(),
  physicalUnitId: z.string().min(1).max(180).refine(v => !v.includes("/")).nullable().optional(),
  propertyId: z.string().min(1), guestName: z.string().trim().min(2).max(120),
  guestEmail: z.string().email().optional().or(z.literal("")), guestPhone: z.string().max(25).optional(),
  negotiatedSubtotalPaise: z.number().int().nonnegative().max(1000000000).optional(), negotiatedPriceReason: z.string().trim().min(3).max(500).optional(),
  expectedTotalPaise: z.number().int().nonnegative().optional(),
  expectedStartAt: z.iso.datetime().optional(),
  expectedEndAt: z.iso.datetime().optional(),
  expectedTimezone: z.string().max(100).optional(),
  collectionMethod: z.enum(["cash", "upi", "card_terminal"]).default("cash"), collectionReference: z.string().trim().max(180).default(""),
  paymentMethod: z.enum(["paid", "pay_at_property"]).default("pay_at_property"), specialRequest: z.string().max(1000).default(""),
});
export async function createManualReservation(uid: string, raw: unknown, key: string) {
  const input = manualReservationInput.parse(raw);
  const collecting = input.initialCollectionPaise === undefined ? input.paymentMethod === "paid" : input.initialCollectionPaise > 0;
  if (collecting && input.collectionMethod !== "cash" && !input.collectionReference) throw new Error("PAYMENT_REFERENCE_REQUIRED");
  if (input.customizationSelections.length) throw new Error("Add customizations through the customer checkout.");
  const membership = await adminDb.collection("propertyMemberships").doc(`${input.propertyId}_${uid}`).get();
  if (membership.data()?.status !== "active") throw new Error("FORBIDDEN");
  // Retain the fingerprint used by already-open manual-booking tabs before
  // property receipt metadata was introduced.
  const { collectionMethod, collectionReference, expectedTotalPaise, ...legacyInput } = input;
  void expectedTotalPaise;
  const fingerprintInput = collectionMethod === "cash" && !collectionReference ? legacyInput : { ...legacyInput, collectionMethod, collectionReference };
  const fingerprint = createHash("sha256").update(JSON.stringify(fingerprintInput)).digest("hex");
  const id = createHash("sha256").update(`manual\0${uid}\0${key}`).digest("hex");
  await operationalAccess(uid, input.propertyId, "reservation.create");
  if (input.negotiatedSubtotalPaise !== undefined) await operationalAccess(uid, input.propertyId, "rates.manage");
  if (collecting) { if (!reservationFeatures().payments) throw new Error("PAYMENTS_DISABLED"); await operationalAccess(uid, input.propertyId, "payment.collect"); }
  if (input.physicalUnitId) { if (!reservationFeatures().allocation) throw new Error("ALLOCATION_DISABLED"); await operationalAccess(uid, input.propertyId, "reservation.assign"); }
  const existing = await adminDb.collection("bookings").doc(id).get();
  if (existing.exists) {
    if (existing.data()?.requestFingerprint !== fingerprint) throw new Error("IDEMPOTENCY_CONFLICT");
    return { id, confirmationCode: String(existing.data()!.confirmationCode) };
  }
  const property = await adminDb.collection("properties").doc(input.propertyId).get();
  if (!property.exists) throw new Error("PROPERTY_NOT_AVAILABLE");
  await operationalAccess(uid, input.propertyId, "reservation.create");
  let quoteData: Awaited<ReturnType<typeof buildQuote>>;
  try { quoteData = await buildQuote(bookingInput.parse({ ...input, propertySlug: property.data()!.slug }), { property: 0, roomRate: 0, inventory: 0, policy: 0, total: 0 }, uid, input.reservationPurpose === "walk_in" ? { arrivalTime: input.recordedArrivalTime || "" } : undefined, input.negotiatedSubtotalPaise); }
  catch (error) {
    // A simultaneous retry can observe its first submission's allocation during quoting.
    const saved = await adminDb.collection("bookings").doc(id).get();
    if (saved.exists) { if (saved.get("requestFingerprint") !== fingerprint) throw new Error("IDEMPOTENCY_CONFLICT"); return { id, confirmationCode: String(saved.get("confirmationCode")) }; }
    throw error;
  }
  if ((input.expectedStartAt !== undefined && input.expectedStartAt !== quoteData.startAt) || (input.expectedEndAt !== undefined && input.expectedEndAt !== quoteData.endAt) || (input.expectedTimezone !== undefined && input.expectedTimezone !== quoteData.timezone)) throw new Error("QUOTE_CHANGED");
  if (input.negotiatedSubtotalPaise !== undefined && !input.negotiatedPriceReason) throw new Error("NEGOTIATED_PRICE_REASON_REQUIRED");
  const customerInput: CreateBookingInput = { ...input, propertySlug: property.data()!.slug, paymentMethod: "pay_at_property", leadEmail: input.guestEmail ?? "", leadPhone: input.guestPhone ?? "", adultGuestNames: [input.guestName, ...(input.accompanyingGuests || []).filter(g => g.ageGroup === "adult").map(g => g.name)], billing: null, termsAccepted: true };
  const occupants = [{ name: input.guestName, ageGroup: "adult" as const }, ...(input.accompanyingGuests || [])];
  for (const [group, count] of [["adult", input.adults], ["child", input.children], ["infant", input.infants]] as const) if (occupants.filter(o => o.ageGroup === group).length > count) throw new Error("GUEST_COUNT_MISMATCH");
  const { subtotalPaise, taxPaise } = quoteData;
  const totalPaise = subtotalPaise + taxPaise + quoteData.customerFeePaise;
  if (input.expectedTotalPaise !== undefined && input.expectedTotalPaise !== totalPaise) throw new Error("QUOTE_CHANGED");
  return holdInventoryAndCreateBooking(uid, customerInput, quoteData, id, fingerprint, { negotiatedPaise: input.negotiatedSubtotalPaise, totalPaise, subtotalPaise, taxPaise, customerFeePaise: quoteData.customerFeePaise, collectedPaise: initialCollection(input.initialCollectionPaise, input.paymentMethod === "paid", totalPaise), physicalUnitId: input.physicalUnitId, reason: input.negotiatedPriceReason ?? "Published rate", collectionMethod: input.collectionMethod, collectionReference: input.collectionReference, occupants, bookingContact: input.bookingContact, purpose: input.reservationPurpose, walkIn: input.reservationPurpose === "walk_in" ? { arrivalTime: input.recordedArrivalTime || "" } : undefined });
}

export async function quoteManualReservation(uid: string, raw: unknown) {
  const input = manualReservationInput.parse(raw);
  const access = await operationalAccess(uid, input.propertyId, "reservation.create");
  const p = await adminDb.collection("properties").doc(input.propertyId).get();
  if (!p.exists) throw new Error("PROPERTY_NOT_AVAILABLE");
  const r = await adminDb.collection("ratePlans").doc(input.ratePlanId).get();
  if (!r.exists || r.get("propertyId") !== input.propertyId) throw new Error("RATE_NOT_AVAILABLE");
  const effective = await withDatePrices(input.propertyId, r.id, r.data()!, input);
  const durationPrices = effective.datePrices[input.checkIn]?.durationPrices || r.get("durationPrices") || [];
  const requestedDurationPriced = input.bookingMode !== "hourly" || durationPrices.some((row: { hours: number }) => row.hours * 60 === input.durationMinutes);
  const previewInput = requestedDurationPriced ? input : { ...input, durationMinutes: durationPrices[0]?.hours * 60 };
  const result = await buildQuote(bookingInput.parse({ ...previewInput, propertySlug: p.get("slug") }), { property: 0, roomRate: 0, inventory: 0, policy: 0, total: 0 }, uid, input.reservationPurpose === "walk_in" ? { arrivalTime: input.recordedArrivalTime || "" } : undefined, input.negotiatedSubtotalPaise);
  const enabled = reservationFeatures();
  const roomCursor = z.object({ roomCursor: z.string().max(2048).optional() }).parse(raw).roomCursor;
  const canAssign = enabled.allocation && access.permissions.includes("reservation.assign");
  const roomOptions = canAssign && requestedDurationPriced ? await creationRooms(uid, result, input.reservationPurpose === "walk_in", roomCursor) : { rooms: [], nextCursor: null };
  return { ...result, durationPrices, requestedDurationPriced, roomOptions, creationFeatures: { assignment: canAssign, collection: enabled.payments && access.permissions.includes("payment.collect") } };
}
