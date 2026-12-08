import { FieldValue, type Firestore } from "firebase-admin/firestore";
import {
  BUILTIN_AMENITY_SEEDS,
  PROPERTY_CATEGORY_SEEDS,
  ROOM_CATEGORY_SEEDS,
  amenityCategoriesFromData,
  amenityEntriesFromData,
  amenityEntryCode,
  normalizeAmenityScope,
  type AmenityCatalogEntry,
  type AmenityCategoryRecord,
  type AmenityCategorySeed,
  type AmenityScope,
} from "./catalog";

/**
 * The built-in catalog is the product default. It is merged into every read so
 * owners and admins never see an empty picker, and written to the database once
 * so admins can edit, archive and reorder it like any other entry.
 */

export const AMENITY_CATEGORY_COLLECTION = "amenityCategories";
export const AMENITY_COLLECTION = "amenities";
const SEEDED_BY = "amenity-catalog-defaults";

export type AmenityCatalogSeedReport = {
  createdCategories: string[];
  updatedCategories: string[];
  createdAmenities: string[];
  updatedAmenities: string[];
};

export type AmenityCatalogSnapshot = {
  entries: AmenityCatalogEntry[];
  categories: AmenityCategoryRecord[];
};

function categoryKey(scope: AmenityScope, name: string) {
  return `${scope}:${name.trim().toLocaleLowerCase()}`;
}

function scopeSeeds(): Array<{ scope: AmenityScope; seed: AmenityCategorySeed }> {
  return [
    ...PROPERTY_CATEGORY_SEEDS.map(seed => ({ scope: "property" as const, seed })),
    ...ROOM_CATEGORY_SEEDS.map(seed => ({ scope: "room_type" as const, seed })),
  ];
}

/** Default categories with the deterministic ids used by the seed writer. */
export function defaultAmenityCategories(): AmenityCategoryRecord[] {
  const next = new Map<AmenityScope, number>();
  return scopeSeeds().map(({ scope, seed }) => {
    const sortOrder = next.get(scope) ?? 0;
    next.set(scope, sortOrder + 1);
    return {
      id: `${scope}_${seed.key}`,
      name: seed.name,
      description: seed.description,
      scope,
      iconKey: seed.iconKey,
      sortOrder,
      status: "active" as const,
    };
  });
}

/** Default amenities keyed by their stable code; ids fall back to `builtin_<code>` only on a collision. */
export function defaultAmenityEntries(): AmenityCatalogEntry[] {
  const categoryIds = new Map(defaultAmenityCategories().map(category => [categoryKey(category.scope, category.name), category.id]));
  const next = new Map<string, number>();
  return BUILTIN_AMENITY_SEEDS.map(seed => {
    const scopes: AmenityScope[] = [];
    if (seed.propertyCategory) scopes.push("property");
    if (seed.roomCategory) scopes.push("room_type");
    const propertyCategoryId = seed.propertyCategory ? categoryIds.get(categoryKey("property", seed.propertyCategory)) ?? null : null;
    const roomCategoryId = seed.roomCategory ? categoryIds.get(categoryKey("room_type", seed.roomCategory)) ?? null : null;
    const propertyKey = `property:${propertyCategoryId}`;
    const roomKey = `room_type:${roomCategoryId}`;
    const propertySortOrder = propertyCategoryId ? next.get(propertyKey) ?? 0 : 0;
    const roomSortOrder = roomCategoryId ? next.get(roomKey) ?? 0 : 0;
    if (propertyCategoryId) next.set(propertyKey, propertySortOrder + 1);
    if (roomCategoryId) next.set(roomKey, roomSortOrder + 1);
    return {
      id: seed.code,
      code: seed.code,
      name: seed.name,
      aliases: seed.aliases ?? [],
      iconKey: seed.iconKey,
      allowedScopes: scopes,
      scope: scopes.length === 1 ? scopes[0] : null,
      propertyCategoryId,
      propertyCategoryName: seed.propertyCategory ?? null,
      roomCategoryId,
      roomCategoryName: seed.roomCategory ?? null,
      category: seed.roomCategory ?? seed.propertyCategory ?? "Other",
      propertySortOrder,
      roomSortOrder,
      isCustom: false,
      status: "active",
    };
  });
}

/**
 * Adds any missing default category or amenity to an in-memory snapshot.
 * Entries already stored under the same code win, so admin edits are preserved.
 */
