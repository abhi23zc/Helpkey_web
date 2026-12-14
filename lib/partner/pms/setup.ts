import { bookingReadiness } from "@/lib/partner/booking-readiness";
import { financeReviewState } from "@/lib/partner/setup-reviews";
import { todayTransaction } from "@/lib/partner/today/cache";
import { operationalPolicies } from "@/lib/partner/reservations/operational-policies";
import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { ApiException } from "@/lib/api/errors";
import { eligiblePricing } from "@/lib/booking/duration-pricing";
import { propertyAccess } from "./access";
import { pmsState, publicBookable, type SetupItem } from "./domain";

const collections = [
  "roomTypes",
  "ratePlans",
  "physicalUnits",
  "cancellationPolicies",
] as const;
type Access = Awaited<ReturnType<typeof propertyAccess>>;
// Reuse configuration reads only within the same transaction snapshot. Account
// and permission checks are deliberately never cached across calls or requests.
const transactionConfigurations = new WeakMap<
  FirebaseFirestore.Transaction,
  Map<string, Promise<FirebaseFirestore.QuerySnapshot[]>>
>();
function configuration(propertyId: string, tx?: FirebaseFirestore.Transaction) {
  const load = () =>
    Promise.all(
      collections.map((name) => {
        const query = adminDb
          .collection(name)
          .where("propertyId", "==", propertyId)
          .limit(2001);
        return tx ? tx.get(query) : query.get();
      }),
    );
  if (!tx) return load();
  let properties = transactionConfigurations.get(tx);
  if (!properties) {
    properties = new Map();
    transactionConfigurations.set(tx, properties);
  }
  let pending = properties.get(propertyId);
  if (!pending) {
    pending = load();
    properties.set(propertyId, pending);
  }
  return pending;
}
export async function setupStatus(
  uid: string,
  propertyId: string,
  tx?: FirebaseFirestore.Transaction,
) {
  const access = await propertyAccess(uid, propertyId, "setup.read", tx);
  return setupStatusForAccess(access, propertyId, tx);
}
export async function setupStatusForAccess(
  access: Access,
  propertyId: string,
  tx?: FirebaseFirestore.Transaction,
) {
  const snapshots = await configuration(propertyId, tx);
  const [rooms, rates, units, policies] = snapshots.map((s) =>
    s.docs.map(
      (d) => ({ ...d.data(), id: d.id }) as FirebaseFirestore.DocumentData,
    ),
  );
  const p = access.property;
  const booking = await bookingReadiness(propertyId, p, tx);
  const active = rooms.filter((r) => r.status === "active");
  let timezone = false;
  try {
    if (p.timezone) {
      new Intl.DateTimeFormat("en", { timeZone: p.timezone });
      timezone = true;
    }
  } catch {
    /* Invalid timezone remains incomplete. */
  }
  const register =
    active.length > 0 &&
    active.every(
      (r) =>
        units.filter((u) => u.status === "active" && u.roomTypeId === r.id)
          .length === r.totalInventory,
    ) &&
    new Set(
      units
        .filter((u) => u.status === "active")
        .map((u) => String(u.label).trim().toLowerCase()),
    ).size === units.filter((u) => u.status === "active").length &&
    units
      .filter((u) => u.status === "active")
      .every(
        (u) =>
          active.some((r) => r.id === u.roomTypeId) &&
          String(u.label || "").trim(),
      );
  const time = (v: unknown) =>
    typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const ratesReady =
    active.length > 0 &&
    active.every((r) =>
      (r.bookingModes || p.bookingModes || ["overnight"]).every(
        (mode: string) =>
          rates.some(
            (rate) =>
              rate.roomTypeId === r.id &&
              (rate.bookingMode || "overnight") === mode &&
              rate.status === "active" &&
              eligiblePricing(rate) &&
              policies.some(
                (policy) =>
                  policy.id === rate.cancellationPolicyId &&
                  policy.status === "active",
              ),
          ),
      ),
    ) &&
    time(p.checkInTime) &&
    time(p.checkOutTime) &&
    (p.cleaningBufferMinutes === undefined ||
      (Number.isInteger(p.cleaningBufferMinutes) &&
        p.cleaningBufferMinutes >= 0 &&
        p.cleaningBufferMinutes <= 1440 &&
        p.cleaningBufferMinutes % 15 === 0));
  const items: SetupItem[] = [
    {
      id: "details",
      label: "Hotel details and timezone",
      complete: Boolean(
        p.name &&
        p.address?.city &&
        p.address?.line1 &&
        (p.publicPhone || p.publicEmail) &&
        timezone,
      ),
      detail:
        "Save the hotel name, address, contact details and local timezone.",
      href: "/partner/listing",
    },
    {
      id: "capacity",
      label: "Room types and sellable capacity",
      complete:
        !snapshots.some((s) => s.size > 2000) &&
        active.length > 0 &&
        active.every(
          (r) => Number.isSafeInteger(r.totalInventory) && r.totalInventory > 0,
        ),
      detail: "At least one active room type with positive sellable capacity.",
      href: "/partner/rooms",
    },
    {
      id: "register",
      label: "Physical room numbers",
      complete: register,
      detail:
        "Register exactly the configured number of active rooms for each active room type. Room numbers do not increase capacity.",
      href: "/partner/settings/rooms",
    },
    {
      id: "rates",
      label: "Rates and operational policies",
      complete: ratesReady,
      detail:
        "Save an eligible rate and cancellation policy for each booking mode, check-in/out times and a valid cleaning buffer.",
      href: "/partner/rooms",
    },
    {
      id: "team",
      label: "Team access reviewed",
      complete: p.pms?.teamReviewed === true,
      detail: "Review the team, or confirm that you operate the hotel alone.",
      href: "/partner/settings/team",
    },
    {
      id: "inventory",
      label: "Shared inventory verified",
      complete:
        p.inventoryEngine === "interval_v1" &&
        p.pms?.inventoryVerification?.passed === true,
      detail:
        p.pms?.inventoryVerification?.passed === true
          ? "Inventory verified during setup. Each operation still checks its affected inventory and payments."
          : p.pms?.inventoryVerification?.passed === false
            ? "Inventory verification found inconsistent records. Contact support to reconcile them, then verify again."
            : "Verify inventory before using PMS. Legacy hotels require the controlled inventory cutover first.",
    },
  ];
  return {
    propertyId,
    propertyName: p.name,
    role: access.role,
    permissions: access.permissions,
    revision: access.revision,
    state: pmsState(p, items, access.block),
    reason:
      access.block ||
      (p.pms?.ownerDisabled ? "The owner has temporarily disabled PMS." : null),
    items,
    openingData: p.pms?.openingData || "unknown",
    teamReviewed: p.pms?.teamReviewed === true,
    allowEarlyWalkIns: p.pms?.allowEarlyWalkIns === true,
    operationalPolicies: operationalPolicies(p.pms?.operationalPolicies),
    policyRevision: p.pms?.operationalPolicies?.revision ?? 0,
    activated: Boolean(p.pms?.activatedAt),
    adminDisabled: p.pms?.adminDisabled === true,
    inventoryVerification: {
      passed: p.pms?.inventoryVerification?.passed === true,
      checkedAt:
        p.pms?.inventoryVerification?.checkedAt instanceof Timestamp
          ? p.pms.inventoryVerification.checkedAt.toDate().toISOString()
          : null,
    },
    marketplace: {
      bookable: publicBookable(p),
      firstActivationPending: p.marketplaceFirstActivationPending === true,
      approvalStatus: p.approvalStatus || "not_submitted",
      reviewStage: p.reviewStage ?? null,
      rejectionReason: p.rejectionReason || null,
      canActivate: p.status === "active" && p.approvalStatus === "approved" && booking.ready && !access.block,
      activationBlock: access.block || null,
      activationRequired: p.marketplaceActivationRequired === true,
      checks: booking.checks,
      ownerPaused: p.marketplaceOwnerPaused === true,
      reason: publicBookable(p)
        ? "Guests can book publicly."
        : p.marketplaceOwnerPaused
          ? "Public bookings are paused by the owner."
          : "The listing is not publicly bookable. Check its approval and platform status.",
    },
  };
}

