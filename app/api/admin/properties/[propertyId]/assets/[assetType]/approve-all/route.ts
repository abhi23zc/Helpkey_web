import { withApiHandler } from "@/lib/api/handler";
import { FieldValue } from "firebase-admin/firestore";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { requireAdmin } from "@/lib/admin/data";
import { enqueuePublicationInTransaction } from "@/lib/media-publication";

const rawPOST = async function POST(_request: Request, { params }: RouteContext<"/api/admin/properties/[propertyId]/assets/[assetType]/approve-all">) {
  const user = await getAuthenticatedUser(); if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    await requireAdmin(user.uid);
    const { propertyId, assetType } = await params;
    if (assetType !== "media") throw new Error("INVALID_ASSET_TYPE");

    let approved = 0;
    await adminDb.runTransaction(async (tx) => {
      const property = await tx.get(adminDb.collection("properties").doc(propertyId));
      if (!property.exists) throw new Error("PROPERTY_NOT_FOUND");

      // Query by property only so this does not depend on a composite index.
      const assets = await tx.get(adminDb.collection("mediaAssets").where("propertyId", "==", propertyId));
      for (const asset of assets.docs) {
        const data = asset.data();
        if ((data.moderationStatus ?? data.status ?? "pending") !== "pending") continue;
        if (data.kind !== "property_image" || typeof data.r2ObjectKey !== "string" || typeof data.checksum !== "string") continue;
        if (["queued", "processing"].includes(data.publication?.status)) continue;

        tx.update(asset.ref, {
          moderationStatus: "approved",
          reviewReason: null,
          reviewedAt: FieldValue.serverTimestamp(),
          reviewedBy: user.uid,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: user.uid,
        });
        enqueuePublicationInTransaction(tx, {
          operation: "publish",
          assetType: "property_image",
          assetId: asset.id,
          sourceCollection: "mediaAssets",
          sourceObjectKey: data.r2ObjectKey,
          sourceChecksum: data.checksum,
        });
        approved += 1;
      }
    });

    return Response.json({ ok: true, approved });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to approve photos.";
    return Response.json({ error: message }, { status: message === "FORBIDDEN" ? 403 : message === "PROPERTY_NOT_FOUND" ? 404 : 422 });
  }
};

export const POST = withApiHandler(rawPOST, { route: "/api/admin/properties/[propertyId]/assets/[assetType]/approve-all", auth: "strict", requireAuth: true, cache: "private" });
