"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Archive, GripVertical, Loader2, Pencil, Plus, RotateCcw } from "lucide-react";
import { AmenityIcon, AMENITY_ICON_OPTIONS } from "@/lib/amenities/icons";
import type { AmenityScope } from "@/lib/amenities/catalog";
import { AMENITY_SCOPE_LABELS } from "@/lib/amenities/catalog";
import { Button, Card, CountPill, EmptyState, Notice, buttonClass, inputClass } from "./ui";

const endpoint = "/api/admin/amenities";
const queryKey = ["admin", "amenities"] as const;

type Category = {
  id: string;
  name: string;
  description: string;
  scope: AmenityScope;
  iconKey: string | null;
  sortOrder: number;
  status: "active" | "archived";
};

type Amenity = {
  id: string;
  code: string;
  name: string;
  aliases: string[];
  iconKey: string | null;
  status: "active" | "archived";
  allowedScopes: AmenityScope[];
  propertyCategoryId: string | null;
  roomCategoryId: string | null;
  propertySortOrder: number;
  roomSortOrder: number;
  usage: { properties: number; rooms: number };
};

type Catalog = { categories: Category[]; amenities: Amenity[] };

type CategoryForm = {
  id?: string;
  name: string;
  description: string;
  scope: AmenityScope;
  iconKey: string;
};

type AmenityForm = {
  id?: string;
  name: string;
  iconKey: string;
  aliases: string;
  propertyCategoryId: string;
  roomCategoryId: string;
};

async function request<T>(body?: unknown): Promise<T> {
  const response = await fetch(endpoint, body === undefined ? { cache: "no-store" } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Could not update the amenity catalog.");
  return result as T;
}

const categorySort = (a: Category, b: Category) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
const amenitySort = (scope: AmenityScope) => (a: Amenity, b: Amenity) =>
  (scope === "property" ? a.propertySortOrder : a.roomSortOrder) - (scope === "property" ? b.propertySortOrder : b.roomSortOrder)
  || a.name.localeCompare(b.name);

function amenityCategory(amenity: Amenity, scope: AmenityScope) {
  return scope === "property" ? amenity.propertyCategoryId : amenity.roomCategoryId;
}

function SortableCategory({ category, count, children }: { category: Category; count: number; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `category:${category.id}`,
    data: { type: "category", category },
  });
  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-[16px] border border-line bg-white p-4 ${isDragging ? "opacity-70 shadow-lg" : "shadow-card"}`}
    >
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <button
            type="button"
            className="mt-0.5 cursor-grab rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
            aria-label={`Reorder ${category.name} category`}
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ivory-50 text-navy-950">
            <AmenityIcon iconKey={category.iconKey} className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-bold text-ink">{category.name}<CountPill>{count}</CountPill></h3>
            {category.description && <p className="mt-0.5 text-xs text-muted">{category.description}</p>}
          </div>
        </div>
      </header>
      {children}
    </section>
  );
}

function SortableAmenity({ amenity, scope, onEdit, onArchive }: {
  amenity: Amenity;
  scope: AmenityScope;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `amenity:${amenity.id}`,
    data: { type: "amenity", amenity, scope },
  });
  const usage = scope === "property" ? amenity.usage.properties : amenity.usage.rooms;
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white px-2.5 py-2 ${isDragging ? "z-10 opacity-70 shadow-lg" : ""}`}
    >
      <button
        type="button"
        className="cursor-grab rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
        aria-label={`Reorder ${amenity.name}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <AmenityIcon iconKey={amenity.iconKey} className="h-4 w-4 shrink-0 text-gold-700" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{amenity.name}</p>
        <p className="truncate text-[11px] text-muted">
          <span className="font-mono">{amenity.code}</span>
          {amenity.allowedScopes.length > 1 ? " · Property and rooms" : ""}
          {usage > 0 ? ` · Used by ${usage} ${usage === 1 ? (scope === "property" ? "property" : "room") : (scope === "property" ? "properties" : "rooms")}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-1">
        <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-navy-950" aria-label={`Edit ${amenity.name}`} onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></button>
        <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-danger-bg hover:text-danger-ink" aria-label={`Archive ${amenity.name}`} onClick={onArchive}><Archive className="h-3.5 w-3.5" /></button>
      </div>
    </div>
  );
}