export function audit(
  tx: FirebaseFirestore.Transaction,
  propertyId: string,
  actorId: string,
  type: string,
  targetId: string,
  before: unknown,
  after: unknown,
) {
  tx.create(
    adminDb
      .collection("properties")
      .doc(propertyId)
      .collection("pmsEvents")
      .doc(),
    {
      actorId,
      type,
      targetId,
      before,
      after,
      createdAt: FieldValue.serverTimestamp(),
    },
  );
}
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("operationalPolicies"), revision: z.number().int().nonnegative(), policies: z.object({ requireAssignedRoom: z.boolean(), requireCleanRoom: z.boolean(), requireGuestRegistration: z.boolean(), requireSettledBalance: z.boolean() }).strict() }).strict(),
  z
    .object({ action: z.enum(["activate", "disable", "resume", "verify"]) })
    .strict(),
  z
    .object({
      action: z.literal("declaration"),
      openingData: z.enum(["none", "external"]).optional(),
      teamReviewed: z.boolean(),
      allowEarlyWalkIns: z.boolean().optional(),
    })
    .strict(),
  z.object({ action: z.literal("marketplace"), paused: z.boolean() }).strict(),
]);
export async function updatePms(uid: string, propertyId: string, raw: unknown) {
  const input = command.parse(raw);
  await todayTransaction(async (tx, markTodayChanged) => {
    markTodayChanged(propertyId);
    const access = await propertyAccess(
      uid,
      propertyId,
      input.action === "marketplace" ? "listing.manage" : "setup.manage",
      tx,
    );
    const p = access.property,
      ref = adminDb.collection("properties").doc(propertyId);
    const now = FieldValue.serverTimestamp();
    if (input.action === "operationalPolicies") {
      const before = operationalPolicies(p.pms?.operationalPolicies);
      const revision = p.pms?.operationalPolicies?.revision ?? 0;
      if (input.revision !== revision) throw new ApiException("POLICY_REVISION_CONFLICT", 409, "Hotel policies changed. Your draft is retained; reload saved policies and review before retrying.");
      tx.update(ref, { "pms.operationalPolicies": { ...input.policies, revision: revision + 1, updatedBy: uid, updatedAt: now } });
      audit(tx, propertyId, uid, "pms_operational_policies", propertyId, { ...before, revision }, { ...input.policies, revision: revision + 1 });
    } else if (input.action === "marketplace") {
      if (access.role !== "owner") throw new ApiException("FORBIDDEN", 403, "Only the owner can change public booking availability.");
      if (!input.paused && access.block)
        throw new ApiException("PMS_RESTRICTED", 403, access.block);
      if (!input.paused) {
        if (p.status !== "active" || p.approvalStatus !== "approved") throw new ApiException("LISTING_NOT_APPROVED", 422, "The listing must be approved before bookings can be activated.");
        const readiness = await bookingReadiness(propertyId, p, tx);
        if (!readiness.ready) throw new ApiException("BOOKING_SETUP_INCOMPLETE", 422, `Complete booking setup: ${readiness.checks.filter(check => !check.complete).map(check => check.label).join(", ")}.`);
        const reviews = await financeReviewState(propertyId, p, tx);
        if (!reviews.terms.reviewed) throw new ApiException("FINANCE_REVIEW_REQUIRED", 422, "Review commission and payment terms in your hotel setup before activating bookings.");
      }
      tx.update(ref, {
        marketplaceActivationRequired: input.paused ? p.marketplaceActivationRequired === true : false,
        ...(!input.paused && p.marketplaceFirstActivationPending === true ? { marketplaceFirstActivationPending: false, marketplaceFirstActivatedAt: now } : {}),
        marketplaceOwnerPaused: input.paused,
        isBookable:
          !input.paused &&
          p.status === "active" &&
          p.approvalStatus === "approved",
        updatedAt: now,
        updatedBy: uid,
      });
      audit(
        tx,
        propertyId,
        uid,
        "marketplace_pause",
        propertyId,
        p.marketplaceOwnerPaused === true,
        input.paused,
      );
    } else {
      if (["activate", "resume"].includes(input.action) && access.block)
        throw new ApiException("PMS_RESTRICTED", 403, access.block);
      if (input.action === "activate" || input.action === "resume") {
        const status = await setupStatusForAccess(access, propertyId, tx);
        const incomplete = status.items.filter((item) => !item.complete);
        if (incomplete.length) {
          throw new ApiException("PMS_SETUP_REQUIRED", 422, `Complete the PMS setup checklist before enabling PMS: ${incomplete.map((item) => item.label).join(", ")}.`);
        }
      }
      const pms = { ...p.pms, version: 1, updatedAt: now, updatedBy: uid };
      if (input.action === "activate") {
        if (!pms.activatedAt) {
          pms.activatedAt = now;
          pms.activatedBy = uid;
        }
        pms.ownerDisabled = false;
      }
      if (input.action === "disable") pms.ownerDisabled = true;
      if (input.action === "resume") pms.ownerDisabled = false;
      if (input.action === "declaration") {
        pms.teamReviewed = input.teamReviewed;
        if (input.allowEarlyWalkIns !== undefined) pms.allowEarlyWalkIns = input.allowEarlyWalkIns;
      }
      if (
        ["activate", "resume", "declaration", "verify"].includes(input.action)
      ) {
        const { verifyPmsInventory } = await import("./inventory-verification");
        pms.inventoryVerification = {
          passed: await verifyPmsInventory(propertyId, tx),
          checkedAt: now,
          checkedBy: uid,
        };
        if ((input.action === "activate" || input.action === "resume") && !pms.inventoryVerification.passed) {
          throw new ApiException("PMS_SETUP_REQUIRED", 422, "Inventory verification failed. Resolve the inventory issues before enabling PMS.");
        }
      }
      tx.update(ref, { pms });
      audit(
        tx,
        propertyId,
        uid,
        `pms_${input.action}`,
        propertyId,
        {
          activated: !!p.pms?.activatedAt,
          disabled: !!p.pms?.ownerDisabled,
          openingData: p.pms?.openingData || "unknown",
        },
        input,
      );
    }
  });
  if (input.action === "marketplace") {
    const { invalidatePublic } = await import("@/lib/api/cache");
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");
  }
  return setupStatus(uid, propertyId);
}
