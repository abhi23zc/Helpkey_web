import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { withApiHandler } from "@/lib/api/handler";
import { invalidatePublic } from "@/lib/api/cache";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import {
  AMENITY_SCOPES,
  amenityEntryAliases,
  amenityEntryScopes,
  catalogAmenityCode,
  type AmenityCatalogEntry,
  type AmenityCategoryRecord,
  type AmenityScope,
} from "@/lib/amenities/catalog";
import { amenityCategoriesFromDocs, amenityEntriesFromDocs } from "@/lib/amenities/catalog-server";
import {
  defaultAmenityCategories,
  defaultAmenityEntries,
  ensureAmenityCatalog,
  mergeDefaultAmenityCatalog,
} from "@/lib/amenities/catalog-bootstrap";

const options = { route: "/api/admin/amenities", auth: "strict", requireAuth: true, cache: "private" } as const;
const collection = () => adminDb.collection("amenities");
const categories = () => adminDb.collection("amenityCategories");
const idSchema = z.string().trim().min(1).max(200);
const scopeSchema = z.enum(AMENITY_SCOPES);
const nameSchema = z.string().trim().min(2).max(80).refine(value => !/[\u0000-\u001f\u007f]/.test(value), "Names cannot contain control characters.");
const aliasesSchema = z.array(z.string().trim().min(1).max(80)).max(20);

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save_category"),
    id: idSchema.optional(),
    name: nameSchema,
    description: z.string().trim().max(300).optional().default(""),
    scope: scopeSchema,
    iconKey: z.string().trim().max(40).nullable().optional(),
  }).strict(),
  z.object({ action: z.literal("archive_category"), id: idSchema }).strict(),
  z.object({ action: z.literal("restore_category"), id: idSchema }).strict(),
  z.object({ action: z.literal("reorder_categories"), scope: scopeSchema, ids: z.array(idSchema).max(300) }).strict(),
  z.object({
    action: z.literal("save_amenity"),
    id: idSchema.optional(),
    name: nameSchema,
    iconKey: z.string().trim().max(40).nullable().optional(),
    aliases: aliasesSchema.optional(),
    propertyCategoryId: idSchema.nullable().optional(),
    roomCategoryId: idSchema.nullable().optional(),
  }).strict(),
  z.object({ action: z.literal("archive_amenity"), id: idSchema }).strict(),
  z.object({ action: z.literal("restore_amenity"), id: idSchema }).strict(),
  z.object({ action: z.literal("reorder_amenities"), scope: scopeSchema, categoryId: idSchema, ids: z.array(idSchema).min(1).max(500) }).strict(),
  z.object({ action: z.literal("move_amenity"), id: idSchema, scope: scopeSchema, categoryId: idSchema, ids: z.array(idSchema).min(1).max(500) }).strict(),
]);

type CategoryDoc = AmenityCategoryRecord;
type AmenityDoc = AmenityCatalogEntry;

function scopeField(scope: AmenityScope) {
  return scope === "property" ? "propertySortOrder" : "roomSortOrder";
}

function categoryField(scope: AmenityScope) {
  return scope === "property" ? "propertyCategoryId" : "roomCategoryId";
}

function categoryNameField(scope: AmenityScope) {
  return scope === "property" ? "propertyCategoryName" : "roomCategoryName";
}

function categoryName(category: CategoryDoc | undefined) {
  return category?.name ?? "Other";
}

async function readCatalog() {
  const [categorySnapshot, amenitySnapshot] = await Promise.all([
    categories().limit(500).get(),
    collection().limit(1000).get(),
  ]);
  return {
    categoryDocs: categorySnapshot.docs,
    amenityDocs: amenitySnapshot.docs,
    categories: amenityCategoriesFromDocs(categorySnapshot.docs),
    amenities: amenityEntriesFromDocs(amenitySnapshot.docs),
  };
}

function duplicateName(name: string, values: readonly string[]) {
  const key = name.trim().toLocaleLowerCase();
  return values.some(value => value.trim().toLocaleLowerCase() === key);
}

function assertCategoryScope(category: CategoryDoc | undefined, scope: AmenityScope) {
  if (!category || category.status !== "active" || category.scope !== scope) {
    throw new Error("Choose an active category for this scope.");
  }
}

