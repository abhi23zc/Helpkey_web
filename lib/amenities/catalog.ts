import { amenityDisplayName, amenityKey, amenityLabel, canonicalAmenityKey } from "@/lib/customer/amenities";

export const AMENITY_SCOPES = ["property", "room_type"] as const;
export type AmenityScope = (typeof AMENITY_SCOPES)[number];

export const AMENITY_SCOPE_LABELS: Record<AmenityScope, string> = {
  property: "Property facilities",
  room_type: "Room amenities",
};

export type AmenityCategoryRecord = {
  id: string;
  name: string;
  description: string;
  scope: AmenityScope;
  iconKey: string | null;
  sortOrder: number;
  status: "active" | "archived";
};

export type AmenityCatalogEntry = {
  id: string;
  code?: unknown;
  name?: unknown;
  aliases?: unknown;
  category?: unknown;
  categoryId?: unknown;
  propertyCategoryId?: unknown;
  roomCategoryId?: unknown;
  propertyCategoryName?: unknown;
  roomCategoryName?: unknown;
  iconKey?: unknown;
  status?: unknown;
  scope?: unknown;
  allowedScopes?: unknown;
  sortOrder?: unknown;
  propertySortOrder?: unknown;
  roomSortOrder?: unknown;
  isCustom?: unknown;
};

export type PropertyAmenityOption = {
  id: string;
  code: string;
  name: string;
  category: string;
  categoryId: string | null;
  iconKey: string | null;
  aliases: string[];
};

export type RoomAmenityCatalog = {
  /** Active room amenities that can be newly selected. */
  options: unknown[];
  /** Every catalog name, code and alias, including archived entries. */
  reservedNames: string[];
};

export type AmenitySeed = {
  code: string;
  name: string;
  aliases?: string[];
  iconKey: string;
  propertyCategory?: string;
  roomCategory?: string;
};

export type AmenityCategorySeed = {
  key: string;
  name: string;
  description: string;
  iconKey: string;
};

export const PROPERTY_CATEGORY_SEEDS: AmenityCategorySeed[] = [
  { key: "essentials", name: "Essentials", description: "The practical comforts guests expect every day.", iconKey: "check" },
  { key: "food_drink", name: "Food & drink", description: "On-property food and in-room dining options.", iconKey: "utensils" },
  { key: "services", name: "Services", description: "Conveniences that make arrival and stays easier.", iconKey: "concierge" },
  { key: "leisure_wellness", name: "Leisure & wellness", description: "Ways to relax, recharge and stay active.", iconKey: "wellness" },
];

export const ROOM_CATEGORY_SEEDS: AmenityCategorySeed[] = [
  { key: "comfort", name: "Comfort", description: "Comfort features available inside the room.", iconKey: "bed" },
  { key: "bathroom", name: "Bathroom", description: "Bathroom fittings and supplies.", iconKey: "bath" },
  { key: "entertainment_connectivity", name: "Entertainment & connectivity", description: "Screens, internet and in-room media.", iconKey: "tv" },
  { key: "storage_workspace", name: "Storage & workspace", description: "Space to settle in and work.", iconKey: "briefcase" },
  { key: "food_drink", name: "Food & drink", description: "Drinks, snacks and in-room refreshments.", iconKey: "coffee" },
  { key: "other", name: "Other", description: "Anything else the room offers.", iconKey: "check" },
];

