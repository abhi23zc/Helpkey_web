"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import {
  ROOM_AMENITY_CATEGORIES, normalizeRoomAmenities, roomAmenityCategories, roomAmenityOption, roomAmenitySelections, validateCustomRoomAmenities,
  type RoomAmenityOption, type RoomAmenityCategory,
} from "@/lib/partner/room-amenities";
import type { ListingRoomType } from "./use-property-listing";

function CategoryPicker({ value, onChange, categories }: { value: RoomAmenityCategory; onChange: (value: RoomAmenityCategory) => void; categories: string[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => menuRef.current?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const matches = categories.filter(category => category.toLowerCase().includes(query.trim().toLowerCase()));
  const newCategory = query.trim().replace(/\s+/g, " ");
  const canCreate = newCategory.length >= 2 && newCategory.length <= 80 && !/[\u0000-\u001f\u007f]/.test(newCategory) && !categories.some(category => category.toLowerCase() === newCategory.toLowerCase());
  const choices = canCreate ? [...matches, newCategory] : matches;
  const choose = (category: RoomAmenityCategory) => { onChange(category); setQuery(""); setOpen(false); setActive(0); };
  return <div className="mt-3">
    <label htmlFor={`${id}-input`} className="block text-xs font-semibold text-slate-700">Category</label>
    <div className="relative mt-1.5" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setQuery(""); } }}>
      <div className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 focus-within:border-[#b78929] focus-within:ring-2 focus-within:ring-[#b78929]/20">
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
        <input id={`${id}-input`} role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && choices[active] ? `${id}-option-${active}` : undefined} autoComplete="off" maxLength={80} value={open ? query : value} placeholder="Search categories" onFocus={() => { setOpen(true); setQuery(""); setActive(0); }} onClick={() => { if (!open) { setOpen(true); setQuery(""); setActive(0); } }} onChange={event => { setQuery(event.target.value); setOpen(true); setActive(0); }} onKeyDown={event => {
          if (event.key === "ArrowDown") { event.preventDefault(); if (!open) { setOpen(true); setQuery(""); setActive(0); } else setActive(index => Math.max(0, Math.min(index + 1, choices.length - 1))); }
          else if (event.key === "ArrowUp") { event.preventDefault(); setActive(index => Math.max(index - 1, 0)); }
          else if (event.key === "Enter" && open) { event.preventDefault(); if (choices[active]) choose(choices[active]); }
          else if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); setQuery(""); }
        }} className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-slate-800 outline-none placeholder:text-slate-400 sm:text-sm" />
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </div>
      {open && <div ref={menuRef} className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
        <div id={`${id}-list`} role="listbox" aria-label="Categories">{matches.map((category, index) => <button key={category} id={`${id}-option-${index}`} role="option" aria-selected={category === value} type="button" onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(category)} className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm ${index === active ? "bg-slate-100 text-slate-900" : "text-slate-700"}`}><span>{category}</span>{category === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-700" />}</button>)}{canCreate && <button id={`${id}-option-${matches.length}`} role="option" aria-selected={false} type="button" onMouseDown={event => event.preventDefault()} onMouseEnter={() => setActive(matches.length)} onClick={() => choose(newCategory)} className={`flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-[#8a671d] ${active === matches.length ? "bg-slate-100" : ""}`}><span className="break-words">Create category “{newCategory}”</span></button>}</div>
        {!choices.length && <p role="status" className="px-3 py-3 text-sm text-slate-500">Enter at least 2 characters to create a category.</p>}
      </div>}
    </div>
  </div>;
}

export function RoomAmenitiesEditor({ room, rooms, options, value, onChange, customValue, onCustomChange, customCategories, onCustomCategoriesChange }: {
  room: ListingRoomType;
  rooms: ListingRoomType[];
  options: RoomAmenityOption[];
  value: string[];
  onChange: (value: string[]) => void;
  customValue: string[];
  onCustomChange: (value: string[]) => void;
  customCategories: Record<string, RoomAmenityCategory>;
  onCustomCategoriesChange: (value: Record<string, RoomAmenityCategory>) => void;
}) {
  const [search, setSearch] = useState("");
  const [customName, setCustomName] = useState("");
  const [customCategory, setCustomCategory] = useState<RoomAmenityCategory>("Other");
  const [customError, setCustomError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const selected = normalizeRoomAmenities(value, options);
  const choices = useMemo(() => {
    const all = new Map(options.map(option => [option.id, option]));
    // Unknown saved selections remain removable after they are unchecked.
    for (const option of roomAmenitySelections(room.amenityIds, options)) if (!all.has(option.id)) all.set(option.id, option);
    return [...all.values()];
  }, [options, room.amenityIds]);
  const filtered = choices.filter(option => `${option.label} ${option.code}`.toLowerCase().includes(search.trim().toLowerCase()));
  const configuredCategories = roomAmenityCategories(options);
  const categories = [...new Set([...(configuredCategories.length ? configuredCategories : ROOM_AMENITY_CATEGORIES), ...rooms.flatMap(item => Object.values(item.customAmenityCategories ?? {})), ...Object.values(customCategories), customCategory])];
  const sources = rooms.filter(source => source.id !== room.id);
  const addCustom = () => {
    try {
      const updated = validateCustomRoomAmenities([...customValue, customName], selected, options, room.customAmenities ?? []);
      onCustomChange(updated);
      onCustomCategoriesChange({ ...customCategories, [updated[updated.length - 1]]: customCategory });
      setCustomName("");
      setCustomError("");
    } catch (error) {
      setCustomError(error instanceof Error ? error.message : "Check the amenity name and try again.");
    }
  };

  return <div className="space-y-4">
    <div className="flex items-start justify-between gap-3">
      <p className="text-xs font-medium text-slate-500">Available in every {room.name} room.</p>
      <span aria-live="polite" className="shrink-0 text-xs font-bold text-[#b78929]">{selected.length + customValue.length} selected</span>
    </div>
    <label className="block text-xs font-semibold text-slate-700">Search amenities
      <input type="search" value={search} onChange={event => setSearch(event.target.value)}
        placeholder="Search by amenity name" className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
    </label>
    {sources.length > 0 && <label className="block text-xs font-semibold text-slate-700">Copy from room type
      <select value="" onChange={event => {
        const source = sources.find(item => item.id === event.target.value);
        if (!source) return;
        const supported = source.amenityIds.filter(id => roomAmenityOption(id, options));
        let next = normalizeRoomAmenities([...selected, ...supported], options);
        const custom = [...customValue];
        const categories = { ...customCategories };
        for (const name of source.customAmenities ?? []) {
          if (custom.some(item => item.toLocaleLowerCase() === name.toLocaleLowerCase())) continue;
          const preset = roomAmenityOption(name, options);
          if (preset) { next = normalizeRoomAmenities([...next, preset.id], options); continue; }
          custom.push(name);
          categories[name] = source.customAmenityCategories?.[name] ?? "Other";
        }
        if (next.length + custom.length > 50) { setCopyMessage("Copy would exceed 50 amenities. Remove some selections first."); return; }
        onChange(next);
        onCustomChange(custom);
        onCustomCategoriesChange(categories);
        setCopyMessage(`Added amenities from ${source.name}. Review and save to apply.${supported.length < source.amenityIds.length ? " Unrecognized amenities were skipped." : ""}`);
      }} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
        <option value="">Choose a room type to merge its amenities</option>
        {sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
      </select>
    </label>}
    {copyMessage && <p role="status" className="text-xs text-slate-600">{copyMessage}</p>}
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-slate-500">Select up to 50 amenities.</span>
      <button type="button" disabled={selected.length + customValue.length === 0} onClick={() => { onChange([]); onCustomChange([]); onCustomCategoriesChange({}); }} className="text-xs font-semibold text-slate-600 underline disabled:opacity-40">Clear all</button>
    </div>
    {categories.map(category => {
      const items = filtered.filter(option => option.category === category);
      const customItems = customValue.filter(name => (customCategories[name] ?? "Other") === category && name.toLowerCase().includes(search.trim().toLowerCase()));
      if (!items.length && !customItems.length) return null;
      return <fieldset key={category} className="space-y-2">
        <legend className="mb-2 text-xs font-bold text-slate-700">{category}</legend>
        <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
          {items.map(option => {
            const checked = selected.includes(option.id);
            return <label key={option.id} className={`flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${checked ? "border-[#061224] bg-[#edf3f8] text-[#061224]" : "border-slate-200 bg-white text-slate-700"}`}>
              <input type="checkbox" checked={checked} disabled={!checked && selected.length + customValue.length >= 50}
                onChange={() => onChange(checked ? selected.filter(id => id !== option.id) : [...selected, option.id])}
                className="h-4 w-4 shrink-0 accent-[#061224]" />
              <span className="break-words">{option.label}</span>
            </label>;
          })}
          {customItems.map(name => <div key={name} className="flex items-center justify-between gap-2 rounded-xl border border-[#061224] bg-[#edf3f8] px-3 py-2 text-xs font-semibold"><span className="break-words">{name} <span className="text-slate-500">· Custom</span></span><button type="button" aria-label={`Remove ${name}`} onClick={() => onCustomChange(customValue.filter(item => item !== name))} className="min-h-9 underline">Remove</button></div>)}
        </div>
      </fieldset>;
    })}
    {filtered.length === 0 && !customValue.some(name => name.toLowerCase().includes(search.trim().toLowerCase())) && <p role="status" className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">No amenities match “{search}”. Try another name.</p>}
    <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4" aria-labelledby="custom-room-amenities">
      <h3 id="custom-room-amenities" className="text-sm font-bold text-[#061224]">Add your own amenity</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">Add a feature available in every {room.name} room. Guests will see it in the room details.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="custom-room-amenity">Custom amenity name</label>
        <input id="custom-room-amenity" value={customName} maxLength={80} onChange={event => { setCustomName(event.target.value); setCustomError(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addCustom(); } }} placeholder="e.g. Window seat" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-2 focus:outline-offset-2 focus:outline-[#b78929]" />
        <button type="button" onClick={addCustom} className="min-h-11 rounded-xl bg-[#061224] px-4 text-sm font-bold text-white hover:bg-[#173454] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b78929]">Add amenity</button>
      </div>
      <CategoryPicker value={customCategory} onChange={setCustomCategory} categories={categories} />
      {customError && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{customError}</p>}
      {customValue.length > 0 && <ul className="mt-3 space-y-2" aria-label="Custom amenities">{customValue.map(name => <li key={name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"><span>{name}</span><label className="text-xs text-slate-600">Category for {name}<select aria-label={`Category for ${name}`} value={customCategories[name] ?? "Other"} onChange={event => onCustomCategoriesChange({ ...customCategories, [name]: event.target.value as RoomAmenityCategory })} className="ml-2 min-h-9 rounded-lg border border-slate-300 bg-white px-2">{categories.map(category => <option key={category}>{category}</option>)}</select></label></li>)}</ul>}
      <p className="mt-3 text-xs text-slate-500">New categories are saved with an amenity. Save amenities below to apply your changes.</p>
    </section>
  </div>;
}
