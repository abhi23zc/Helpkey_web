import { amenityLabel, canonicalAmenityKey } from "@/lib/customer/amenities";
import {
  BUILTIN_AMENITY_SEEDS,
  amenityEntryActive,
  amenityEntryCategoryFor,
  amenityEntryName,
  amenityEntryScopes,
  amenityEntrySortOrder,
  amenityEntryAliases,
  catalogReservedNames,
  type AmenityCatalogEntry,
} from "@/lib/amenities/catalog";

export const ROOM_AMENITY_CATEGORIES = [
  "Comfort", "Bathroom", "Entertainment & connectivity", "Storage & workspace", "Food & drink", "Other",
] as const;
export type RoomAmenityCategory = string;
export type RoomAmenityOption = {
  id: string;
  code: string;
  label: string;
  category: RoomAmenityCategory;
  /** All equivalent catalog IDs and labels, including older duplicate entries. */
  aliases: string[];
  iconKey?: string | null;
};

const definitions: [string, string, RoomAmenityCategory][] = [
  ["wifi", "Wi-Fi", "Entertainment & connectivity"],
  ["air_conditioning", "Air conditioning", "Comfort"],
  ["hot_water", "Hot water", "Bathroom"],
  ["room_service", "Room service", "Comfort"],
  ["tv", "TV", "Entertainment & connectivity"],
  ["mini_fridge", "Mini fridge", "Comfort"],
  ["balcony", "Balcony", "Comfort"],
  ["workspace", "Workspace", "Storage & workspace"],
  ["wardrobe", "Wardrobe", "Storage & workspace"],
  ["safe", "Safe", "Storage & workspace"],
  ["hair_dryer", "Hair dryer", "Bathroom"],
  ["bathtub", "Bathtub", "Bathroom"],
  ["fan", "Fan", "Comfort"],
  ["heating", "Heating", "Comfort"],
  ["toiletries", "Toiletries", "Bathroom"],
  ["towels", "Towels", "Bathroom"],
  ["streaming_access", "Streaming access", "Entertainment & connectivity"],
  ["luggage_rack", "Luggage rack", "Storage & workspace"],
  ["electric_kettle", "Electric kettle", "Food & drink"],
  ["tea_coffee", "Tea and coffee", "Food & drink"],
  ["minibar", "Minibar", "Food & drink"],
];

export const BUILTIN_ROOM_AMENITIES: RoomAmenityOption[] = definitions.map(([code, label, category]) => ({
  id: code, code, label, category, aliases: [code, label],
}));

type CatalogAmenity = AmenityCatalogEntry;

function roomCategory(entry: CatalogAmenity, fallback: RoomAmenityCategory) {
  const category = amenityEntryCategoryFor(entry, "room_type").trim();
  return category || fallback;
}

/** Categories available to owner room editors, preserving the admin order. */
export function roomAmenityCategories(options: readonly RoomAmenityOption[]) {
  return [...new Set(options.map(option => option.category))];
}

/** Catalog entries win over built-ins; duplicate IDs remain resolvable aliases. */
export function buildRoomAmenityOptions(
  catalog: CatalogAmenity[],
  categoryOrder: ReadonlyMap<string, number> = new Map(),
): RoomAmenityOption[] {
  const byCode = new Map(BUILTIN_ROOM_AMENITIES.map(option => [option.code, { ...option, aliases: [...option.aliases] }]));
  const catalogCodes = new Set<string>();
  const sortOrder = new Map<string, number>();
  for (const entry of [...catalog].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!amenityEntryActive(entry) || !amenityEntryScopes(entry).includes("room_type")) continue;
    if (typeof entry.code !== "string" || !entry.code.trim() || !entry.id || entry.id.includes("/")) continue;
    const code = canonicalAmenityKey(entry.code);
    if (!code || ["breakfast", "breakfast_included", "free_breakfast"].includes(code)) continue;
    const existing = byCode.get(code);
    const label = amenityEntryName(entry) || existing?.label || amenityLabel(code);
    const category = roomCategory(entry, existing?.category ?? "Other");
    const aliases = [...new Set([...(existing?.aliases ?? []), ...amenityEntryAliases(entry), label, code])];
    if (!catalogCodes.has(code)) {
      byCode.set(code, {
        id: entry.id,
        code,
        label,
        category,
        aliases,
        iconKey: typeof entry.iconKey === "string" && entry.iconKey.trim() ? entry.iconKey.trim() : existing?.iconKey ?? null,
      });
    } else if (existing) existing.aliases = aliases;
    catalogCodes.add(code);
    sortOrder.set(code, amenityEntrySortOrder(entry, "room_type"));
  }
  const values = [...byCode.values()];
  const orderFor = (option: RoomAmenityOption) => {
    const categoryId = orderCategoryId(catalog, option, categoryOrder);
    return categoryId;
  };
  return values.sort((a, b) => {
    const ac = orderFor(a), bc = orderFor(b);
    return ac - bc
      || (sortOrder.get(a.code) ?? 0) - (sortOrder.get(b.code) ?? 0)
      || a.label.localeCompare(b.label);
  });
}