function nextOrder(amenities: readonly AmenityDoc[], scope: AmenityScope, categoryId: string | null) {
  if (!categoryId) return 0;
  return amenities
    .filter(entry => amenityEntryScopes(entry).includes(scope))
    .filter(entry => (entry[categoryField(scope) as keyof AmenityDoc] as unknown) === categoryId)
    .reduce((max, entry) => {
      const value = entry[scope === "property" ? "propertySortOrder" : "roomSortOrder"];
      return Math.max(max, typeof value === "number" ? value + 1 : 0);
    }, 0);
}

async function updateCategoryAmenityNames(
  categoryId: string,
  scope: AmenityScope,
  name: string,
) {
  const amenities = (await collection().where(categoryField(scope), "==", categoryId).limit(1000).get()).docs;
  if (!amenities.length) return;
  const batch = adminDb.batch();
  for (const doc of amenities) {
    const data = doc.data();
    const roomId = typeof data.roomCategoryId === "string" ? data.roomCategoryId : null;
    const propertyId = typeof data.propertyCategoryId === "string" ? data.propertyCategoryId : null;
    const roomName = scope === "room_type" ? name : (typeof data.roomCategoryName === "string" ? data.roomCategoryName : null);
    const propertyName = scope === "property" ? name : (typeof data.propertyCategoryName === "string" ? data.propertyCategoryName : null);
    batch.update(doc.ref, {
      [categoryNameField(scope)]: name,
      ...(roomId ? { category: roomName ?? name } : propertyId ? { category: propertyName ?? name } : {}),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: "admin",
    });
  }
  await batch.commit();
}

async function saveCategory(input: Extract<z.infer<typeof command>, { action: "save_category" }>, uid: string) {
  const { categoryDocs, categories: allCategories } = await readCatalog();
  const existing = input.id ? categoryDocs.find(doc => doc.id === input.id) : undefined;
  if (input.id && !existing) {
    // Default categories are merged into reads before the seed write lands.
    const seeded = defaultAmenityCategories().find(category => category.id === input.id);
    if (!seeded) throw new Error("Category not found.");
    if (seeded.scope !== input.scope) throw new Error("A category cannot change scope after it is created.");
  }
  const existingData = existing?.data() ?? {};
  if (existing && existingData.scope !== input.scope) throw new Error("A category cannot change scope after it is created.");
  if (duplicateName(input.name, allCategories.filter(category => category.scope === input.scope && category.id !== input.id && category.status === "active").map(category => category.name))) {
    throw new Error("A category with this name already exists.");
  }
  const ref = input.id ? categories().doc(input.id) : categories().doc();
  const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: uid };
  if (existing) {
    await ref.update({ name: input.name, description: input.description, iconKey: input.iconKey ?? null, ...audit });
    if (input.name !== categoryName(allCategories.find(category => category.id === input.id))) {
      await updateCategoryAmenityNames(ref.id, input.scope, input.name);
    }
  } else {
    const sortOrder = allCategories.filter(category => category.scope === input.scope).reduce((max, category) => Math.max(max, category.sortOrder + 1), 0);
    await ref.create({
      name: input.name,
      description: input.description,
      scope: input.scope,
      iconKey: input.iconKey ?? null,
      sortOrder,
      status: "active",
      createdAt: FieldValue.serverTimestamp(),
      createdBy: uid,
      ...audit,
    });
  }
  return ref.id;
}

