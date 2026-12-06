import { approvedRule } from "./booking-tax";
import { calculateHotelTax, taxRuleSchema } from "./taxes";
import { roomGstPriceTreatment, validateOfferingTax, validateRateTax } from "./booking-tax";
import { calculateSettlementCharges, roundedRatio } from "./calculations";
import { z } from "zod";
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
import { applyChanges, canonical, commercialFields, policyErrors, policySchema, resolvePolicy, saveSchema, type CommercialSection, type Policy, type Workspace } from "./domain";
import { enforcementCollection } from "../dues/enforcement";
import type { EnforcementBalance } from "../dues/enforcement-domain";
import { invalidatePublic } from "../api/cache";
import { financeContext } from "./property-policy";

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
    const global = readPolicy(globalSnap), stored = readPolicy(hotelSnap);
    const context = financeContext(property?.data(), stored, invoice);
    const resolved = propertyId ? resolvePolicy(global, stored, context) : {
      ...resolvePolicy(global), effective: global, values: global,
    };
    if (owner) {
      delete stored.sellerTaxIdentity;
      delete resolved.values.sellerTaxIdentity;
      delete global.globalGstRules;
      delete resolved.values.globalGstRules;
    }
    const taxIdentity = !owner && context.seller ? context.seller : undefined;
    const localUpdatedAt = hotelSnap.get("updatedAt")?.toDate?.()?.toISOString();
    const globalUpdatedAt = globalSnap.get("updatedAt")?.toDate?.()?.toISOString();
    const commercialTerms = Object.fromEntries(Object.entries(commercialFields).map(([section, fields]) => {
      const useHotel = Boolean(propertyId) && fields.some(key => key !== "sellerTaxIdentity" && stored[key] !== undefined) &&
        !(section === "taxes" && resolved.followingGst);
      const date = (useHotel ? hotelSnap : globalSnap).get(`commercialPublishedAt.${section}`);
      return [section, { source: useHotel ? "hotel" : "global",
        ...(typeof date === "string" ? { publishedAt: date } : {}) }];
    })) as NonNullable<Workspace["commercialTerms"]>;
    return { ...resolved, ...(taxIdentity ? { taxIdentity } : {}), localUpdatedAt, globalUpdatedAt, commercialTerms, timezone: typeof property?.get("timezone") === "string" ? property.get("timezone") : "Asia/Kolkata", stored, global, revision: revision(hotelSnap), globalRevision: revision(globalSnap), propertyId };
  });
}
export async function saveFinance(uid: string, propertyId: string | null, raw: unknown) {
  validId(propertyId);
  await authorizeFinanceAdmin(uid);
  const input = saveSchema.parse(raw);
  if (!propertyId && ["hotelGstEnabled", "duesEnforcementEnabled", "paymentPolicyEnabled", "sellerTaxIdentity"].some(key => key in input.changes))
    throw new ApiException("HOTEL_CONFIGURATION_REQUIRED", 422, "These settings are configured for individual hotels.");
  if (propertyId && ("globalGstEnabled" in input.changes || "globalGstRules" in input.changes))
    throw new ApiException("VALIDATION_ERROR", 422, "Edit global GST from global Finance settings.");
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
    const publishedAt = new Date().toISOString();
    if (input.publishImmediately && after.taxTemplate && canonical(after.taxTemplate) !== canonical(before.taxTemplate)) {
      after.taxTemplate = { ...after.taxTemplate, effectiveFrom: publishedAt, effectiveUntil: null };
    }
    const publishedRules = [];
    for (const treatment of Object.keys(after.globalGstRules ?? {}) as Array<keyof NonNullable<Policy["globalGstRules"]>>) {
      const rule = after.globalGstRules![treatment]!;
      if (canonical(rule) === canonical(before.globalGstRules?.[treatment])) continue;
      const published = { ...rule, effectiveFrom: publishedAt, effectiveUntil: null };
      after.globalGstRules![treatment] = published;
      publishedRules.push(published);
    }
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
            (!before.hotelGstEnabled || canonical(before.taxTemplate) !== canonical(after.taxTemplate) ||
             canonical(before.sellerTaxIdentity) !== canonical(after.sellerTaxIdentity))) {
          const rule = effective.taxTemplate;
          const property = adminDb.collection("properties").doc(propertyId);
          const [invoice, rates, offerings, overrides] = await Promise.all([
            tx.get(property.collection("invoiceConfiguration").doc("current")),
            tx.get(adminDb.collection("ratePlans").where("propertyId", "==", propertyId).where("status", "==", "active")),
            tx.get(property.collection("stayCustomizations")),
            tx.get(adminDb.collection("rateDatePrices").where("propertyId", "==", propertyId)),
          ]);
          const identity = financeContext(undefined, after, invoice.get("settings")).seller;
          if (identity?.registration !== rule.registrationTreatment)
            throw new ApiException("GST_IDENTITY_REQUIRED", 422, "Verify matching seller registration in Finance settings before activating GST.");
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
            catch { throw new ApiException("GST_CATALOG_REVIEW_REQUIRED", 422, `The GST price ranges do not cover add-on ${offering.name}. Review the add-on's price and the approved GST ranges.`); }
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
      if (after.taxTemplate && canonical(before.taxTemplate) !== canonical(after.taxTemplate)) publishedRules.push(after.taxTemplate);
      const versionRefs = publishedRules.map(rule => ref.collection("taxVersions").doc(encodeURIComponent(rule.version)));
      const existingVersions = await Promise.all(versionRefs.map(version => tx.get(version)));
      if (existingVersions.some(version => version.exists) || new Set(versionRefs.map(ref => ref.id)).size !== versionRefs.length)
        throw new ApiException("TAX_VERSION_IMMUTABLE", 409, "This approved tax version already exists. Save changes under a new version.");
      publishedRules.forEach((rule, index) => tx.create(versionRefs[index], { rule, actorId: uid, recordedAt: now, reason: input.reason }));
      for (const write of enforcementWrites) tx.set(write.ref, write.value, { merge: true });
      const commercialPublishedAt = { ...previous.get("commercialPublishedAt") } as Partial<Record<CommercialSection, string>>;
      for (const [section, fields] of Object.entries(commercialFields)) {
        if (fields.some(key => canonical(before[key]) !== canonical(after[key])))
          commercialPublishedAt[section as CommercialSection] = publishedAt;
      }
      tx.set(ref, { scope: propertyId ? "hotel" : "global", propertyId, settings: after, commercialPublishedAt, ...(propertyId && (gstPreviousRule || previous.get("gstPreviousRule")) ? { gstPreviousRule } : {}), revision: result.revision, updatedAt: now, updatedBy: uid });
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

const previewSchema = z.object({
  settings: policySchema,
  section: z.enum(["commission", "taxes", "settlement"]),
  afterHotelId: z.string().min(1).max(200).optional(),
}).strict();

export async function previewFinance(uid: string, propertyId: string | null, raw: unknown) {
  validId(propertyId);
  await authorizeFinanceAdmin(uid);
  const draft = previewSchema.parse(raw);
  const properties = adminDb.collection("properties");
  let hotelQuery = properties.where("approvalStatus", "==", "approved").orderBy("__name__");
  if (draft.afterHotelId) hotelQuery = hotelQuery.startAfter(draft.afterHotelId);
  const [globalSnap, hotels] = await Promise.all([
    scopeRef(null).get(),
    propertyId ? properties.doc(propertyId).get().then(hotel => [hotel]) : hotelQuery.limit(16).get().then(page => page.docs),
  ]);
  const global = readPolicy(globalSnap);
  const previewTime = new Date().toISOString();
  const previewSettings = { ...draft.settings };
  if (!propertyId && previewSettings.globalGstRules) {
    previewSettings.globalGstRules = { ...previewSettings.globalGstRules };
    for (const treatment of Object.keys(previewSettings.globalGstRules) as Array<keyof NonNullable<Policy["globalGstRules"]>>) {
      const rule = previewSettings.globalGstRules[treatment]!;
      if (canonical(rule) !== canonical(global.globalGstRules?.[treatment])) {
        previewSettings.globalGstRules[treatment] = { ...rule, effectiveFrom: previewTime, effectiveUntil: null };
      }
    }
  }
  const page = hotels.slice(0, 15);
  const next = hotels.length > page.length ? page.at(-1)?.id ?? null : null;
  const candidates = await Promise.all(page.filter(hotel => hotel.exists).map(async hotel => {
    const [localSnap, invoice, rateSnap] = await Promise.all([
      scopeRef(hotel.id).get(),
      hotel.ref.collection("invoiceConfiguration").doc("current").get(),
      adminDb.collection("ratePlans").where("propertyId", "==", hotel.id).where("status", "==", "active").limit(101).get(),
    ]);
    const local = readPolicy(localSnap);
    const nextLocal = propertyId ? { ...previewSettings } : local;
    if (propertyId && nextLocal.taxTemplate && canonical(nextLocal.taxTemplate) !== canonical(local.taxTemplate))
      nextLocal.taxTemplate = { ...nextLocal.taxTemplate, effectiveFrom: previewTime, effectiveUntil: null };
    const info = financeContext(hotel.data(), nextLocal, invoice.get("settings"));
    if (!info.approvedPartner && !propertyId) return null;
    const before = resolvePolicy(global, local, financeContext(hotel.data(), local, invoice.get("settings")));
    const after = resolvePolicy(propertyId ? global : previewSettings, nextLocal, info);
    const previousRule = taxRuleSchema.safeParse(localSnap.get("gstPreviousRule")).data;
    const now = Date.parse(previewTime);
    const name = String(hotel.get("name") ?? hotel.id);
    const hotelRate = rateSnap.docs[0]?.data();
    const mode = hotelRate?.bookingMode === "hourly" ? "hourly" : "overnight";
    const amount = mode === "hourly" ? hotelRate?.durationPrices?.[0]?.pricePaise : hotelRate?.basePricePaise;
    const ruleAt = (policy: typeof before) =>
      approvedRule(policy.effective, now, policy.followingGst ? null : previousRule);
    const price = (policy: typeof before) => {
      if (!hotelRate || typeof amount !== "number" || amount <= 0) return null;
      const effective = policy.effective;
      const commission = effective.marketplaceCommission
        ? effective.commissionBasisPoints === undefined ? null : roundedRatio(amount, effective.commissionBasisPoints)
        : effective.marketplaceCommission === false ? 0 : null;
      if (draft.section === "commission") return commission;
      if (draft.section === "settlement") {
        if (!effective.settlementChargesEnabled) return 0;
        if (!effective.settlementCharges) return null;
        const charges = Object.values(calculateSettlementCharges(effective.settlementCharges, {
          source: "marketplace", commission, eligible_pre_tax: amount, online_collections: amount, refundedOnlinePaise: 0,
        }));
        return charges.some(charge => charge.status === "unknown")
          ? null : charges.reduce((sum, charge) => sum + (charge.amountPaise ?? 0), 0);
      }
      const rule = ruleAt(policy);
      if (!rule) return amount;
      const categories = rule.categories.filter(c => c.kind === "room" && c.stayModes.includes(mode));
      if (categories.length !== 1) throw Error(`Check the room GST rule for ${mode} stays.`);
      return calculateHotelTax(rule, [{
        id: "room", kind: "room", stayMode: mode, categoryId: categories[0].id,
        unitPricePaise: amount, quantity: 1, priceTreatment: roomGstPriceTreatment(hotelRate),
      }], rule.effectiveFrom).totalPaise;
    };
    const gstImpact = draft.section === "taxes" ? {
      source: after.followingGst ? "global" as const : nextLocal.hotelGstEnabled !== undefined ? "hotel" as const : "current" as const,
      review: after.gstReview,
      changed: canonical(ruleAt(before)) !== canonical(ruleAt(after)),
    } : null;
    let oldAmount: number | null = null;
    try { oldAmount = price(before); } catch { /* The current rate may already need review. */ }
    try {
      const nextRule = ruleAt(after);
      if (draft.section === "taxes" && nextRule) {
        for (const rate of rateSnap.docs) {
          try { validateRateTax(nextRule, rate.data()); }
          catch { throw Error(`Check GST coverage for ${rate.get("name") ?? "an active room rate"}.`); }
        }
      }
      return { hotelId: hotel.id, hotel: name, rate: hotelRate?.name ?? null, before: oldAmount, after: price(after), blocker: null, gstImpact };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      return { hotelId: hotel.id, hotel: name, rate: hotelRate?.name ?? null, before: oldAmount, after: null, gstImpact,
        blocker: message.startsWith("TAX_") ? "Check the GST price range for this room." : message || "Check the room GST setup." };
    }
  }));
  return { hotels: candidates.filter((item): item is NonNullable<typeof item> => item !== null), next };
}