/** Built-in amenities used for seeding and as a read-only fallback before the catalog is configured. */
export const BUILTIN_AMENITY_SEEDS: AmenitySeed[] = [
  { code: "wifi", name: "Wi-Fi", aliases: ["WiFi", "Wi Fi", "Wireless internet"], iconKey: "wifi", propertyCategory: "Essentials", roomCategory: "Entertainment & connectivity" },
  { code: "air_conditioning", name: "Air conditioning", aliases: ["AC", "Air conditioner"], iconKey: "snowflake", propertyCategory: "Essentials", roomCategory: "Comfort" },
  { code: "power_backup", name: "Power backup", aliases: ["Backup power", "Generator"], iconKey: "zap", propertyCategory: "Essentials" },
  { code: "hot_water", name: "Hot water", aliases: ["Geyser"], iconKey: "droplets", propertyCategory: "Essentials", roomCategory: "Bathroom" },
  { code: "restaurant", name: "Restaurant", aliases: ["Dining", "On-site restaurant"], iconKey: "utensils", propertyCategory: "Food & drink" },
  { code: "room_service", name: "Room service", iconKey: "concierge", propertyCategory: "Food & drink", roomCategory: "Comfort" },
  { code: "parking", name: "Parking", aliases: ["Free parking"], iconKey: "car", propertyCategory: "Services" },
  { code: "lift", name: "Lift", aliases: ["Elevator"], iconKey: "elevator", propertyCategory: "Services" },
  { code: "airport_transfer", name: "Airport transfer", aliases: ["Airport shuttle", "Airport pickup"], iconKey: "plane", propertyCategory: "Services" },
  { code: "spa", name: "Spa", aliases: ["Wellness centre", "Wellness center"], iconKey: "wellness", propertyCategory: "Leisure & wellness" },
  { code: "gym", name: "Gym", aliases: ["Fitness centre", "Fitness center"], iconKey: "dumbbell", propertyCategory: "Leisure & wellness" },
  { code: "swimming_pool", name: "Swimming pool", aliases: ["Pool"], iconKey: "waves", propertyCategory: "Leisure & wellness" },
  { code: "tv", name: "TV", aliases: ["Television"], iconKey: "tv", roomCategory: "Entertainment & connectivity" },
  { code: "mini_fridge", name: "Mini fridge", aliases: ["Refrigerator", "Fridge"], iconKey: "refrigerator", roomCategory: "Comfort" },
  { code: "balcony", name: "Balcony", iconKey: "balcony", roomCategory: "Comfort" },
  { code: "workspace", name: "Workspace", aliases: ["Work desk", "Desk"], iconKey: "briefcase", roomCategory: "Storage & workspace" },
  { code: "wardrobe", name: "Wardrobe", aliases: ["Closet"], iconKey: "wardrobe", roomCategory: "Storage & workspace" },
  { code: "safe", name: "Safe", aliases: ["In-room safe", "Safety locker"], iconKey: "shield", roomCategory: "Storage & workspace" },
  { code: "hair_dryer", name: "Hair dryer", aliases: ["Blow dryer"], iconKey: "wind", roomCategory: "Bathroom" },
  { code: "bathtub", name: "Bathtub", iconKey: "bath", roomCategory: "Bathroom" },
  { code: "fan", name: "Fan", aliases: ["Ceiling fan"], iconKey: "fan", roomCategory: "Comfort" },
  { code: "heating", name: "Heating", aliases: ["Room heater", "Heater"], iconKey: "flame", roomCategory: "Comfort" },
  { code: "toiletries", name: "Toiletries", aliases: ["Bath amenities"], iconKey: "droplets", roomCategory: "Bathroom" },
  { code: "towels", name: "Towels", aliases: ["Bath towels"], iconKey: "layers", roomCategory: "Bathroom" },
  { code: "streaming_access", name: "Streaming access", aliases: ["Smart TV apps", "Netflix"], iconKey: "play", roomCategory: "Entertainment & connectivity" },
  { code: "luggage_rack", name: "Luggage rack", iconKey: "luggage", roomCategory: "Storage & workspace" },
  { code: "electric_kettle", name: "Electric kettle", aliases: ["Kettle"], iconKey: "coffee", roomCategory: "Food & drink" },
  { code: "tea_coffee", name: "Tea and coffee", aliases: ["Tea/coffee", "Coffee kit"], iconKey: "coffee", roomCategory: "Food & drink" },
  { code: "minibar", name: "Minibar", aliases: ["Mini bar"], iconKey: "wine", roomCategory: "Food & drink" },
];

export const PROPERTY_ESSENTIAL_CODES = ["wifi", "air_conditioning", "power_backup", "hot_water"] as const;

export function normalizeAmenityScope(value: unknown): AmenityScope | null {
  if (value === "property") return "property";
  if (value === "room_type" || value === "room") return "room_type";
  return null;
}

export function amenityEntryScopes(entry: AmenityCatalogEntry): AmenityScope[] {
  if (Array.isArray(entry.allowedScopes)) {
    const scopes = [...new Set(entry.allowedScopes.map(normalizeAmenityScope).filter((scope): scope is AmenityScope => scope !== null))];
    if (scopes.length) return scopes;
  }
  const scope = normalizeAmenityScope(entry.scope);
  // Legacy documents without scope metadata must not vanish from either picker.
  return scope ? [scope] : [...AMENITY_SCOPES];
}