async function archiveCategory(id: string, uid: string) {
  const { categoryDocs, amenities: allAmenities } = await readCatalog();
  const doc = categoryDocs.find(category => category.id === id);
  if (!doc) throw new Error("Category not found.");
  const scope = doc.data().scope === "property" ? "property" : "room_type";
  const inUse = allAmenities.filter(entry =>
    (entry[categoryField(scope) as keyof AmenityDoc] as unknown) === id && entry.status !== "archived",
  ).length;
  if (inUse) throw new Error(`Move or archive the ${inUse} ${inUse === 1 ? "amenity" : "amenities"} in this category first.`);
  await doc.ref.update({ status: "archived", updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
}

async function restoreCategory(id: string, uid: string) {
  const doc = await categories().doc(id).get();
  if (!doc.exists) throw new Error("Category not found.");
  await doc.ref.update({ status: "active", updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
}

async function reorderCategories(input: Extract<z.infer<typeof command>, { action: "reorder_categories" }>, uid: string) {
  const { categories: allCategories } = await readCatalog();
  const valid = new Map(allCategories.filter(category => category.scope === input.scope).map(category => [category.id, category]));
  if (!input.ids.every(id => valid.has(id))) throw new Error("A category is no longer available. Reload and try again.");
  const batch = adminDb.batch();
  input.ids.forEach((id, index) => batch.update(categories().doc(id), { sortOrder: index, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }));
  await batch.commit();
}

async function saveAmenity(input: Extract<z.infer<typeof command>, { action: "save_amenity" }>, uid: string) {
  const { amenityDocs, categories: allCategories } = await readCatalog();
  const existingDoc = input.id ? amenityDocs.find(doc => doc.id === input.id) : undefined;
  // Default amenities are merged into reads before the seed write lands, so an
  // edit can be the first write for a `builtin_*` document.
  if (input.id && !existingDoc && !defaultAmenityEntries().some(entry => entry.id === input.id)) {
    throw new Error("Amenity not found.");
  }
  const existing = existingDoc ? amenityEntriesFromDocs([existingDoc])[0] : null;
  // Metadata to inherit when the seeded document itself has not been written yet.
  const inherited = existing ?? (input.id ? defaultAmenityEntries().find(entry => entry.id === input.id) ?? null : null);
  const propertyCategoryId = input.propertyCategoryId !== undefined
    ? input.propertyCategoryId
    : (inherited?.propertyCategoryId as string | null | undefined) ?? null;
  const roomCategoryId = input.roomCategoryId !== undefined
    ? input.roomCategoryId
    : (inherited?.roomCategoryId as string | null | undefined) ?? null;
  const propertyCategory = propertyCategoryId ? allCategories.find(category => category.id === propertyCategoryId) : undefined;
  const roomCategory = roomCategoryId ? allCategories.find(category => category.id === roomCategoryId) : undefined;
  if (propertyCategoryId) assertCategoryScope(propertyCategory, "property");
  if (roomCategoryId) assertCategoryScope(roomCategory, "room_type");
  const scopes: AmenityScope[] = [];
  if (propertyCategoryId) scopes.push("property");
  if (roomCategoryId) scopes.push("room_type");
  if (!scopes.length) throw new Error("Choose at least one category for the amenity.");

  const aliases = [...new Set((input.aliases ?? (inherited?.aliases as string[] | undefined) ?? []).map(value => value.trim()).filter(Boolean))];
  const candidateKeys = new Set([input.name, ...aliases].map(value => value.trim().toLocaleLowerCase()));
  for (const doc of amenityDocs) {
    if (doc.id === input.id) continue;
    const other = amenityEntriesFromDocs([doc])[0];
    const keys = new Set(amenityEntryAliases(other).map(value => value.toLocaleLowerCase()));
    if ([...candidateKeys].some(key => keys.has(key))) throw new Error("An amenity with this name or alias already exists.");
  }

  const usedCodes = new Set(amenityDocs.map(doc => String(doc.data().code ?? "").trim().toLowerCase()).filter(Boolean));
  const code = inherited && typeof inherited.code === "string" && inherited.code.trim()
    ? inherited.code.trim()
    : catalogAmenityCode(input.name, usedCodes);
  const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: uid };
  const ref = input.id ? collection().doc(input.id) : collection().doc();
  const data = {
    name: input.name,
    aliases,
    iconKey: input.iconKey ?? (inherited?.iconKey as string | null | undefined) ?? null,
    allowedScopes: scopes,
    scope: scopes.length === 1 ? scopes[0] : null,
    propertyCategoryId: propertyCategoryId ?? null,
    propertyCategoryName: propertyCategory ? propertyCategory.name : null,
    roomCategoryId: roomCategoryId ?? null,
    roomCategoryName: roomCategory ? roomCategory.name : null,
    category: roomCategory?.name ?? propertyCategory?.name ?? "Other",
    ...audit,
  };
  if (existing) {
    const propertyChanged = propertyCategoryId !== (existing.propertyCategoryId ?? null);
    const roomChanged = roomCategoryId !== (existing.roomCategoryId ?? null);
    await ref.update({
      ...data,
      ...(propertyChanged && propertyCategoryId ? { propertySortOrder: nextOrder(amenityEntriesFromDocs(amenityDocs.filter(doc => doc.id !== ref.id)), "property", propertyCategoryId) } : {}),
      ...(roomChanged && roomCategoryId ? { roomSortOrder: nextOrder(amenityEntriesFromDocs(amenityDocs.filter(doc => doc.id !== ref.id)), "room_type", roomCategoryId) } : {}),
    });
  } else {
    const existingEntries = amenityEntriesFromDocs(amenityDocs);
    await ref.create({
      ...data,
      code,
      isCustom: false,
      status: "active",
      propertySortOrder: propertyCategoryId ? nextOrder(existingEntries, "property", propertyCategoryId) : 0,
      roomSortOrder: roomCategoryId ? nextOrder(existingEntries, "room_type", roomCategoryId) : 0,
      createdAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });
  }
  return ref.id;
}

async function archiveAmenity(id: string, uid: string) {
  const { amenities: allAmenities, amenityDocs } = await readCatalog();
  const entry = allAmenities.find(item => item.id === id);
  const doc = amenityDocs.find(item => item.id === id);
  if (!entry || !doc) throw new Error("Amenity not found.");
  if (entry.status === "archived") return;
  if (amenityEntryScopes(entry).includes("property")) {
    const remaining = allAmenities.filter(item => item.id !== id && item.status !== "archived" && amenityEntryScopes(item).includes("property")).length;
    if (!remaining) throw new Error("Keep at least one active property facility so partners can submit listings.");
  }
  await doc.ref.update({ status: "archived", updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
}

async function restoreAmenity(id: string, uid: string) {
  const { amenities: allAmenities, categories: allCategories } = await readCatalog();
  const entry = allAmenities.find(item => item.id === id);
  if (!entry) throw new Error("Amenity not found.");
  for (const scope of amenityEntryScopes(entry)) {
    const categoryId = entry[categoryField(scope) as keyof AmenityDoc] as string | null | undefined;
    if (!categoryId) continue;
    const category = allCategories.find(item => item.id === categoryId);
    if (!category || category.scope !== scope || category.status !== "active") {
      throw new Error("Restore the category before restoring this amenity.");
    }
  }
  await collection().doc(id).update({ status: "active", updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
}

async function reorderAmenities(input: Extract<z.infer<typeof command>, { action: "reorder_amenities" }>, uid: string) {
  const { amenities: allAmenities, categoryDocs } = await readCatalog();
  const category = categoryDocs.find(doc => doc.id === input.categoryId);
  if (!category) throw new Error("Category not found.");
  const scope = category.data().scope === "property" ? "property" : "room_type";
  if (scope !== input.scope) throw new Error("Category scope changed. Reload and try again.");
  const byId = new Map(allAmenities.map(item => [item.id, item]));
  if (!input.ids.every(id => {
    const entry = byId.get(id);
    return entry && entry.status !== "archived"
      && amenityEntryScopes(entry).includes(input.scope)
      && (entry[categoryField(input.scope) as keyof AmenityDoc] as unknown) === input.categoryId;
  })) throw new Error("Amenities changed in another tab. Reload and try again.");
  const batch = adminDb.batch();
  input.ids.forEach((id, index) => batch.update(collection().doc(id), { [scopeField(input.scope)]: index, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }));
  await batch.commit();
}

async function moveAmenity(input: Extract<z.infer<typeof command>, { action: "move_amenity" }>, uid: string) {
  const { amenities: allAmenities, categoryDocs } = await readCatalog();
  const categoryDoc = categoryDocs.find(doc => doc.id === input.categoryId);
  if (!categoryDoc) throw new Error("Category not found.");
  const category = amenityCategoriesFromDocs([categoryDoc])[0];
  assertCategoryScope(category, input.scope);
  const byId = new Map(allAmenities.map(item => [item.id, item]));
  const moved = byId.get(input.id);
  if (!moved || moved.status === "archived") throw new Error("Amenity not found.");
  if (!amenityEntryScopes(moved).includes(input.scope)) throw new Error("This amenity cannot be used for that scope.");
  if (!input.ids.includes(input.id)) throw new Error("The moved amenity must be included in the new order.");
  for (const id of input.ids) {
    const entry = byId.get(id);
    if (!entry || entry.status === "archived") throw new Error("An amenity is no longer available. Reload and try again.");
    if (!amenityEntryScopes(entry).includes(input.scope)) throw new Error("An amenity does not belong to this scope.");
    if (id !== input.id && (entry[categoryField(input.scope) as keyof AmenityDoc] as unknown) !== input.categoryId) {
      throw new Error("Amenities changed in another tab. Reload and try again.");
    }
  }
  const batch = adminDb.batch();
  batch.update(collection().doc(input.id), {
    [categoryField(input.scope)]: input.categoryId,
    [categoryNameField(input.scope)]: category.name,
    category: input.scope === "room_type" ? category.name : (moved.roomCategoryName ?? category.name),
    [scopeField(input.scope)]: input.ids.indexOf(input.id),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: uid,
  });
  input.ids.filter(id => id !== input.id).forEach((id, index) => {
    batch.update(collection().doc(id), { [scopeField(input.scope)]: index < input.ids.indexOf(input.id) ? index : index + 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
  });
  await batch.commit();
}

export const GET = withApiHandler(async () => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  if (!user.isActive || !user.roles.includes("admin")) return Response.json({ error: "FORBIDDEN" }, { status: 403 });

  await ensureAmenityCatalog(adminDb).catch(() => undefined);
  const { categories, amenities } = await readCatalog();
  const { categories: allCategories, entries: mergedAmenities } = mergeDefaultAmenityCatalog(amenities, categories);
  const [propertySnapshot, roomSnapshot] = await Promise.all([
    adminDb.collection("properties").select("amenityIds").limit(1000).get(),
    adminDb.collection("roomTypes").select("amenityIds").limit(1000).get(),
  ]);
  const propertyUsage = new Map<string, number>();
  const roomUsage = new Map<string, number>();
  for (const doc of propertySnapshot.docs) {
    const ids = Array.isArray(doc.data().amenityIds) ? doc.data().amenityIds : [];
    for (const id of ids) if (typeof id === "string") propertyUsage.set(id, (propertyUsage.get(id) ?? 0) + 1);
  }
  for (const doc of roomSnapshot.docs) {
    const ids = Array.isArray(doc.data().amenityIds) ? doc.data().amenityIds : [];
    for (const id of ids) if (typeof id === "string") roomUsage.set(id, (roomUsage.get(id) ?? 0) + 1);
  }

  return Response.json({
    categories: allCategories.sort((a, b) => a.scope.localeCompare(b.scope) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    amenities: mergedAmenities.map(entry => {
      const scopes = amenityEntryScopes(entry);
      return {
        id: entry.id,
        code: typeof entry.code === "string" ? entry.code : entry.id,
        name: typeof entry.name === "string" ? entry.name : entry.id,
        aliases: Array.isArray(entry.aliases) ? entry.aliases : [],
        iconKey: typeof entry.iconKey === "string" ? entry.iconKey : null,
        status: entry.status === "archived" ? "archived" : "active",
        allowedScopes: scopes,
        propertyCategoryId: typeof entry.propertyCategoryId === "string" ? entry.propertyCategoryId : null,
        roomCategoryId: typeof entry.roomCategoryId === "string" ? entry.roomCategoryId : null,
        propertySortOrder: typeof entry.propertySortOrder === "number" ? entry.propertySortOrder : 0,
        roomSortOrder: typeof entry.roomSortOrder === "number" ? entry.roomSortOrder : 0,
        usage: { properties: propertyUsage.get(entry.id) ?? 0, rooms: roomUsage.get(entry.id) ?? 0 },
      };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  });
}, options);

export const POST = withApiHandler(async (request: Request) => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  if (!user.isActive || !user.roles.includes("admin")) return Response.json({ error: "FORBIDDEN" }, { status: 403 });
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Check the catalog details." }, { status: 422 });
  const input = parsed.data;
  try {
    let id: string | undefined;
    if (input.action === "save_category") id = await saveCategory(input, user.uid);
    else if (input.action === "archive_category") await archiveCategory(input.id, user.uid);
    else if (input.action === "restore_category") await restoreCategory(input.id, user.uid);
    else if (input.action === "reorder_categories") await reorderCategories(input, user.uid);
    else if (input.action === "save_amenity") id = await saveAmenity(input, user.uid);
    else if (input.action === "archive_amenity") await archiveAmenity(input.id, user.uid);
    else if (input.action === "restore_amenity") await restoreAmenity(input.id, user.uid);
    else if (input.action === "reorder_amenities") await reorderAmenities(input, user.uid);
    else if (input.action === "move_amenity") await moveAmenity(input, user.uid);
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");
    return Response.json({ ok: true, ...(id ? { id } : {}) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Could not update the amenity catalog." }, { status: 422 });
  }
}, options);