function orderCategoryId(catalog: CatalogAmenity[], option: RoomAmenityOption, categoryOrder: ReadonlyMap<string, number>) {
  const entry = catalog.find(item => item.id === option.id);
  const id = typeof entry?.roomCategoryId === "string" ? entry.roomCategoryId : null;
  return id ? categoryOrder.get(id) ?? 9999 : 9999;
}

export function roomAmenityReservedNames(catalog: readonly CatalogAmenity[]) {
  const defaults = BUILTIN_AMENITY_SEEDS.flatMap(seed => [seed.name, seed.code, ...(seed.aliases ?? [])]);
  return [...new Set([...catalogReservedNames(catalog), ...defaults])];
}

export function roomAmenityOption(value: string, options: readonly RoomAmenityOption[]) {
  // Resolve exact IDs before interpreting a string as a code or label.
  return options.find(option => option.id === value || option.aliases.includes(value))
    ?? options.find(option => option.code === canonicalAmenityKey(value)
      || option.aliases.some(alias => canonicalAmenityKey(alias) === canonicalAmenityKey(value)));
}

export function normalizeRoomAmenities(values: readonly string[], options: readonly RoomAmenityOption[]) {
  return [...new Set(values.map(value => roomAmenityOption(value, options)?.id ?? value))];
}

export function validateCustomRoomAmenities(
  values: readonly string[],
  selected: readonly string[],
  options: readonly RoomAmenityOption[],
  existing: readonly string[] = [],
  reservedNames: readonly string[] = [],
) {
  if (values.length + selected.length > 50) throw new Error("Select no more than 50 room amenities in total.");
  const seen = new Set<string>();
  const reserved = new Set(reservedNames.map(canonicalAmenityKey).filter(Boolean));
  return values.map(value => {
    const label = value.trim().replace(/\s+/g, " ");
    const key = label.toLocaleLowerCase();
    const alreadySaved = existing.some(item => item.toLocaleLowerCase() === key);
    if (label.length < 2 || label.length > 80 || /[\u0000-\u001f\u007f]/.test(label)) throw new Error("Custom amenity names must be between 2 and 80 characters.");
    if (seen.has(key) || (!alreadySaved && (roomAmenityOption(label, options) || reserved.has(canonicalAmenityKey(label))))) {
      throw new Error("This amenity is already available or has been added.");
    }
    seen.add(key);
    return label;
  });
}

/** New custom categories are allowed, while legacy fixed categories keep working. */
export function customRoomAmenityCategories(categories: Record<string, string>, names: readonly string[]) {
  return Object.fromEntries(names.map(name => {
    const category = (categories[name] ?? "Other").trim().replace(/\s+/g, " ");
    if (category.length < 2 || category.length > 80 || /[\u0000-\u001f\u007f]/.test(category)) {
      throw new Error("Choose a valid custom amenity category.");
    }
    return [name, category];
  }));
}

/** Unknown values can only survive on the room where they were already saved. */
export function validateRoomAmenities(values: readonly string[], existing: readonly string[], options: readonly RoomAmenityOption[]) {
  if (values.length > 50) throw new Error("Select no more than 50 room amenities.");
  for (const value of values) {
    if (!existing.includes(value) && (!value.trim() || value.length > 180 || value.includes("/") || !roomAmenityOption(value, options))) {
      throw new Error("An amenity is no longer available. Reload the room and try again.");
    }
  }
  return normalizeRoomAmenities(values, options);
}

export function roomAmenitySelections(values: readonly string[], options: readonly RoomAmenityOption[]): RoomAmenityOption[] {
  return normalizeRoomAmenities(values, options).map(id => roomAmenityOption(id, options) ?? {
    id, code: id, label: amenityLabel(id) || id, category: "Other", aliases: [id],
  });
}
