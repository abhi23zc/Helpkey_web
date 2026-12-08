import { FieldValue } from "firebase-admin/firestore";
import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { ApiException } from "@/lib/api/errors";
import { adminDb } from "@/lib/firebase/admin";
import { propertyAccess } from "@/lib/partner/pms/access";

const discard = async (_request: Request, { params }: RouteContext<"/api/partner/properties/[propertyId]/discard">) => {
  const user = actorFromRequest();
  const { propertyId } = await params;
  const property = adminDb.collection("properties").doc(propertyId);
  const profile = adminDb.collection("partnerProfiles").doc(user.uid);
  await adminDb.runTransaction(async tx => {
    const access = await propertyAccess(user.uid, propertyId, "property.manage", tx);
    const partner = await tx.get(profile);
    const data = access.property;
    if (access.role !== "owner" || (data.ownerId ?? data.partnerId) !== user.uid) throw new ApiException("FORBIDDEN", 403, "Only the property owner can discard this draft.");
    if (data.status !== "draft" || data.approvalStatus !== "not_submitted" || data.submittedAt || data.deletedAt) throw new ApiException("CONFLICT", 409, "Only an unsubmitted draft can be discarded.");
    tx.set(adminDb.collection("draftFileCleanupJobs").doc(propertyId), { propertyId, status: "pending", nextAttemptAt: Date.now(), finalSweepAt: Date.now() + 3 * 60 * 60_000, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.update(property, { status: "archived", deletedAt: FieldValue.serverTimestamp(), deletedBy: user.uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid, isBookable: false });
    if (partner.data()?.primaryDraftPropertyId === propertyId) tx.update(profile, { primaryDraftPropertyId: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
  });
  return Response.json({ ok: true });
};

export const POST = withApiHandler(discard, { route: "/api/partner/properties/[propertyId]/discard", auth: "strict", requireAuth: true, cache: "private" });