/** Normalizes a stored category document into the shape shared by the admin, owner and public UI. */
export function amenityCategoryRecord(id: string, data: Record<string, unknown>): AmenityCategoryRecord {
  const scope: AmenityScope = data.scope === "property" ? "property" : "room_type";
  return {
    id,
    name: typeof data.name === "string" && data.name.trim() ? data.name.trim() : "Untitled category",
    description: typeof data.description === "string" ? data.description : "",
    scope,
    iconKey: typeof data.iconKey === "string" && data.iconKey.trim() ? data.iconKey.trim() : null,
    sortOrder: typeof data.sortOrder === "number" && Number.isFinite(data.sortOrder) ? data.sortOrder : 0,
    status: data.status === "archived" ? "archived" : "active",
  };
}

type CatalogDocument = { id: string; data(): Record<string, unknown> };

export function amenityCategoriesFromData(docs: readonly CatalogDocument[]): AmenityCategoryRecord[] {
  return docs.map(doc => amenityCategoryRecord(doc.id, doc.data()));
}

export function amenityEntriesFromData(docs: readonly CatalogDocument[]): AmenityCatalogEntry[] {
  return docs.map(doc => ({ ...doc.data(), id: doc.id }));
}

export function amenityEntryActive(entry: AmenityCatalogEntry) {
  return entry.status !== "archived" && entry.status !== "inactive";
}

export function amenityEntryCode(entry: AmenityCatalogEntry) {
  return typeof entry.code === "string" && entry.code.trim() ? canonicalAmenityKey(entry.code) : canonicalAmenityKey(entry.id);
}

export function amenityEntryName(entry: AmenityCatalogEntry) {
  return typeof entry.name === "string" && entry.name.trim() ? entry.name.trim() : amenityLabel(amenityEntryCode(entry));
}

export function amenityEntryAliases(entry: AmenityCatalogEntry) {
  const aliases = Array.isArray(entry.aliases)
    ? entry.aliases.filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
    : [];
  return [...new Set([entry.id, typeof entry.code === "string" ? entry.code : "", amenityEntryName(entry), ...aliases].filter(Boolean))];
}

export function amenityEntryReservedKeys(entry: AmenityCatalogEntry) {
  return new Set(amenityEntryAliases(entry).map(canonicalAmenityKey).filter(Boolean));
}

export function amenityEntryCategoryFor(entry: AmenityCatalogEntry, scope: AmenityScope) {
  const scoped = scope === "property" ? entry.propertyCategoryName : entry.roomCategoryName;
  if (typeof scoped === "string" && scoped.trim()) return scoped.trim();
  if (typeof entry.category === "string" && entry.category.trim()) return entry.category.trim();
  return scope === "property" ? "Other" : "Other";
}

