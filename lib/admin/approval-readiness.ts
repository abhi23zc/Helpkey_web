import { listingPhotoRequirements, type PhotoRequirementAsset, type PhotoRequirementRoom } from "@/lib/partner/photo-requirements";

export function approvalReadiness(property: { approvalStatus?: string; status?: string; coverMediaId?: string | null }, media: PhotoRequirementAsset[], rooms: PhotoRequirementRoom[], documents: { documentType?: string; status?: string }[], rates?: { roomTypeId?: string; status?: string; bookingMode?: string; pricingModel?: string; durationPrices?: unknown; cancellationPolicyId?: string }[]) {
  const photos = listingPhotoRequirements(media.filter(asset => (asset.moderationStatus ?? asset.status) === "approved"), property.coverMediaId);
  const checks = [
    { key: "pending", label: "Listing is pending review", complete: property.approvalStatus === "pending" && property.status === "pending_review" },
    ...photos.checks.map(check => ({ ...check, label: `Approved photos: ${check.label}` })),
  ];
  return { ready: checks.every(check => check.complete), checks, blockers: checks.filter(check => !check.complete).map(check => check.label) };
}
