import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import {
  amenityCategoriesFromData,
  amenityEntriesFromData,
  buildPropertyAmenityOptions,
  catalogLabelMap,
  catalogReservedNames,
  type AmenityCatalogEntry,
  type AmenityCategoryRecord,
  type PropertyAmenityOption,
} from "./catalog";
import { ensureAmenityCatalog, mergeDefaultAmenityCatalog } from "./catalog-bootstrap";

export function amenityEntriesFromDocs(docs: readonly FirebaseFirestore.QueryDocumentSnapshot[]): AmenityCatalogEntry[] {
  return amenityEntriesFromData(docs);
}

export function amenityCategoriesFromDocs(docs: readonly FirebaseFirestore.QueryDocumentSnapshot[]): AmenityCategoryRecord[] {
  return amenityCategoriesFromData(docs);
}

/** Reads a bounded catalog snapshot. */
export async function loadAmenityEntries(limit = 1000) {
  const snapshot = await adminDb.collection("amenities").limit(limit).get();
  return amenityEntriesFromDocs(snapshot.docs);
}

export async function loadAmenityCategories() {
  const snapshot = await adminDb.collection("amenityCategories").limit(500).get();
  return amenityCategoriesFromDocs(snapshot.docs);
}

/** Stored catalog plus any built-in defaults that are not saved yet. */
async function loadMergedAmenityCatalog() {
  const [entries, categories] = await Promise.all([loadAmenityEntries(), loadAmenityCategories()]);
  return mergeDefaultAmenityCatalog(entries, categories);
}

export type PropertyAmenityCatalog = {
  options: PropertyAmenityOption[];
  reservedNames: string[];
  labels: Record<string, string>;
  configured: boolean;
  entries: AmenityCatalogEntry[];
  categories: AmenityCategoryRecord[];
};

/**
 * Active property facilities grouped by the admin-configured catalog.
 * Built-in defaults are always present, even before the catalog is seeded.
 */
export async function loadPropertyAmenityCatalog(options: { ensure?: boolean } = {}): Promise<PropertyAmenityCatalog> {
  if (options.ensure) await ensureAmenityCatalog(adminDb).catch(() => undefined);
  const merged = await loadMergedAmenityCatalog();
  const entries = merged.entries.filter(entry => entry.isCustom !== true);
  return {
    options: buildPropertyAmenityOptions(entries, merged.categories),
    reservedNames: catalogReservedNames(entries),
    labels: catalogLabelMap(merged.entries),
    configured: merged.entries.length > 0,
    entries,
    categories: merged.categories,
  };
}

/** Every public display name, including archived amenities that existing listings still reference. */
export async function loadPublicAmenityLabels() {
  const entries = await loadAmenityEntries();
  return catalogLabelMap(mergeDefaultAmenityCatalog(entries, []).entries);
}
