import { approvedRule } from "./booking-tax";
import { taxRuleSchema } from "./taxes";
import { validateOfferingTax, validateRateTax } from "./booking-tax";
import { readOffering } from "../stay/catalog";
import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/admin/data";
import { propertyAccess } from "@/lib/partner/pms/access";
import { ApiException } from "@/lib/api/errors";
import { markAdminFinanceDirty } from "@/lib/admin-finances/projections";
import { backgroundMode } from "@/lib/background/config";
import { writeProjection } from "@/lib/background/enqueue";
import { applyChanges, canonical, policyErrors, policySchema, resolvePolicy, saveSchema, type Policy, type Workspace } from "./domain";
import { enforcementCollection } from "../dues/enforcement";
import type { EnforcementBalance } from "../dues/enforcement-domain";
import { invalidatePublic } from "../api/cache";

const collection = () => adminDb.collection("hotelFinanceSettingsV1");
const scopeRef = (propertyId: string | null) => collection().doc(propertyId ? `hotel_${propertyId}` : "global");
const readPolicy = (snap: FirebaseFirestore.DocumentSnapshot): Policy => policySchema.parse(snap.get("settings") ?? {});
const revision = (snap: FirebaseFirestore.DocumentSnapshot): number => snap.get("revision") ?? 0;
const conflict = () => new ApiException("FINANCE_REVISION_CONFLICT", 409, "Finance settings changed. Your draft is retained. Refresh and review the latest settings before saving again.");
const validate = (policy: Policy, scope = "Policy") => {
  const errors = policyErrors(policy);
  if (errors.length) throw new ApiException("INVALID_FINANCE_POLICY", 422, `${scope}: ${errors.join(" ")}`);
};
// Keep all finance authorization in one place for future granular permissions.
export async function authorizeFinanceAdmin(uid: string, tx?: FirebaseFirestore.Transaction) {
  try { await requireAdmin(uid); }
  catch (error) {
    if (error instanceof Error && error.message === "FORBIDDEN") throw new ApiException("FORBIDDEN", 403, "Active administrator access required.");
    throw error;
  }
  if (tx) {
    const user = (await tx.get(adminDb.collection("users").doc(uid))).data();
    if (!user?.roles?.includes("admin") || user.isActive === false || user.accountStatus !== "active") throw new ApiException("FORBIDDEN", 403, "Active administrator access required.");
  }
}
async function authorizeOwner(uid: string, propertyId: string, tx: FirebaseFirestore.Transaction) {
  const access = await propertyAccess(uid, propertyId, "property.manage", tx);
  if (access.role !== "owner") throw new ApiException("FORBIDDEN", 403, "Only the hotel owner can view commercial terms.");
}
function validId(id: string | null) {
  if (id !== null && (!id || id.includes("/") || id.length > 200)) throw new ApiException("NOT_FOUND", 404);
}
export async function readFinance(uid: string, propertyId: string | null, owner = false): Promise<Workspace> {
  validId(propertyId);
  return adminDb.runTransaction(async tx => {
    if (owner) {
      if (!propertyId) throw new ApiException("FORBIDDEN", 403);
      await authorizeOwner(uid, propertyId, tx);
    } else await authorizeFinanceAdmin(uid, tx);
    const property = propertyId ? await tx.get(adminDb.collection("properties").doc(propertyId)) : null;
    if (property && !property.exists) throw new ApiException("NOT_FOUND", 404);
    const globalSnap = await tx.get(scopeRef(null));
    const hotelSnap = propertyId ? await tx.get(scopeRef(propertyId)) : globalSnap;
    const invoice = propertyId ? (await tx.get(adminDb.collection("properties").doc(propertyId).collection("invoiceConfiguration").doc("current"))).get("settings") : null;
    const taxIdentity = propertyId ? { legalName: typeof invoice?.legalName === "string" ? invoice.legalName : null, registration: typeof invoice?.registration === "string" ? invoice.registration : null, gstin: typeof invoice?.gstin === "string" && invoice.gstin ? invoice.gstin : null } : undefined;
    const global = readPolicy(globalSnap), stored = readPolicy(hotelSnap);
    return { ...resolvePolicy(global, propertyId ? stored : { ...(global.taxTemplate ? { taxTemplate: global.taxTemplate } : {}) }), ...(taxIdentity ? { taxIdentity } : {}), timezone: typeof property?.get("timezone") === "string" ? property.get("timezone") : "Asia/Kolkata", stored, global, revision: revision(hotelSnap), globalRevision: revision(globalSnap), propertyId };
  });
}
export async function saveFinance(uid: string, propertyId: string | null, raw: unknown) {
  validId(propertyId);
  await authorizeFinanceAdmin(uid);
  const input = saveSchema.parse(raw);
  if (!propertyId && ["hotelGstEnabled", "duesEnforcementEnabled", "paymentPolicyEnabled", "settlementChargesEnabled", "statutoryRules"].some(key => key in input.changes))
    throw new ApiException("HOTEL_CONFIGURATION_REQUIRED", 422, "Activation and accountant-confirmed statutory treatment must be configured independently for each hotel.");
  const fingerprint = createHash("sha256").update(canonical(input)).digest("hex");
  const ref = scopeRef(propertyId);
  const receiptRef = ref.collection("requests").doc(`${uid}_${input.requestId}`);
  const saved = await adminDb.runTransaction(async tx => {
    await authorizeFinanceAdmin(uid, tx);
    if (propertyId && !(await tx.get(adminDb.collection("properties").doc(propertyId))).exists) throw new ApiException("NOT_FOUND", 404);
    const receipt = await tx.get(receiptRef);
    if (receipt.exists) {
      if (receipt.get("fingerprint") !== fingerprint) throw new ApiException("IDEMPOTENCY_CONFLICT", 409, "This save request was already used with different content. Refresh and review.");
      return receipt.get("result") as { revision: number; changed: boolean };
    }
    const previous = await tx.get(ref);
    const globalSnap = propertyId ? await tx.get(scopeRef(null)) : previous;
    if (revision(previous) !== input.expectedRevision || revision(globalSnap) !== input.expectedGlobalRevision) throw conflict();
    const before = readPolicy(previous), globalBefore = readPolicy(globalSnap);
    const after = applyChanges(before, input);
    if (propertyId) validate(resolvePolicy(globalBefore, after).effective);
    if (!propertyId) {
      validate(after);
      // Reading this query in the transaction also serializes global changes
      // against hotel override changes; no hotel values are copied or rewritten.
      const hotels = await tx.get(collection().where("scope", "==", "hotel"));
      for (const hotel of hotels.docs) validate(resolvePolicy(after, readPolicy(hotel)).effective, `Hotel ${hotel.get("propertyId")}`);
    }
    const changed = canonical(before) !== canonical(after);
    const result = { revision: revision(previous) + (changed ? 1 : 0), changed };
    if (changed) {
      const now = FieldValue.serverTimestamp();
      const actor = (await tx.get(adminDb.collection("users").doc(uid))).data();
      const activationTime = new Date().toISOString();
      const priorRule = taxRuleSchema.safeParse(previous.get("gstPreviousRule"));
      const activePriorRule = approvedRule(before, Date.parse(activationTime), priorRule.success ? priorRule.data : null);
      const gstPreviousRule =
        after.hotelGstEnabled && after.taxTemplate && Date.parse(after.taxTemplate.effectiveFrom) > Date.parse(activationTime)
          ? activePriorRule : null;
      const enforcementWrites: { ref: FirebaseFirestore.DocumentReference; value: EnforcementBalance }[] = [];
      if (propertyId) {
        const balanceRef = adminDb.collection(enforcementCollection).doc(propertyId);
        const balanceDoc = await tx.get(balanceRef);
        const existing = balanceDoc.data() as EnforcementBalance | undefined;
        const effective = resolvePolicy(globalBefore, after).effective;
        if (effective.hotelGstEnabled && effective.taxTemplate &&
            (!before.hotelGstEnabled || canonical(before.taxTemplate) !== canonical(after.taxTemplate))) {
          const rule = effective.taxTemplate;
          const property = adminDb.collection("properties").doc(propertyId);
          const [invoice, rates, offerings, overrides] = await Promise.all([
            tx.get(property.collection("invoiceConfiguration").doc("current")),
            tx.get(adminDb.collection("ratePlans").where("propertyId", "==", propertyId).where("status", "==", "active")),
            tx.get(property.collection("stayCustomizations")),
            tx.get(adminDb.collection("rateDatePrices").where("propertyId", "==", propertyId)),
          ]);
          const identity = invoice.get("settings");
          if (identity?.accountantConfirmed !== true || identity.registration !== rule.registrationTreatment)
            throw new ApiException("GST_IDENTITY_REQUIRED", 422, "Complete matching, accountant-confirmed Invoice settings before activating GST.");
          for (const rate of rates.docs) {
            try {
              validateRateTax(rule, rate.data());
              if (rate.get("datePricingEnabled")) for (const entry of overrides.docs) {
                if (entry.get("ratePlanId") !== rate.id) continue;
                const price = rate.get("bookingMode") === "hourly" ? entry.get("durationPrices") : entry.get("basePricePaise");
                if (price === undefined) continue;
                validateRateTax(rule, { ...rate.data(), ...(rate.get("bookingMode") === "hourly" ? { durationPrices: price } : { basePricePaise: price }) });
              }
            }
            catch (error) {
              const name = rate.get("name") ?? rate.id;
              const message = error instanceof Error && error.message === "ROOM_GST_CATEGORY_REQUIRES_REVIEW"
                ? `Set exactly one room GST category for the ${rate.get("bookingMode") === "hourly" ? "hourly" : "overnight"} stay type used by rate ${name}.`
                : `Review the approved GST bands and price treatment for rate ${name}.`;
              throw new ApiException("GST_CATALOG_REVIEW_REQUIRED", 422, message);
            }
          }
          for (const item of offerings.docs) {
            const offering = readOffering(item.id, item.data());
            if (!offering) {
              if (item.get("status") === "active") throw new ApiException("GST_CATALOG_REVIEW_REQUIRED", 422, `Review the catalog details for active add-on ${item.get("name") ?? item.id}.`);
              continue;
            }
            try { validateOfferingTax(rule, offering); }
            catch { throw new ApiException("GST_CATALOG_REVIEW_REQUIRED", 422, `Review the GST category, price treatment and bands for add-on ${offering.name}.`); }
          }
        }
        if (existing || effective.duesEnforcementEnabled) {
          const countedPaise = existing?.countedPaise ?? 0;
          const reached = effective.duesLimit?.type === "limited" && countedPaise >= effective.duesLimit.amountPaise;
          enforcementWrites.push({ ref: balanceRef, value: {
            activatedAt: existing?.activatedAt ?? activationTime, countedPaise,
            limitReachedAt: reached ? existing?.limitReachedAt ?? activationTime : null,
          } });
        }
      } else if (canonical(before.duesLimit) !== canonical(after.duesLimit)) {
        const balances = await tx.get(adminDb.collection(enforcementCollection));
        const hotels = await Promise.all(balances.docs.map(b => tx.get(scopeRef(b.id))));
        balances.docs.forEach((b, i) => {
          const balance = b.data() as EnforcementBalance;
          const effective = resolvePolicy(after, readPolicy(hotels[i])).effective;
          const reached = effective.duesLimit?.type === "limited" && balance.countedPaise >= effective.duesLimit.amountPaise;
          const limitReachedAt = reached ? balance.limitReachedAt ?? activationTime : null;
          if (limitReachedAt !== balance.limitReachedAt)
            enforcementWrites.push({ ref: b.ref, value: { ...balance, limitReachedAt } });
        });
      }
      if (after.taxTemplate && canonical(before.taxTemplate) !== canonical(after.taxTemplate)) {
        const versionRef = ref.collection("taxVersions").doc(encodeURIComponent(after.taxTemplate.version));
        const existing = await tx.get(versionRef);
        if (existing.exists) throw new ApiException("TAX_VERSION_IMMUTABLE", 409, "This approved tax version already exists. Save changes under a new version.");
        tx.create(versionRef, { rule: after.taxTemplate, actorId: uid, recordedAt: now, reason: input.reason });
      }
      for (const write of enforcementWrites) tx.set(write.ref, write.value, { merge: true });
      tx.set(ref, { scope: propertyId ? "hotel" : "global", propertyId, settings: after, ...(propertyId && (gstPreviousRule || previous.get("gstPreviousRule")) ? { gstPreviousRule } : {}), revision: result.revision, updatedAt: now, updatedBy: uid });
      tx.create(ref.collection("history").doc(String(result.revision)), {
        revision: result.revision, globalRevision: propertyId ? revision(globalSnap) : result.revision,
        actorId: uid, actorName: actor?.fullName || uid, createdAt: now,
        scope: propertyId ? "hotel" : "global", propertyId, before, after,
        effectiveBefore: resolvePolicy(globalBefore, propertyId ? before : {}).effective,
        effectiveAfter: resolvePolicy(propertyId ? globalBefore : after, propertyId ? after : {}).effective,
        reason: input.reason,
      });
      if (propertyId) {
        markAdminFinanceDirty(adminDb, tx, propertyId);
        if (backgroundMode() !== "legacy") {
          writeProjection(adminDb, tx, "admin_finance", propertyId);
        }
      }
    }
    tx.create(receiptRef, { fingerprint, result, createdAt: FieldValue.serverTimestamp() });
    return result;
  });
  if (saved.changed) await invalidatePublic("home", "search:*", "property:*", "bookable:*");
  return saved;
}
export async function financeHistory(uid: string, propertyId: string | null, cursor?: string | null) {
  validId(propertyId);
  await authorizeFinanceAdmin(uid);
  if (cursor && !/^\d+$/.test(cursor)) throw new ApiException("VALIDATION_ERROR", 422, "Invalid history cursor.");
  let query = scopeRef(propertyId).collection("history").orderBy("revision", "desc").limit(20);
  if (cursor) query = query.startAfter(Number(cursor));
  const snap = await query.get();
  return { events: snap.docs.map(d => ({ ...d.data(), createdAt: d.get("createdAt")?.toDate().toISOString() ?? null })), nextCursor: snap.size === 20 ? String(snap.docs.at(-1)!.get("revision")) : null };
}