export function amenityEntryCategoryId(entry: AmenityCatalogEntry, scope: AmenityScope) {
  const value = scope === "property" ? entry.propertyCategoryId : entry.roomCategoryId;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function amenityEntrySortOrder(entry: AmenityCatalogEntry, scope: AmenityScope) {
  const scoped = scope === "property" ? entry.propertySortOrder : entry.roomSortOrder;
  const fallback = entry.sortOrder;
  const value = typeof scoped === "number" ? scoped : typeof fallback === "number" ? fallback : 0;
  return Number.isFinite(value) ? value : 0;
}

function categoryOrderMap(categories: readonly AmenityCategoryRecord[] | undefined, scope: AmenityScope) {
  return new Map((categories ?? []).filter(category => category.scope === scope).map(category => [category.id, category.sortOrder]));
}

/** Active property amenities grouped in the admin-configured category order. */
export function buildPropertyAmenityOptions(
  entries: readonly AmenityCatalogEntry[],
  categories: readonly AmenityCategoryRecord[] = [],
): PropertyAmenityOption[] {
  const order = categoryOrderMap(categories, "property");
  const names = new Map(categories.filter(category => category.scope === "property").map(category => [category.id, category.name]));
  const options = entries
    .filter(entry => amenityEntryActive(entry) && amenityEntryScopes(entry).includes("property"))
    .filter(entry => !(entry.isCustom === true))
    .map(entry => {
      const categoryId = amenityEntryCategoryId(entry, "property");
      return {
        id: entry.id,
        code: amenityEntryCode(entry),
        name: amenityEntryName(entry),
        category: (categoryId ? names.get(categoryId) : null) ?? amenityEntryCategoryFor(entry, "property"),
        categoryId,
      iconKey: typeof entry.iconKey === "string" && entry.iconKey.trim() ? entry.iconKey.trim() : null,
        aliases: amenityEntryAliases(entry),
        sortOrder: amenityEntrySortOrder(entry, "property"),
      };
    });
  return options
    .sort((a, b) => {
      const ac = a.categoryId ? order.get(a.categoryId) ?? 9999 : 9999;
      const bc = b.categoryId ? order.get(b.categoryId) ?? 9999 : 9999;
      return ac - bc || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    })
    .map(option => ({
      id: option.id,
      code: option.code,
      name: option.name,
      category: option.category,
      categoryId: option.categoryId,
      iconKey: option.iconKey,
      aliases: option.aliases,
    }));
}

/** Fallback used until admins configure the catalog. */
export function legacyPropertyAmenityOptions(): PropertyAmenityOption[] {
  const entries: AmenityCatalogEntry[] = BUILTIN_AMENITY_SEEDS
    .filter(seed => Boolean(seed.propertyCategory))
    .map(seed => ({
      id: seed.code,
      code: seed.code,
      name: seed.name,
      aliases: seed.aliases ?? [],
      propertyCategoryName: seed.propertyCategory,
      iconKey: seed.iconKey,
      allowedScopes: ["property"],
      status: "active",
    }));
  return buildPropertyAmenityOptions(entries);
}

export function propertyAmenityOption(value: string, options: readonly PropertyAmenityOption[]) {
  const key = canonicalAmenityKey(value);
  return options.find(option => option.id === value)
    ?? options.find(option => option.code === key)
    ?? options.find(option => option.aliases.some(alias => canonicalAmenityKey(alias) === key))
    ?? null;
}

/** Maps saved legacy labels/codes to stable catalog ids, keeping unknown archived values. */
export function normalizePropertyAmenities(values: readonly string[], options: readonly PropertyAmenityOption[]) {
  return [...new Set(values.map(value => propertyAmenityOption(value, options)?.id ?? value))];
}

export function propertyAmenityName(value: string, options: readonly PropertyAmenityOption[], labels?: Record<string, string> | null) {
  return propertyAmenityOption(value, options)?.name ?? amenityDisplayName(value, labels);
}

/**
 * Validates owner facility selections. Values already saved on the property stay
 * valid after an admin archives an amenity; only new values must match the active catalog.
 */
export function validatePropertyAmenities(
  values: readonly string[],
  existing: readonly string[],
  options: readonly PropertyAmenityOption[],
) {
  if (values.length > 100) throw new Error("Select no more than 100 property facilities.");
  const existingSet = new Set(existing);
  const output = new Map<string, string>();
  for (const value of values) {
    if (typeof value !== "string" || !value.trim()) continue;
    const option = propertyAmenityOption(value, options);
    const id = option?.id ?? value;
    if (!option && !existingSet.has(value)) throw new Error("A facility is no longer available. Reload the property and try again.");
    output.set(canonicalAmenityKey(option?.code ?? value), id);
  }
  return [...output.values()];
}

/** Every catalog name/code/alias, including archived amenities and both scopes. */
export function catalogReservedNames(entries: readonly AmenityCatalogEntry[]) {
  return [...new Set(entries.flatMap(amenityEntryAliases).map(value => value.trim()).filter(Boolean))];
}

/** Canonical-keyed display names for public UI; archived entries remain resolvable. */
export function catalogLabelMap(entries: readonly AmenityCatalogEntry[]) {
  const labels: Record<string, string> = {};
  for (const entry of entries) {
    const name = amenityEntryName(entry);
    for (const alias of amenityEntryAliases(entry)) {
      const key = canonicalAmenityKey(alias);
      if (key && !labels[key]) labels[key] = name;
    }
  }
  return labels;
}

/** Stable code for a new admin amenity, with collisions resolved against existing codes. */
export function catalogAmenityCode(name: string, usedCodes: ReadonlySet<string>) {
  const base = amenityKey(name) || `amenity_${Date.now().toString(36)}`;
  if (!usedCodes.has(base)) return base;
  let index = 2;
  while (usedCodes.has(`${base}_${index}`)) index += 1;
  return `${base}_${index}`;
}
