import { bookingReadiness } from "@/lib/partner/booking-readiness";
import { financeReviewState } from "@/lib/partner/setup-reviews";
import { lifecycleActions } from "@/lib/admin/lifecycle";
import { withApiHandler } from "@/lib/api/handler";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { requireAdmin, recordReviewEvent, type ReviewAction } from "@/lib/admin/data";
import { enqueueProjection } from "@/lib/projections";
import { invalidatePublic } from "@/lib/api/cache";

const schema = z.object({ action: z.enum(["pause", "resume", "archive", "restore"]), reason: z.string().trim().max(1000).optional() }).strict();

const LIFECYCLE_ACTION: Record<z.infer<typeof schema>["action"], ReviewAction> = {
  pause: "paused",
  resume: "resumed",
  archive: "archived",
  restore: "restored",
};

const rawPOST = async function POST(request: Request, { params }: RouteContext<"/api/admin/properties/[propertyId]/lifecycle">) {
  const user = await getAuthenticatedUser(); if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    await requireAdmin(user.uid);
    const { propertyId } = await params;
    const { action, reason } = schema.parse(await request.json());
    const ref = adminDb.collection("properties").doc(propertyId);
    const alertRef = adminDb.collection("bookingNotificationOutbox").doc();
    await adminDb.runTransaction(async (tx) => {
      const current = await tx.get(ref);
      if (!current.exists) throw new Error("PROPERTY_NOT_FOUND");
      const data = current.data()!;
      if (!lifecycleActions(data).includes(action)) throw new Error("INVALID_LIFECYCLE_TRANSITION");
      const readiness = (action === "resume" || action === "restore") ? await bookingReadiness(propertyId, data, tx) : null;
      const otherwiseBookable = data.approvalStatus === "approved" && data.marketplaceOwnerPaused !== true && data.marketplaceActivationRequired !== true && readiness?.ready === true;
      const reviews = otherwiseBookable ? await financeReviewState(propertyId, { ...data, status: "active" }, tx) : null;
      const financeReady = !!reviews?.gst.reviewed && !!reviews?.terms.reviewed;
      const canBook = otherwiseBookable && financeReady;
      const fromStatus = String(data.status ?? "draft");
      if (action === "pause") {
        tx.create(alertRef, { channel: "property_pause_whatsapp", propertyId, ownerId: data.ownerId ?? data.partnerId ?? null,
          propertyName: typeof data.name === "string" ? data.name : "Your property", city: data.address?.city ?? "", state: data.address?.state ?? "",
          reason: reason || "", pausedAt: Timestamp.now(), status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp() });
      }
      const changes = action === "pause"
        ? { status: "paused", isBookable: false, pausedAt: FieldValue.serverTimestamp() }
        : action === "resume"
          ? { status: "active", isBookable: canBook, pausedAt: null, ...(otherwiseBookable && !financeReady ? { marketplaceActivationRequired: true } : {}) }
          : action === "archive"
            ? { status: "archived", isBookable: false, archivedAt: FieldValue.serverTimestamp() }
            : { status: data.approvalStatus === "approved" ? "active" : data.approvalStatus === "pending" ? "pending_review" : "draft", isBookable: canBook, archivedAt: null, ...(otherwiseBookable && !financeReady ? { marketplaceActivationRequired: true } : {}) };
      tx.update(ref, { ...changes, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid });
      recordReviewEvent(tx, {
        propertyId,
        actorId: user.uid,
        actorRole: "admin",
        action: LIFECYCLE_ACTION[action],
        fromApprovalStatus: String(data.approvalStatus ?? "not_submitted"),
        toApprovalStatus: String(data.approvalStatus ?? "not_submitted"),
        fromStatus,
        toStatus: String(changes.status),
        ...(action === "pause" && reason ? { reason } : {}),
      });
      enqueueProjection(tx, "property_search", propertyId);
    });
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update listing."; return Response.json({ error: message }, { status: message === "FORBIDDEN" ? 403 : ["PROPERTY_NOT_FOUND", "ASSET_NOT_FOUND", "MEDIA_NOT_FOUND"].includes(message) ? 404 : 422 });
  }
}

export const POST = withApiHandler(rawPOST, { route: "/api/admin/properties/[propertyId]/lifecycle", auth: "strict", requireAuth: true, cache: "private" });
