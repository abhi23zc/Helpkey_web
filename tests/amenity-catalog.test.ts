import { describe, expect, it } from "vitest";
import {
  buildPropertyAmenityOptions,
  catalogLabelMap,
  legacyPropertyAmenityOptions,
  propertyAmenityName,
  validatePropertyAmenities,
} from "@/lib/amenities/catalog";
import { BUILTIN_AMENITY_SEEDS } from "@/lib/amenities/catalog";
import { mergeDefaultAmenityCatalog, seedAmenityCatalog } from "@/lib/amenities/catalog-bootstrap";
import { roomAmenityReservedNames } from "@/lib/partner/room-amenities";

const categories = [
  { id: "cat-services", name: "Services", description: "", scope: "property" as const, iconKey: null, sortOrder: 2, status: "active" as const },
  { id: "cat-essentials", name: "Essentials", description: "", scope: "property" as const, iconKey: null, sortOrder: 1, status: "active" as const },
];

const entries = [
  { id: "doc-wifi", code: "wifi", name: "Fast Wi-Fi", aliases: ["WiFi"], iconKey: "wifi", status: "active", allowedScopes: ["property", "room_type"], propertyCategoryId: "cat-essentials", propertySortOrder: 2, roomCategoryId: "room-entertainment", roomSortOrder: 1 },
  { id: "doc-parking", code: "parking", name: "Secure parking", status: "active", allowedScopes: ["property"], propertyCategoryId: "cat-services", propertySortOrder: 1 },
  { id: "doc-old", code: "old_facility", name: "Old facility", status: "archived", allowedScopes: ["property"], propertyCategoryId: "cat-services", propertySortOrder: 0 },
];

describe("admin amenity catalog", () => {
  it("uses admin names and category order for property facilities", () => {
    const options = buildPropertyAmenityOptions(entries, categories);
    expect(options.map(option => option.name)).toEqual(["Fast Wi-Fi", "Secure parking"]);
    expect(options[0]).toMatchObject({ category: "Essentials", categoryId: "cat-essentials", iconKey: "wifi" });
  });

  it("keeps archived names resolvable for existing selections", () => {
    const labels = catalogLabelMap(entries);
    expect(labels.wifi).toBe("Fast Wi-Fi");
    expect(labels.wifi_fi).toBeUndefined();
    expect(labels.old_facility).toBe("Old facility");
    expect(propertyAmenityName("old_facility", buildPropertyAmenityOptions(entries, categories), labels)).toBe("Old facility");
  });

  it("normalizes legacy labels but only lets already-saved archived values survive", () => {
    const options = buildPropertyAmenityOptions(entries, categories);
    expect(validatePropertyAmenities(["Wi-Fi", "parking"], [], options)).toEqual(["doc-wifi", "doc-parking"]);
    expect(validatePropertyAmenities(["old_facility"], ["old_facility"], options)).toEqual(["old_facility"]);
    expect(() => validatePropertyAmenities(["old_facility"], [], options)).toThrow(/no longer available/);
  });

  it("falls back to the built-in property catalog before admins configure one", () => {
    const options = legacyPropertyAmenityOptions();
    expect(options.map(option => option.code)).toEqual(expect.arrayContaining(["wifi", "air_conditioning", "parking", "restaurant"]));
  });
});

