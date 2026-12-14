import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { canonical } from "@/lib/finance-settings/domain";
import { resolveStoredFinance } from "@/lib/finance-settings/property-policy";
import { ApiException } from "@/lib/api/errors";
import { propertyAccess } from "@/lib/partner/pms/access";

export type SetupReviewKind = "gst" | "terms" | "payout" | "reports" | "extras";
export const setupReviewKinds: SetupReviewKind[] = ["gst", "terms", "payout", "reports", "extras"];
const hash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");

/** Read the exact effective policy inside the activation/acknowledgement transaction. */
export async function financeReviewState(propertyId: string, property: FirebaseFirestore.DocumentData, tx: FirebaseFirestore.Transaction) {
  const [global, local, reviews, bank] = await Promise.all([
    tx.get(adminDb.collection("hotelFinanceSettingsV1").doc("global")),
    tx.get(adminDb.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`)),
    tx.get(adminDb.collection("ownerSetupReviewsV1").doc(propertyId)),
    tx.get(adminDb.collection("hotelPrivateBanksV1").doc(propertyId)),
  ]);
  const finance = await resolveStoredFinance(adminDb, propertyId, property, global, local, tx);
  const effective = finance.effective;
  const bankAvailable = bank.exists && bank.get("ownerId") === (property.ownerId || property.partnerId);
  const fingerprints = {
    payout: hash({ bankVersion: bankAvailable ? bank.get("version") ?? 0 : null, owner: property.ownerId || property.partnerId || null, payoutCycle: effective.payoutCycle ?? null, payoutWeekday: effective.payoutWeekday ?? null, payoutDelayDays: effective.payoutDelayDays ?? null, minimumPayoutPaise: effective.minimumPayoutPaise ?? null }),
    reports: hash({ guide: "finance-reports-v1" }),
    extras: hash({ guide: "stay-customizations-v1" }),
    gst: hash({ enabled: effective.hotelGstEnabled ?? null, tax: effective.taxTemplate ?? null, review: finance.gstReview ?? null, seller: finance.context.seller ?? null }),
    terms: hash({ commissionEnabled: effective.commissionEnabled ?? null, commissionBasisPoints: effective.commissionBasisPoints ?? null, commissionBasis: effective.commissionBasis ?? null, eligibleExtraCategories: effective.eligibleExtraCategories ?? null, marketplaceCommission: effective.marketplaceCommission ?? null, directCommission: effective.directCommission ?? null, walkInCommission: effective.walkInCommission ?? null, guestPaymentOptions: effective.guestPaymentOptions ?? null, paymentPolicyEnabled: effective.paymentPolicyEnabled ?? null, advance: effective.advance ?? null, payoutCycle: effective.payoutCycle ?? null, payoutWeekday: effective.payoutWeekday ?? null, payoutDelayDays: effective.payoutDelayDays ?? null, minimumPayoutPaise: effective.minimumPayoutPaise ?? null, settlementChargesEnabled: effective.settlementChargesEnabled ?? null, settlementCharges: effective.settlementCharges ?? null, statutoryRules: effective.statutoryRules ?? null, duesLimit: effective.duesLimit ?? null, duesGraceDays: effective.duesGraceDays ?? null, duesWarningPaise: effective.duesWarningPaise ?? null, duesEnforcementEnabled: effective.duesEnforcementEnabled ?? null }),
  };
  return Object.fromEntries(setupReviewKinds.map(kind => [kind, { fingerprint: fingerprints[kind], reviewed: reviews.get(`${kind}.fingerprint`) === fingerprints[kind], reviewedAt: reviews.get(`${kind}.at`)?.toDate?.()?.toISOString() ?? null, available: kind !== "payout" || !!bankAvailable }])) as Record<SetupReviewKind, { fingerprint: string; reviewed: boolean; reviewedAt: string | null; available: boolean }>;
}

export async function ownerSetupReviews(uid: string, propertyId: string, input?: { kind: SetupReviewKind; fingerprint: string }) {
  return adminDb.runTransaction(async tx => {
    const access = await propertyAccess(uid, propertyId, "property.manage", tx);
    if (access.role !== "owner") throw new ApiException("FORBIDDEN", 403, "Only the hotel owner can review these settings.");
    const state = await financeReviewState(propertyId, access.property, tx);
    if (input) {
      if (!state[input.kind].available) throw new ApiException("SETUP_REVIEW_UNAVAILABLE", 409, "Add bank details before confirming this review.");
      if (state[input.kind].fingerprint !== input.fingerprint) throw new ApiException("SETUP_REVIEW_CHANGED", 409, "Settings changed. Please review the latest information before confirming.");
      tx.set(adminDb.collection("ownerSetupReviewsV1").doc(propertyId), { [input.kind]: { fingerprint: input.fingerprint, by: uid, at: FieldValue.serverTimestamp() } }, { merge: true });
      state[input.kind] = { ...state[input.kind], reviewed: true, reviewedAt: new Date().toISOString() };
    }
    return state;
  });
}
