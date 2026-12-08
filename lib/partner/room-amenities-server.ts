import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { amenityCategoriesFromData, amenityEntriesFromData } from "@/lib/amenities/catalog";
import { ensureAmenityCatalog, mergeDefaultAmenityCatalog } from "@/lib/amenities/catalog-bootstrap";
import { buildRoomAmenityOptions, roomAmenityReservedNames } from "./room-amenities";
import { catalogLabelMap } from "@/lib/amenities/catalog";

/**
 * Room amenity catalog with built-in defaults always merged in, so the owner
 * picker is complete even before the admin catalog is seeded.
 */
export async function loadRoomAmenityCatalog(options: { ensure?: boolean; categories?: boolean } = {}) {
  if (options.ensure) await ensureAmenityCatalog(adminDb).catch(() => undefined);
  const amenitySnapshot = await adminDb.collection("amenities").limit(1000).get();
  const categorySnapshot = options.categories === false
    ? null
    : await adminDb.collection("amenityCategories").limit(500).get();
  const merged = mergeDefaultAmenityCatalog(
    amenityEntriesFromData(amenitySnapshot.docs),
    categorySnapshot ? amenityCategoriesFromData(categorySnapshot.docs) : [],
  );
  const categoryOrder = new Map(
    merged.categories.filter(category => category.scope === "room_type").map(category => [category.id, category.sortOrder] as const),
  );
  return {
    options: buildRoomAmenityOptions(merged.entries, categoryOrder),
    reservedNames: roomAmenityReservedNames(merged.entries),
    labels: catalogLabelMap(merged.entries),
    configured: merged.entries.length > 0,
  };
}

export async function loadRoomAmenityOptions(options: { ensure?: boolean } = {}) {
  return (await loadRoomAmenityCatalog(options)).options;
}
