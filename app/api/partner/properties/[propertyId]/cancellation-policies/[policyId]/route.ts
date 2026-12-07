import { invalidatePublic } from "@/lib/api/cache";
import { enqueueProjection } from "@/lib/projections";
import { withApiHandler } from "@/lib/api/handler";
import { FieldValue } from "firebase-admin/firestore";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { propertyOwner } from "@/lib/partner/service";

const rawDELETE = async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ propertyId: string; policyId: string }> },
) {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const { propertyId, policyId } = await params;
    const propertyRef = await propertyOwner(user.uid, propertyId);

    const ref = adminDb.collection("cancellationPolicies").doc(policyId);
    await adminDb.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get("propertyId") !== propertyId) throw new Error("POLICY_NOT_FOUND");

      const linkedRates = await tx.get(adminDb.collection("ratePlans")
        .where("propertyId", "==", propertyId)
        .where("cancellationPolicyId", "==", policyId)
        .limit(1));
      if (!linkedRates.empty) throw new Error("This policy is used by a rate. Remove or repoint that rate first.");

      const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
      tx.update(ref, { status: "archived", ...audit });
      tx.update(propertyRef, { cancellationPolicyIds: FieldValue.arrayRemove(policyId), ...audit });
      enqueueProjection(tx, "property_search", propertyId, 1, { components: ["identity"] });
    });
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");

    return Response.json({ ok: true, policyId });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Unable to delete cancellation policy." }, { status: 422 });
  }
}

export const DELETE = withApiHandler(rawDELETE, { route: "/api/partner/properties/[propertyId]/cancellation-policies/[policyId]", auth: "strict", requireAuth: true, cache: "private" });
