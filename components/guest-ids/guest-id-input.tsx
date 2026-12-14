"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, ShieldCheck, Upload, X } from "lucide-react";
import type { GuestIdSelection } from "@/lib/guest-ids/contracts";

export type SavedGuest = { id: string; name: string };
export type GuestIdChoice = { mode: "in-person" } | { mode: "saved"; guest: SavedGuest } |
  { mode: "upload"; front?: File; back?: File; save: boolean };

export async function guestIdResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message || body.apiError?.message || "The guest ID request could not be completed.");
  return body;
}

export function uploadGuestId(name: string, front: File, back: File, save: boolean, replaceId?: string) {
  const body = new FormData();
  body.set("name", name);
  body.set("front", front);
  body.set("back", back);
  body.set("save", String(save));
  body.set("authorized", "true");
  if (replaceId) body.set("replaceId", replaceId);
  return fetch("/api/guest-ids", { method: "POST", body }).then(guestIdResponse<SavedGuest>);
}

export async function resolveGuestId(choice: GuestIdChoice | undefined, name: string): Promise<GuestIdSelection> {
  if (!choice || choice.mode === "in-person") return null;
  if (choice.mode === "saved") return { pairId: choice.guest.id, source: "saved" };
  if (!choice.front || !choice.back) throw new Error("Choose both Aadhaar images.");
  const result = await uploadGuestId(name, choice.front, choice.back, false);
  return { pairId: result.id, source: "upload", save: choice.save };
}

export function useSavedGuestIds(account: string | null = "profile") {
  const [data, setData] = useState<{ account: string; guests: SavedGuest[] }>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!account) return;
    let current = true;
    fetch("/api/guest-ids", { cache: "no-store" })
      .then(guestIdResponse<{ guests: SavedGuest[] }>)
      .then(result => { if (current) { setData({ account, guests: result.guests }); setError(""); } })
      .catch(cause => { if (current) setError(cause.message); });
    return () => { current = false; };
  }, [account, revision]);
  return { guests: account && data?.account === account ? data.guests : [], error: account ? error : "", reload: () => setRevision(value => value + 1) };
}

function Preview({ file, side }: { file: File; side: string }) {
  const preview = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = preview.current;
    if (!image) return;
    const object = URL.createObjectURL(file);
    image.src = object;
    return () => URL.revokeObjectURL(object);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={preview} alt={`Selected ${side} image`} className="h-11 w-16 shrink-0 rounded-lg border border-slate-200 bg-white object-cover" />;
}

export function GuestIdImages({ front, back, onChange }: {
  front?: File; back?: File; onChange: (side: "front" | "back", file?: File) => void;
}) {
  return <div className="grid grid-cols-1 gap-2.5">
    {(["front", "back"] as const).map(side => {
      const file = side === "front" ? front : back;
      const sideTitle = side === "front" ? "Aadhaar Front" : "Aadhaar Back";
      return (
        <div
          key={side}
          className={`flex items-center justify-between gap-3 rounded-xl border bg-white p-2.5 transition ${
            file
              ? "border-[#b48a3c]/60 bg-[#fbf7ee]/40"
              : "border-dashed border-slate-300 hover:border-[#000615] hover:bg-slate-50/70"
          }`}
        >
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
            <input
              type="file"
              accept="image/jpeg,image/png"
              aria-label={sideTitle}
              onChange={event => onChange(side, event.target.files?.[0])}
              className="sr-only"
            />
            {file ? (
              <Preview file={file} side={side} />
            ) : (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#e8d9b5] bg-[#fbf7ee] text-[#785d1c]">
                <Upload className="h-4 w-4" />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-xs font-bold text-[#000615]">
                {sideTitle}
                {file && <Check className="h-3.5 w-3.5 text-[#2f7d5c]" />}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-slate-600">
                {file ? file.name : "JPEG or PNG · up to 5 MB"}
              </span>
            </span>
            {!file && (
              <span className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#000615]">
                Upload
              </span>
            )}
          </label>
          {file && (
            <button
              type="button"
              aria-label={`Remove ${sideTitle}`}
              onClick={() => onChange(side, undefined)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      );
    })}
  </div>;
}

export function GuestIdInput({ choice, guests, onChange, onSaved }: {
  choice?: GuestIdChoice;
  guests: SavedGuest[];
  onChange: (choice: GuestIdChoice) => void;
  onSaved: (guest: SavedGuest) => void;
}) {
  const selectId = useId();
  const mode = choice?.mode ?? "in-person";
  return <div className="space-y-3 rounded-xl border border-[#e5e1d8] bg-slate-50/40 p-3.5 text-sm">
    <div>
      <label htmlFor={selectId} className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-700">
        <ShieldCheck className="h-3.5 w-3.5 text-[#785d1c]" />
        Guest ID
      </label>
      <div className="relative">
        <select
          id={selectId}
          name="guestIdMode"
          className="w-full appearance-none rounded-xl border border-[#e5e1d8] bg-white py-2.5 pl-3.5 pr-9 text-xs font-semibold text-[#141b2b] outline-none transition focus:border-[#000615] focus:ring-2 focus:ring-[#000615]/10 sm:text-sm"
          value={choice?.mode === "saved" ? choice.guest.id : mode}
          onChange={event => {
            const selected = guests.find(guest => guest.id === event.target.value);
            if (selected) onSaved(selected);
            else onChange(event.target.value === "upload" ? { mode: "upload", save: true } : { mode: "in-person" });
          }}
        >
          <option value="in-person">Show ID at check-in</option>
          <option value="upload">Upload Aadhaar images</option>
          {guests.map(guest => <option key={guest.id} value={guest.id}>Saved ID · {guest.name}</option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
      </div>
    </div>
    {choice?.mode === "upload" && <>
      <p className="text-xs text-slate-600">Choose the front and back. JPEG or PNG, up to 5 MB each.</p>
      <GuestIdImages front={choice.front} back={choice.back} onChange={(side, file) => onChange({ ...choice, [side]: file })} />
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
        <input
          type="checkbox"
          className="h-4 w-4 accent-[#000615]"
          checked={choice.save}
          onChange={event => onChange({ ...choice, save: event.target.checked })}
        />
        Save for future bookings
      </label>
    </>}
  </div>;
}
