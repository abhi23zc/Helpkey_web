import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { eligiblePricing } from "@/lib/booking/duration-pricing";
import { photoRequirements, type PhotoRequirementAsset, type PhotoRequirementRoom } from "@/lib/partner/photo-requirements";

/** Read in the caller's transaction so activation cannot race configuration changes. */
export async function bookingReadiness(propertyId: string, property: FirebaseFirestore.DocumentData, tx?: FirebaseFirestore.Transaction) {
  const snapshots = await Promise.all(["roomTypes", "ratePlans", "cancellationPolicies", "mediaAssets"].map(name => tx ? tx.get(adminDb.collection(name).where("propertyId", "==", propertyId)) : adminDb.collection(name).where("propertyId", "==", propertyId).get()));
  const [rooms, rates, policies, media] = snapshots.map(snapshot => snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id })) as FirebaseFirestore.DocumentData[]);
  const active = rooms.filter(room => room.status === "active");
  const photos = photoRequirements(media.filter(asset => (asset.moderationStatus ?? asset.status) === "approved") as PhotoRequirementAsset[], active as PhotoRequirementRoom[], property.coverMediaId);
  const uploadedPhotos = photoRequirements(media as PhotoRequirementAsset[], active as PhotoRequirementRoom[], property.coverMediaId);
  const checks = [
    { id: "capacity", href: "/partner/rooms", permission: "rooms.manage", label: "Active rooms with sellable capacity", complete: active.length > 0 && active.every(room => Number.isSafeInteger(room.totalInventory) && room.totalInventory > 0) },
    { id: "rates", href: "/partner/rooms", permission: "rooms.manage", label: "An active rate and cancellation policy for every room", complete: active.length > 0 && active.every(room => (room.bookingModes || property.bookingModes || ["overnight"]).every((mode: string) => rates.some(rate => rate.roomTypeId === room.id && (rate.bookingMode || "overnight") === mode && rate.status === "active" && eligiblePricing(rate) && policies.some(policy => policy.id === rate.cancellationPolicyId && policy.status === "active")))) },
    { id: "contact", href: "/partner/listing", permission: "listing.manage", label: "Guest-facing phone or email", complete: Boolean(property.publicPhone || property.publicEmail) },
    { id: "details", href: "/partner/listing", permission: "listing.manage", label: "Hotel details and check-in times", complete: Boolean(property.name && property.address?.city && property.address?.line1 && property.timezone && property.checkInTime && property.checkOutTime) },
    ...photos.checks.map(check => ({ id: `photo:${check.key}`, href: "/partner/listing", permission: "listing.manage", label: `Approved photos: ${check.label}`, complete: check.complete, reviewStatus: check.complete ? "approved" : uploadedPhotos.checks.find(item => item.key === check.key)?.complete ? "pending" : "missing" })),
  ];
  return { ready: checks.every(check => check.complete), checks };
}
