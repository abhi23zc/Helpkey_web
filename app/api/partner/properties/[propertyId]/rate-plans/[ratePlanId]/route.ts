import { roomGstPriceTreatment, validateRoomRatePolicy } from "@/lib/finance-settings/booking-tax";
import { bookingFinancePolicy } from "@/lib/finance-settings/booking-policy";
import { paymentPlanError, validateRateAdvance } from "@/lib/finance-settings/payments";
import { rateOwnerError } from "@/lib/partner/rate-owner-error";
import { eligiblePricing, startingPrice } from "@/lib/booking/duration-pricing";
import { withApiHandler } from "@/lib/api/handler";
import { FieldValue } from "firebase-admin/firestore";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { propertyOwner, ratePlanPatchSchema } from "@/lib/partner/service";
import { enqueueProjection } from "@/lib/projections";
import { invalidatePublic } from "@/lib/api/cache";

const rawPATCH = async function PATCH(
  request: Request,
  { params }: { params: Promise<{ propertyId: string; ratePlanId: string }> },
) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const { propertyId, ratePlanId } = await params;
    await propertyOwner(user.uid, propertyId);
    const input = ratePlanPatchSchema.parse(await request.json());

    const ref = adminDb.collection("ratePlans").doc(ratePlanId);
    const { data, patch, merged, stayRules } = await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const data = snap.data();
      if (!snap.exists || data?.propertyId !== propertyId) throw new Error("RATE_PLAN_NOT_FOUND");

      if (data?.status === "archived") throw new Error("RATE_PLAN_ARCHIVED");
      if (input.bookingMode && input.bookingMode !== (data.bookingMode ?? "overnight")) throw new Error("STAY_TYPE_FIXED");
      const merged = { ...data, ...input };
      const { effective, previousGst } = await bookingFinancePolicy(propertyId, tx);
      if (merged.status === "active") {
        validateRoomRatePolicy(effective, previousGst, merged);
        if (effective.hotelGstEnabled && data.datePricingEnabled &&
            (roomGstPriceTreatment(merged) !== roomGstPriceTreatment(data) || data.status !== "active")) {
          const overrides = await tx.get(adminDb.collection("rateDatePrices")
            .where("propertyId", "==", propertyId).where("ratePlanId", "==", ratePlanId));
          for (const entry of overrides.docs) {
            const price = merged.bookingMode === "hourly" ? entry.get("durationPrices") : entry.get("basePricePaise");
            if (price !== undefined) {
              validateRoomRatePolicy(effective, previousGst, {
                ...merged,
                ...(merged.bookingMode === "hourly" ? { durationPrices: price } : { basePricePaise: price }),
              });
            }
          }
        }
      }
      if (merged.status === "active" && paymentPlanError(effective, merged.paymentMode ?? "full")) throw new Error("HOTEL_PAYMENT_OPTION_NOT_AVAILABLE");
      validateRateAdvance(effective, merged.paymentMode ?? "full", input.depositBasisPoints);
      if (!eligiblePricing(merged)) throw new Error("Enter hourly duration prices before saving this rate.");
      if (input.cancellationPolicyId) {
        const policy = await tx.get(adminDb.collection("cancellationPolicies").doc(input.cancellationPolicyId));
        if (policy.get("status") !== "active" || policy.get("propertyId") !== propertyId) throw new Error("INVALID_POLICY");
      }

      const stayRules = {
        ...(data?.stayRules ?? {}),
        ...Object.fromEntries(["minimumDurationMinutes", "maximumDurationMinutes", "minimumAdvanceMinutes", "maximumAdvanceDays"].flatMap((key) => { const value = input[key as keyof typeof input]; return value === undefined ? [] : [[key, value]]; })),
        ...(input.minimumNights === undefined ? {} : { minimumNights: input.minimumNights }),
        ...(input.maximumNights === undefined ? {} : { maximumNights: input.maximumNights }),
      };
      if (stayRules.maximumNights && stayRules.minimumNights > stayRules.maximumNights) throw new Error("MAXIMUM_NIGHTS_TOO_LOW");
      const minimumDuration = Number(stayRules.minimumDurationMinutes ?? 15), maximumDuration = Number(stayRules.maximumDurationMinutes ?? 1440);
      if (minimumDuration > maximumDuration) throw new Error("MAXIMUM_DURATION_TOO_LOW");
      if (merged.arrivalWindow && merged.arrivalWindow.start > merged.arrivalWindow.end) throw new Error("INVALID_ARRIVAL_WINDOW");
      const patch = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "code" && key !== "minimumNights" && key !== "maximumNights"));
      if (merged.paymentMode === "deposit" && effective.advance?.type === "percentage") patch.depositBasisPoints = effective.advance.basisPoints;
      tx.update(ref, { ...patch, basePricePaise: startingPrice(merged), stayRules, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
      enqueueProjection(tx, "property_search", propertyId, 1, { components: ["pricing"] });
      return { data, patch, merged, stayRules };
    });
    const { gstClassification: _legacyClassification, taxBasisPoints: _legacyTax, ...publicData } = data;
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");

    return Response.json({
      ok: true,
      ratePlan: {
        id: ratePlanId,
        ...publicData,
        ...patch,
        name: input.name ?? data?.name,
        code: data?.code,
        basePricePaise: startingPrice(merged),
        roomTypeId: data?.roomTypeId,
        cancellationPolicyId: input.cancellationPolicyId ?? data?.cancellationPolicyId,
        paymentMode: input.paymentMode ?? data?.paymentMode ?? "full",
        gstPriceTreatment: roomGstPriceTreatment(merged),
        customerFeePaise: input.customerFeePaise ?? data?.customerFeePaise ?? 0,
        depositBasisPoints: patch.depositBasisPoints ?? data?.depositBasisPoints ?? 2500,
        minimumNights: stayRules.minimumNights ?? 1,
        maximumNights: stayRules.maximumNights ?? null,
        status: input.status ?? data?.status ?? "active",
      },
    });
  } catch (error) {
    return Response.json({ error: rateOwnerError(error) }, { status: 422 });
  }
}

export const PATCH = withApiHandler(rawPATCH, { route: "/api/partner/properties/[propertyId]/rate-plans/[ratePlanId]", auth: "strict", requireAuth: true, cache: "private" });

const rawDELETE = async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ propertyId: string; ratePlanId: string }> },
) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const { propertyId, ratePlanId } = await params;
    await propertyOwner(user.uid, propertyId);

    const ref = adminDb.collection("ratePlans").doc(ratePlanId);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.propertyId !== propertyId) throw new Error("RATE_PLAN_NOT_FOUND");

    const batch = adminDb.batch();
    batch.update(ref, { status: "archived", updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
    enqueueProjection(batch, "property_search", propertyId, 1, { components: ["pricing"] });
    await batch.commit();
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");

    return Response.json({ ok: true, ratePlanId });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to delete rate plan." }, { status: 422 });
  }
}

export const DELETE = withApiHandler(rawDELETE, { route: "/api/partner/properties/[propertyId]/rate-plans/[ratePlanId]", auth: "strict", requireAuth: true, cache: "private" });