describe("default amenity catalog", () => {
  it("exposes every built-in facility and room amenity before it is seeded", () => {
    const merged = mergeDefaultAmenityCatalog([], []);
    const property = buildPropertyAmenityOptions(merged.entries, merged.categories);
    expect(property.map(option => option.code)).toEqual(expect.arrayContaining([
      "wifi", "air_conditioning", "power_backup", "hot_water", "restaurant",
      "room_service", "parking", "lift", "airport_transfer", "spa", "gym", "swimming_pool",
    ]));
    expect(property.find(option => option.code === "wifi")).toMatchObject({
      name: "Wi-Fi",
      category: "Essentials",
      iconKey: "wifi",
    });
    expect(merged.categories.filter(category => category.scope === "room_type").map(category => category.name))
      .toEqual(expect.arrayContaining(["Comfort", "Bathroom", "Entertainment & connectivity", "Other"]));
  });

  it("keeps stored documents instead of duplicating them by code", () => {
    const merged = mergeDefaultAmenityCatalog(
      [{ id: "legacy-wifi", code: "wifi", name: "Hotel Wi-Fi", status: "active", allowedScopes: ["property"] }],
      [],
    );
    expect(merged.entries.filter(entry => entry.code === "wifi")).toHaveLength(1);
    expect(merged.entries.find(entry => entry.code === "wifi")?.id).toBe("legacy-wifi");
    expect(buildPropertyAmenityOptions(merged.entries, merged.categories).find(option => option.code === "wifi")?.name).toBe("Hotel Wi-Fi");
  });

  it("reserves built-in names for custom room amenities", () => {
    const reserved = roomAmenityReservedNames([]);
    expect(reserved).toEqual(expect.arrayContaining(["Wi-Fi", "wifi", "Air conditioning", "Spa", "Pool"]));
  });
});

type FakeDoc = { id: string; data: Record<string, unknown> };

function fakeStore(initial: { categories?: FakeDoc[]; amenities?: FakeDoc[] } = {}) {
  const docs: Record<string, FakeDoc[]> = {
    amenityCategories: initial.categories ?? [],
    amenities: initial.amenities ?? [],
  };
  const writes: Array<{ kind: "set" | "update"; path: string; data: Record<string, unknown> }> = [];
  const store = {
    collection(name: string) {
      return {
        limit: () => ({ get: async () => ({ docs: docs[name].map(doc => ({ id: doc.id, data: () => doc.data })) }) }),
        doc: (id: string) => ({ path: `${name}/${id}` }),
      };
    },
    batch: () => ({
      set: (ref: { path: string }, data: Record<string, unknown>) => { writes.push({ kind: "set", path: ref.path, data }); },
      update: (ref: { path: string }, data: Record<string, unknown>) => { writes.push({ kind: "update", path: ref.path, data }); },
      commit: async () => undefined,
    }),
  };
  return { store: store as unknown as Parameters<typeof seedAmenityCatalog>[0], writes };
}

describe("seedAmenityCatalog", () => {
  it("writes every default category and amenity when the store is empty", async () => {
    const { store, writes } = fakeStore();
    const report = await seedAmenityCatalog(store);
    expect(report.createdCategories).toHaveLength(10);
    expect(report.createdAmenities).toHaveLength(BUILTIN_AMENITY_SEEDS.length);
    expect(writes.filter(write => write.path.startsWith("amenityCategories/"))).toHaveLength(10);
    expect(writes.filter(write => write.path.startsWith("amenities/") && write.data.allowedScopes)).toHaveLength(BUILTIN_AMENITY_SEEDS.length);
    expect(writes.find(write => write.path === "amenities/wifi")?.data).toMatchObject({
      name: "Wi-Fi",
      allowedScopes: ["property", "room_type"],
    });
  });

  it("fills legacy amenities without overwriting admin values", async () => {
    const { store, writes } = fakeStore({
      amenities: [
        { id: "legacy-balcony", data: { code: "balcony", name: "Private balcony", category: "Extra Services", status: "active" } },
      ],
    });
    const report = await seedAmenityCatalog(store);
    expect(report.updatedAmenities).toContain("legacy-balcony");
    const patch = writes.find(write => write.path === "amenities/legacy-balcony");
    expect(patch?.data).toMatchObject({ allowedScopes: ["room_type"], roomCategoryName: "Comfort" });
    expect(patch?.data).not.toHaveProperty("name");
    expect(patch?.data).not.toHaveProperty("category");
    expect(writes.some(write => write.path === "amenities/balcony")).toBe(false);
  });

  it("does not write during a dry run", async () => {
    const { store, writes } = fakeStore();
    const report = await seedAmenityCatalog(store, { dryRun: true });
    expect(report.createdAmenities).toHaveLength(BUILTIN_AMENITY_SEEDS.length);
    expect(writes).toHaveLength(0);
  });
});
