"use client";

import { useMemo, useState } from "react";
import {
  ROOM_AMENITY_CATEGORIES, normalizeRoomAmenities, roomAmenityOption, roomAmenitySelections, validateCustomRoomAmenities,
  type RoomAmenityOption,
} from "@/lib/partner/room-amenities";
import type { ListingRoomType } from "./use-property-listing";

export function RoomAmenitiesEditor({ room, rooms, options, value, onChange, customValue, onCustomChange }: {
  room: ListingRoomType;
  rooms: ListingRoomType[];
  options: RoomAmenityOption[];
  value: string[];
  onChange: (value: string[]) => void;
  customValue: string[];
  onCustomChange: (value: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const [customName, setCustomName] = useState("");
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
  const sources = rooms.filter(source => source.id !== room.id);
  const addCustom = () => {
    try {
      onCustomChange(validateCustomRoomAmenities([...customValue, customName], selected, options));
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
        const next = normalizeRoomAmenities([...selected, ...supported], options);
        if (next.length + customValue.length > 50) { setCopyMessage("Copy would exceed 50 amenities. Remove some selections first."); return; }
        onChange(next);
        setCopyMessage(`Added amenities from ${source.name}. Review and save to apply.${supported.length < source.amenityIds.length ? " Unrecognized amenities were skipped." : ""}`);
      }} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
        <option value="">Choose a room type to merge its amenities</option>
        {sources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
      </select>
    </label>}
    {copyMessage && <p role="status" className="text-xs text-slate-600">{copyMessage}</p>}
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-slate-500">Select up to 50 amenities.</span>
      <button type="button" disabled={selected.length + customValue.length === 0} onClick={() => { onChange([]); onCustomChange([]); }} className="text-xs font-semibold text-slate-600 underline disabled:opacity-40">Clear all</button>
    </div>
    {ROOM_AMENITY_CATEGORIES.map(category => {
      const items = filtered.filter(option => option.category === category);
      if (!items.length) return null;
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
        </div>
      </fieldset>;
    })}
    {filtered.length === 0 && <p role="status" className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">No amenities match “{search}”. Try another name.</p>}
    <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4" aria-labelledby="custom-room-amenities">
      <h3 id="custom-room-amenities" className="text-sm font-bold text-[#061224]">Add your own amenity</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">Add a feature available in every {room.name} room. Guests will see it in the room details.</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="custom-room-amenity">Custom amenity name</label>
        <input id="custom-room-amenity" value={customName} maxLength={80} onChange={event => { setCustomName(event.target.value); setCustomError(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addCustom(); } }} placeholder="e.g. Window seat" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm focus:outline-2 focus:outline-offset-2 focus:outline-[#b78929]" />
        <button type="button" onClick={addCustom} className="min-h-11 rounded-xl bg-[#061224] px-4 text-sm font-bold text-white hover:bg-[#173454] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b78929]">Add amenity</button>
      </div>
      {customError && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{customError}</p>}
      {customValue.length > 0 && <ul className="mt-3 space-y-2" aria-label="Custom amenities">{customValue.map(name => <li key={name} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"><span className="min-w-0 break-words">{name} <span className="text-xs text-slate-500">· Custom</span></span><button type="button" aria-label={`Remove ${name}`} onClick={() => onCustomChange(customValue.filter(item => item !== name))} className="min-h-9 shrink-0 rounded-lg px-2 text-xs font-semibold text-slate-600 underline hover:text-rose-700">Remove</button></li>)}</ul>}
      <p className="mt-3 text-xs text-slate-500">Save amenities below to apply your changes.</p>
    </section>
  </div>;
}