export function mergeDefaultAmenityCatalog(
  entries: readonly AmenityCatalogEntry[],
  categories: readonly AmenityCategoryRecord[],
): AmenityCatalogSnapshot {
  const categoryIdByKey = new Map<string, string>();
  for (const category of categories) {
    if (category.status === "active") categoryIdByKey.set(categoryKey(category.scope, category.name), category.id);
  }
  const nextOrder = new Map<AmenityScope, number>();
  for (const category of categories) {
    nextOrder.set(category.scope, Math.max(nextOrder.get(category.scope) ?? 0, category.sortOrder + 1));
  }
  const mergedCategories = [...categories];
  for (const category of defaultAmenityCategories()) {
    const key = categoryKey(category.scope, category.name);
    if (categoryIdByKey.has(key)) continue;
    const base = nextOrder.get(category.scope);
    const sortOrder = base === undefined ? category.sortOrder : base;
    nextOrder.set(category.scope, sortOrder + 1);
    categoryIdByKey.set(key, category.id);
    mergedCategories.push({ ...category, sortOrder });
  }

  const codes = new Set(entries.map(amenityEntryCode));
  const usedIds = new Set(entries.map(entry => entry.id));
  const mergedEntries = [...entries];
  for (const entry of defaultAmenityEntries()) {
    const code = amenityEntryCode(entry);
    if (codes.has(code)) continue;
    codes.add(code);
    const id = usedIds.has(entry.id) ? `builtin_${code}` : entry.id;
    usedIds.add(id);
    mergedEntries.push({
      ...entry,
      id,
      propertyCategoryId: entry.propertyCategoryName
        ? categoryIdByKey.get(categoryKey("property", String(entry.propertyCategoryName))) ?? entry.propertyCategoryId
        : null,
      roomCategoryId: entry.roomCategoryName
        ? categoryIdByKey.get(categoryKey("room_type", String(entry.roomCategoryName))) ?? entry.roomCategoryId
        : null,
    });
  }
  return { entries: mergedEntries, categories: mergedCategories };
}

function storedScopes(data: Record<string, unknown>, fallback: readonly AmenityScope[]): AmenityScope[] {
  const allowed = Array.isArray(data.allowedScopes)
    ? data.allowedScopes.map(normalizeAmenityScope).filter((value): value is AmenityScope => value !== null)
    : [];
  if (allowed.length) return [...new Set(allowed)];
  const scope = normalizeAmenityScope(data.scope);
  return scope ? [scope] : [...fallback];
}

/**
 * Idempotently writes the default catalog. Existing documents are only filled
 * where metadata is missing; admin names, categories, order and archive state
 * are never overwritten.
 */
