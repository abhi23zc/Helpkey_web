import "server-only";
import { publicPropertyVideoUrl } from "@/lib/r2";

/** Only a published generation explicitly belonging to this hotel is public. */
export function publishedPropertyVideo(id: string, propertyId: string, data: FirebaseFirestore.DocumentData | undefined): { url: string; posterUrl: string } | null {
  if (!data || data.kind !== "property_video" || data.propertyId !== propertyId || data.deletedAt || data.moderationStatus !== "approved" || data.publication?.status !== "published") return null;
  const checksum = data.publication.sourceChecksum, requestId = data.publication.requestId;
  const prefix = `property-videos/${id}/${checksum}/${requestId}/`;
  const videoKey = data.publication.variants?.video?.objectKey, posterKey = data.publication.variants?.poster?.objectKey;
  if (checksum !== data.checksum || videoKey !== `${prefix}video.mp4` || posterKey !== `${prefix}poster.jpg`) return null;
  try { return { url: publicPropertyVideoUrl(videoKey), posterUrl: publicPropertyVideoUrl(posterKey) }; } catch { return null; }
}
