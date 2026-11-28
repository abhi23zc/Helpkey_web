import type { Firestore, Transaction } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { policySchema, resolvePolicy } from "../finance-settings/domain";
import { countsTowardLimit, duesRestriction, type EnforcementBalance } from "./enforcement-domain";
import { iso } from "../accounting/domain";

export const enforcementCollection = "hotelDuesEnforcementV1";
/** Authoritative counter, updated with journal changes, never from dashboard projections. */
export async function prepareEnforcementUpdate(db: Firestore, tx: Transaction, propertyId: string, changes: { bookingId: string; confirmedAt: unknown; duesPaise: number; allowDecrease?: boolean }[]) {
  const ref = db.collection(enforcementCollection).doc(propertyId);
  const [stored, global, local] = await Promise.all([
    tx.get(ref), tx.get(db.collection("hotelFinanceSettingsV1").doc("global")),
    tx.get(db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`)),
  ]);
  const balance = stored.data() as EnforcementBalance | undefined;
  if (!balance) return () => {};
  if (new Set(changes.map(c => c.bookingId)).size !== changes.length) throw Error("DUPLICATE_ENFORCEMENT_BOOKING");
  const positions = await Promise.all(changes.map(c => tx.get(ref.collection("bookings").doc(c.bookingId))));
  let countedPaise = balance.countedPaise;
  const nextPositions = changes.map((change, index) => {
    if (!Number.isSafeInteger(change.duesPaise)) throw Error("INVALID_DUES_ENFORCEMENT_BALANCE");
    const previous = positions[index].get("countedPaise") ?? 0;
    const calculated = countsTowardLimit(iso(change.confirmedAt), balance.activatedAt) ? Math.max(0, change.duesPaise) : 0;
    const next = change.allowDecrease === false ? Math.max(previous, calculated) : calculated;
    countedPaise += next - previous;
    return next;
  });
  if (!Number.isSafeInteger(countedPaise) || countedPaise < 0) throw Error("INVALID_DUES_ENFORCEMENT_BALANCE");
  const policy = resolvePolicy(policySchema.parse(global.get("settings") ?? {}), policySchema.parse(local.get("settings") ?? {})).effective;
  const reached = policy.duesLimit?.type === "limited" && countedPaise >= policy.duesLimit.amountPaise;
  const limitReachedAt = reached ? balance.limitReachedAt ?? new Date().toISOString() : null;
  return () => {
    tx.set(ref, { countedPaise, limitReachedAt, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    changes.forEach((change, index) => tx.set(positions[index].ref, {
      bookingId: change.bookingId,
      countedPaise: nextPositions[index],
    }));
  };
}
export async function enforceMarketplaceDues(db: Firestore, tx: Transaction, propertyId: string, paymentMode: string, policy: import("../finance-settings/domain").Policy) {
  const stored = await tx.get(db.collection(enforcementCollection).doc(propertyId));
  if (policy.duesEnforcementEnabled && !stored.exists) throw Error("INVALID_DUES_ENFORCEMENT_BALANCE");
  const restriction = duesRestriction(policy, stored.exists ? stored.data() as EnforcementBalance : null);
  if (!restriction.allowPrepaid) throw Error("HOTEL_DUES_MARKETPLACE_PAUSED");
  if (paymentMode !== "full" && !restriction.allowDeferred) throw Error("HOTEL_DUES_PAYMENT_RESTRICTED");
}