export async function seedAmenityCatalog(
  store: Firestore,
  options: { dryRun?: boolean } = {},
): Promise<AmenityCatalogSeedReport> {
  const dryRun = options.dryRun === true;
  const [categorySnapshot, amenitySnapshot] = await Promise.all([
    store.collection(AMENITY_CATEGORY_COLLECTION).limit(500).get(),
    store.collection(AMENITY_COLLECTION).limit(1000).get(),
  ]);
  const storedCategories = amenityCategoriesFromData(categorySnapshot.docs);
  const storedAmenities = amenityEntriesFromData(amenitySnapshot.docs);

  const categoryIds = new Map(storedCategories.map(category => [category.id, category] as const));
  const categoryIdByKey = new Map(
    storedCategories.filter(category => category.status === "active").map(category => [categoryKey(category.scope, category.name), category.id] as const),
  );
  const nextCategoryOrder = new Map<AmenityScope, number>();
  for (const category of storedCategories) {
    nextCategoryOrder.set(category.scope, Math.max(nextCategoryOrder.get(category.scope) ?? 0, category.sortOrder + 1));
  }

  const report: AmenityCatalogSeedReport = {
    createdCategories: [],
    updatedCategories: [],
    createdAmenities: [],
    updatedAmenities: [],
  };
  const batch = store.batch();
  const timestamp = FieldValue.serverTimestamp();
  let writes = 0;

  for (const { scope, seed } of scopeSeeds()) {
    const key = categoryKey(scope, seed.name);
    const existingId = categoryIdByKey.get(key);
    const existing = existingId ? categoryIds.get(existingId) : undefined;
    if (existing) {
      const patch: Record<string, unknown> = {};
      if (!existing.description) patch.description = seed.description;
      if (!existing.iconKey) patch.iconKey = seed.iconKey;
      if (!Object.keys(patch).length) continue;
      report.updatedCategories.push(existing.id);
      if (!dryRun) {
        batch.update(store.collection(AMENITY_CATEGORY_COLLECTION).doc(existing.id), { ...patch, updatedAt: timestamp });
        writes += 1;
      }
      continue;
    }
    const id = `${scope}_${seed.key}`;
    const sortOrder = nextCategoryOrder.get(scope) ?? 0;
    nextCategoryOrder.set(scope, sortOrder + 1);
    categoryIdByKey.set(key, id);
    categoryIds.set(id, { id, name: seed.name, description: seed.description, scope, iconKey: seed.iconKey, sortOrder, status: "active" });
    report.createdCategories.push(id);
    if (!dryRun) {
      batch.set(store.collection(AMENITY_CATEGORY_COLLECTION).doc(id), {
        name: seed.name,
        description: seed.description,
        scope,
        iconKey: seed.iconKey,
        sortOrder,
        status: "active",
        createdAt: timestamp,
        createdBy: SEEDED_BY,
        updatedAt: timestamp,
        updatedBy: SEEDED_BY,
      });
      writes += 1;
    }
  }

  const nextSort = new Map<string, number>();
  for (const entry of storedAmenities) {
    for (const scope of ["property", "room_type"] as const) {
      const categoryId = scope === "property" ? entry.propertyCategoryId : entry.roomCategoryId;
      if (typeof categoryId !== "string") continue;
      const value = scope === "property" ? entry.propertySortOrder : entry.roomSortOrder;
      const key = `${scope}:${categoryId}`;
      nextSort.set(key, Math.max(nextSort.get(key) ?? 0, typeof value === "number" ? value + 1 : 0));
    }
  }
  const byCode = new Map(storedAmenities.map(entry => [amenityEntryCode(entry), entry] as const));
  const usedIds = new Set(amenitySnapshot.docs.map(doc => doc.id));

  for (const seed of BUILTIN_AMENITY_SEEDS) {
    const seedScopes: AmenityScope[] = [];
    if (seed.propertyCategory) seedScopes.push("property");
    if (seed.roomCategory) seedScopes.push("room_type");
    const propertyCategoryId = seed.propertyCategory ? categoryIdByKey.get(categoryKey("property", seed.propertyCategory)) ?? null : null;
    const roomCategoryId = seed.roomCategory ? categoryIdByKey.get(categoryKey("room_type", seed.roomCategory)) ?? null : null;
    const propertyKey = `property:${propertyCategoryId}`;
    const roomKey = `room_type:${roomCategoryId}`;
    const propertySortOrder = propertyCategoryId ? nextSort.get(propertyKey) ?? 0 : 0;
    const roomSortOrder = roomCategoryId ? nextSort.get(roomKey) ?? 0 : 0;
    if (propertyCategoryId) nextSort.set(propertyKey, propertySortOrder + 1);
    if (roomCategoryId) nextSort.set(roomKey, roomSortOrder + 1);

    const existing = byCode.get(seed.code);
    if (!existing) {
      const id = usedIds.has(seed.code) ? `builtin_${seed.code}` : seed.code;
      usedIds.add(id);
      const data = {
        code: seed.code,
        name: seed.name,
        aliases: seed.aliases ?? [],
        iconKey: seed.iconKey,
        allowedScopes: seedScopes,
        scope: seedScopes.length === 1 ? seedScopes[0] : null,
        propertyCategoryId,
        propertyCategoryName: seed.propertyCategory ?? null,
        roomCategoryId,
        roomCategoryName: seed.roomCategory ?? null,
        category: seed.roomCategory ?? seed.propertyCategory ?? "Other",
        propertySortOrder,
        roomSortOrder,
        isCustom: false,
        status: "active",
      };
      report.createdAmenities.push(id);
      if (!dryRun) {
        batch.set(store.collection(AMENITY_COLLECTION).doc(id), {
          ...data,
          createdAt: timestamp,
          createdBy: SEEDED_BY,
          updatedAt: timestamp,
          updatedBy: SEEDED_BY,
        });
        writes += 1;
      }
      byCode.set(seed.code, { ...data, id });
      continue;
    }

    const data = existing as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof data.name !== "string" || !data.name.trim()) patch.name = seed.name;
    if (!Array.isArray(data.aliases)) patch.aliases = seed.aliases ?? [];
    if (typeof data.iconKey !== "string" || !data.iconKey.trim()) patch.iconKey = seed.iconKey;

    const effectiveScopes = storedScopes(data, seedScopes);
    if (!(Array.isArray(data.allowedScopes) && data.allowedScopes.length)) patch.allowedScopes = effectiveScopes;

    if (effectiveScopes.includes("property") && propertyCategoryId) {
      if (!data.propertyCategoryId) {
        patch.propertyCategoryId = propertyCategoryId;
        patch.propertySortOrder = propertySortOrder;
      }
      if (!data.propertyCategoryName) patch.propertyCategoryName = seed.propertyCategory;
    }
    if (effectiveScopes.includes("room_type") && roomCategoryId) {
      if (!data.roomCategoryId) {
        patch.roomCategoryId = roomCategoryId;
        patch.roomSortOrder = roomSortOrder;
      }
      if (!data.roomCategoryName) patch.roomCategoryName = seed.roomCategory;
    }
    if (typeof data.category !== "string" || !data.category.trim()) patch.category = seed.roomCategory ?? seed.propertyCategory ?? "Other";
    if (typeof data.isCustom !== "boolean") patch.isCustom = false;
    if (!data.status) patch.status = "active";
    if (!Object.keys(patch).length) continue;

    report.updatedAmenities.push(existing.id);
    if (!dryRun) {
      batch.update(store.collection(AMENITY_COLLECTION).doc(existing.id), { ...patch, updatedAt: timestamp });
      writes += 1;
    }
  }

  if (writes) await batch.commit();
  return report;
}

const seeded = new WeakMap<Firestore, Promise<AmenityCatalogSeedReport>>();

/** Ensures the default catalog exists at most once per process for a given store. */
export function ensureAmenityCatalog(store: Firestore): Promise<AmenityCatalogSeedReport> {
  const cached = seeded.get(store);
  if (cached) return cached;
  const run = seedAmenityCatalog(store).catch((error: unknown) => {
    seeded.delete(store);
    throw error;
  });
  seeded.set(store, run);
  return run;
}