export function AdminAmenitiesCatalog() {
  const query = useQuery({ queryKey, queryFn: () => request<Catalog>() });
  const client = useQueryClient();
  const [scope, setScope] = useState<AmenityScope>("property");
  const [categoryForm, setCategoryForm] = useState<CategoryForm | null>(null);
  const [amenityForm, setAmenityForm] = useState<AmenityForm | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const data = query.data;
  const activeCategories = (data?.categories ?? []).filter(category => category.scope === scope && category.status === "active").sort(categorySort);
  const activeAmenities = (data?.amenities ?? []).filter(amenity => amenity.status === "active" && amenity.allowedScopes.includes(scope));
  const byCategory = new Map<string, Amenity[]>();
  for (const amenity of activeAmenities) {
    const id = amenityCategory(amenity, scope) ?? "uncategorized";
    byCategory.set(id, [...(byCategory.get(id) ?? []), amenity]);
  }
  for (const list of byCategory.values()) list.sort(amenitySort(scope));
  const archivedCategories = (data?.categories ?? []).filter(category => category.scope === scope && category.status === "archived");
  const archivedAmenities = (data?.amenities ?? []).filter(amenity => amenity.status === "archived" && amenity.allowedScopes.includes(scope));
  const activeCategoryIds = activeCategories.map(category => category.id);
  const activeCategoryOptions = (data?.categories ?? []).filter(category => category.scope === scope && category.status === "active");

  const setCatalog = (updater: (current: Catalog) => Catalog) => client.setQueryData<Catalog>(queryKey, current => current ? updater(current) : current);

  async function run(key: string, body: unknown, after?: () => void) {
    setError("");
    setBusy(key);
    try {
      await request(body);
      after?.();
      await query.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the amenity catalog.");
      await query.refetch();
    } finally {
      setBusy("");
    }
  }

  function startCategory(category?: Category, nextScope = scope) {
    setCategoryForm({
      id: category?.id,
      name: category?.name ?? "",
      description: category?.description ?? "",
      scope: category?.scope ?? nextScope,
      iconKey: category?.iconKey ?? "check",
    });
    setAmenityForm(null);
  }

  function startAmenity(amenity?: Amenity) {
    setAmenityForm({
      id: amenity?.id,
      name: amenity?.name ?? "",
      iconKey: amenity?.iconKey ?? "check",
      aliases: (amenity?.aliases ?? []).join(", "),
      propertyCategoryId: amenity?.propertyCategoryId ?? (scope === "property" ? activeCategoryOptions[0]?.id ?? "" : ""),
      roomCategoryId: amenity?.roomCategoryId ?? (scope === "room_type" ? activeCategoryOptions[0]?.id ?? "" : ""),
    });
    setCategoryForm(null);
  }

  function archiveCategory(category: Category) {
    const count = (byCategory.get(category.id) ?? []).length;
    if (count && !window.confirm(`${category.name} still contains ${count} ${count === 1 ? "amenity" : "amenities"}. Move them before archiving. Continue?`)) return;
    if (!count && !window.confirm(`Archive the ${category.name} category?`)) return;
    void run(`archive-category:${category.id}`, { action: "archive_category", id: category.id });
  }

  function archiveAmenity(amenity: Amenity) {
    const usage = scope === "property" ? amenity.usage.properties : amenity.usage.rooms;
    if (!window.confirm(`Archive ${amenity.name}?${usage ? ` ${usage} ${scope === "property" ? "properties" : "rooms"} already use it and will keep their saved value.` : ""}`)) return;
    void run(`archive-amenity:${amenity.id}`, { action: "archive_amenity", id: amenity.id });
  }

  function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || !data) return;
    const activeData = active.data.current;
    const overData = over.data.current;
    if (activeData?.type === "category") {
      if (overData?.type !== "category" || active.id === over.id) return;
      const oldIndex = activeCategoryIds.indexOf(activeData.category.id);
      const newIndex = activeCategoryIds.indexOf(overData.category.id);
      if (oldIndex < 0 || newIndex < 0) return;
      const ids = arrayMove(activeCategoryIds, oldIndex, newIndex);
      setCatalog(current => ({
        ...current,
        categories: current.categories.map(category => ids.includes(category.id) ? { ...category, sortOrder: ids.indexOf(category.id) } : category),
      }));
      void run("reorder-categories", { action: "reorder_categories", scope, ids });
      return;
    }
    if (activeData?.type !== "amenity") return;
    const moved: Amenity = activeData.amenity;
    const targetCategoryId = overData?.type === "amenity"
      ? amenityCategory(overData.amenity, scope)
      : overData?.type === "category" ? overData.category.id : null;
    if (!targetCategoryId || targetCategoryId === "uncategorized") return;
    const currentIds = (byCategory.get(targetCategoryId) ?? []).map(item => item.id);
    const sourceId = amenityCategory(moved, scope);
    const overId = overData?.type === "amenity" ? overData.amenity.id : null;
    const index = overId ? Math.max(0, currentIds.indexOf(overId)) : currentIds.length;
    const nextIds = currentIds.filter(id => id !== moved.id);
    nextIds.splice(index, 0, moved.id);
    if (sourceId === targetCategoryId && nextIds.join("|") === currentIds.join("|")) return;
    setCatalog(current => ({
      ...current,
      amenities: current.amenities.map(amenity => {
        const position = nextIds.indexOf(amenity.id);
        if (position < 0) return amenity;
        return {
          ...amenity,
          ...(scope === "property"
            ? { propertyCategoryId: targetCategoryId, propertySortOrder: position }
            : { roomCategoryId: targetCategoryId, roomSortOrder: position }),
        };
      }),
    }));
    if (sourceId !== targetCategoryId) {
      void run(`move:${moved.id}`, { action: "move_amenity", id: moved.id, scope, categoryId: targetCategoryId, ids: nextIds });
    } else {
      void run(`reorder:${targetCategoryId}`, { action: "reorder_amenities", scope, categoryId: targetCategoryId, ids: nextIds });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">Amenities</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Manage the property facilities and room amenities partners can choose. Names, categories and order appear exactly as configured here.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => startCategory(undefined)}><Plus className="h-4 w-4" />New category</Button>
          <Button variant="primary" onClick={() => startAmenity()}><Plus className="h-4 w-4" />New amenity</Button>
        </div>
      </div>

      <div role="tablist" aria-label="Amenity scope" className="flex gap-1 rounded-xl border border-line bg-white p-1">
        {(Object.keys(AMENITY_SCOPE_LABELS) as AmenityScope[]).map(value => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={scope === value}
            onClick={() => { setScope(value); setCategoryForm(null); setAmenityForm(null); }}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${scope === value ? "bg-navy-950 text-white" : "text-muted hover:bg-slate-50"}`}
          >
            {AMENITY_SCOPE_LABELS[value]}
          </button>
        ))}
      </div>

      {(error || query.error) && <Notice tone="danger">{error || (query.error instanceof Error ? query.error.message : "Could not load the amenity catalog.")}</Notice>}

      {categoryForm && (
        <Card title={categoryForm.id ? `Edit ${categoryForm.name}` : "New category"} subtitle="Category scope cannot be changed after creation.">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault();
            void run("save-category", {
              action: "save_category",
              ...(categoryForm.id ? { id: categoryForm.id } : {}),
              name: categoryForm.name,
              description: categoryForm.description,
              scope: categoryForm.scope,
              iconKey: categoryForm.iconKey || null,
            }, () => setCategoryForm(null));
          }}>
            <label className="text-xs font-semibold text-muted">Name
              <input required minLength={2} maxLength={80} className={inputClass} value={categoryForm.name} onChange={event => setCategoryForm({ ...categoryForm, name: event.target.value })} />
            </label>
            <label className="text-xs font-semibold text-muted">Scope
              <select className={inputClass} value={categoryForm.scope} disabled={Boolean(categoryForm.id)} onChange={event => setCategoryForm({ ...categoryForm, scope: event.target.value as AmenityScope })}>
                <option value="property">Property facilities</option>
                <option value="room_type">Room amenities</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-muted sm:col-span-2">Description
              <input className={inputClass} maxLength={300} value={categoryForm.description} onChange={event => setCategoryForm({ ...categoryForm, description: event.target.value })} />
            </label>
            <label className="text-xs font-semibold text-muted">Icon
              <select className={inputClass} value={categoryForm.iconKey} onChange={event => setCategoryForm({ ...categoryForm, iconKey: event.target.value })}>
                {AMENITY_ICON_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="primary" disabled={busy === "save-category"}>{busy === "save-category" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save category</Button>
              <Button variant="secondary" onClick={() => setCategoryForm(null)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      {amenityForm && (
        <Card title={amenityForm.id ? `Edit ${amenityForm.name}` : "New amenity"} subtitle="Amenity codes are permanent and hidden from partners. Add it to property facilities, room amenities, or both.">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault();
            void run("save-amenity", {
              action: "save_amenity",
              ...(amenityForm.id ? { id: amenityForm.id } : {}),
              name: amenityForm.name,
              iconKey: amenityForm.iconKey || null,
              aliases: amenityForm.aliases.split(",").map(value => value.trim()).filter(Boolean),
              propertyCategoryId: amenityForm.propertyCategoryId || null,
              roomCategoryId: amenityForm.roomCategoryId || null,
            }, () => setAmenityForm(null));
          }}>
            <label className="text-xs font-semibold text-muted">Name
              <input required minLength={2} maxLength={80} className={inputClass} value={amenityForm.name} onChange={event => setAmenityForm({ ...amenityForm, name: event.target.value })} />
            </label>
            <label className="text-xs font-semibold text-muted">Icon
              <select className={inputClass} value={amenityForm.iconKey} onChange={event => setAmenityForm({ ...amenityForm, iconKey: event.target.value })}>
                {AMENITY_ICON_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-muted">Property category
              <select className={inputClass} value={amenityForm.propertyCategoryId} onChange={event => setAmenityForm({ ...amenityForm, propertyCategoryId: event.target.value })}>
                <option value="">Not a property facility</option>
                {(data?.categories ?? []).filter(category => category.scope === "property" && category.status === "active").sort(categorySort).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-muted">Room category
              <select className={inputClass} value={amenityForm.roomCategoryId} onChange={event => setAmenityForm({ ...amenityForm, roomCategoryId: event.target.value })}>
                <option value="">Not a room amenity</option>
                {(data?.categories ?? []).filter(category => category.scope === "room_type" && category.status === "active").sort(categorySort).map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-muted sm:col-span-2">Legacy names and aliases (comma separated)
              <input className={inputClass} value={amenityForm.aliases} onChange={event => setAmenityForm({ ...amenityForm, aliases: event.target.value })} placeholder="e.g. WiFi, Wireless internet" />
            </label>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="primary" disabled={busy === "save-amenity"}>{busy === "save-amenity" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Save amenity</Button>
              <Button variant="secondary" onClick={() => setAmenityForm(null)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      {query.isPending ? <p className="text-sm text-muted">Loading amenities…</p> : !data ? null : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <div className="space-y-3">
            {activeCategories.length === 0 && <EmptyState title="No categories yet">Create a category before adding amenities.</EmptyState>}
            <SortableContext items={activeCategoryIds.map(id => `category:${id}`)} strategy={verticalListSortingStrategy}>
              {activeCategories.map(category => {
                const items = byCategory.get(category.id) ?? [];
                return (
                  <SortableCategory key={category.id} category={category} count={items.length}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted">{items.length} {items.length === 1 ? "amenity" : "amenities"}</p>
                      <div className="flex gap-1">
                        <button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-slate-100" onClick={() => startCategory(category)}>Edit</button>
                        <button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-danger-ink hover:bg-danger-bg" onClick={() => archiveCategory(category)} disabled={Boolean(busy)}>Archive</button>
                      </div>
                    </div>
                    <SortableContext items={items.map(item => `amenity:${item.id}`)} strategy={verticalListSortingStrategy}>
                      <div className="space-y-1.5">
                        {items.map(amenity => (
                          <SortableAmenity key={amenity.id} amenity={amenity} scope={scope} onEdit={() => startAmenity(amenity)} onArchive={() => archiveAmenity(amenity)} />
                        ))}
                        {items.length === 0 && <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-xs text-muted">Drag amenities here or add a new one.</p>}
                      </div>
                    </SortableContext>
                  </SortableCategory>
                );
              })}
            </SortableContext>
            {(byCategory.get("uncategorized") ?? []).length > 0 && (
              <section className="rounded-[16px] border border-warning/40 bg-warning-bg/40 p-4">
                <h3 className="text-sm font-bold text-warning-ink">Uncategorized</h3>
                <p className="mt-1 text-xs text-warning-ink">Edit these amenities and choose a category to make them available in the owner picker.</p>
                <div className="mt-3 space-y-1.5">
                  {(byCategory.get("uncategorized") ?? []).map(amenity => (
                    <div key={amenity.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-white px-3 py-2">
                      <span className="text-sm font-semibold">{amenity.name}</span>
                      <button type="button" className={buttonClass("secondary")} onClick={() => startAmenity(amenity)}>Edit</button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </DndContext>
      )}

      {data && (
        <div className="space-y-3">
          <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setShowArchived(value => !value)}>
            {showArchived ? "Hide" : "Show"} archived ({archivedCategories.length + archivedAmenities.length})
          </button>
          {showArchived && (
            <Card title="Archived" subtitle="Archived items stay readable on existing listings but cannot be newly selected.">
              <div className="space-y-2">
                {archivedCategories.map(category => (
                  <div key={category.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{category.name} <span className="text-xs font-normal text-muted">category</span></p>
                      <p className="text-xs text-muted">{category.description || "No description"}</p>
                    </div>
                    <Button variant="gold" disabled={busy === `restore-category:${category.id}`} onClick={() => void run(`restore-category:${category.id}`, { action: "restore_category", id: category.id })}><RotateCcw className="h-3.5 w-3.5" />Restore</Button>
                  </div>
                ))}
                {archivedAmenities.map(amenity => (
                  <div key={amenity.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">{amenity.name} <span className="text-xs font-normal text-muted">amenity</span></p>
                      <p className="truncate text-xs text-muted">{amenity.code}{amenity.usage.properties + amenity.usage.rooms > 0 ? ` · saved on ${amenity.usage.properties + amenity.usage.rooms} listings` : ""}</p>
                    </div>
                    <Button variant="gold" disabled={busy === `restore-amenity:${amenity.id}`} onClick={() => void run(`restore-amenity:${amenity.id}`, { action: "restore_amenity", id: amenity.id })}><RotateCcw className="h-3.5 w-3.5" />Restore</Button>
                  </div>
                ))}
                {!archivedCategories.length && !archivedAmenities.length && <p className="text-sm text-muted">Nothing archived for this tab.</p>}
              </div>
            </Card>
          )}
        </div>
      )}

      {(busy.startsWith("move:") || busy.startsWith("reorder:")) && (
        <p className="flex items-center gap-2 text-xs text-muted" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" />Saving order…</p>
      )}
      {categoryForm && <p className="text-xs text-muted">Tip: drag the handle next to a category to reorder categories.</p>}
      {amenityForm && <p className="text-xs text-muted">Tip: drag an amenity onto another category to move it there.</p>}
    </div>
  );
}
