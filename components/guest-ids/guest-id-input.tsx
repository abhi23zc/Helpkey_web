"use client";

import { useEffect, useRef, useState } from "react";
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
  return <img ref={preview} alt={`Selected ${side} image`} className="mt-2 max-h-28 rounded object-contain" />;
}

export function GuestIdImages({ front, back, onChange }: {
  front?: File; back?: File; onChange: (side: "front" | "back", file?: File) => void;
}) {
  return <div className="grid gap-3 sm:grid-cols-2">
    {(["front", "back"] as const).map(side => {
      const file = side === "front" ? front : back;
      return <div key={side}>
        <label className="block text-xs font-semibold">{side === "front" ? "Front" : "Back"}
          <input type="file" accept="image/jpeg,image/png" onChange={event => onChange(side, event.target.files?.[0])} className="mt-1 block w-full text-xs" />
        </label>
        {file && <Preview file={file} side={side} />}
      </div>;
    })}
  </div>;
}

export function GuestIdInput({ choice, guests, onChange, onSaved }: {
  choice?: GuestIdChoice;
  guests: SavedGuest[];
  onChange: (choice: GuestIdChoice) => void;
  onSaved: (guest: SavedGuest) => void;
}) {
  const mode = choice?.mode ?? "in-person";
  return <div className="space-y-3 rounded-xl border border-slate-200 p-3 text-sm">
    <label className="block font-semibold">Guest ID
      <select className="mt-1 w-full rounded border border-slate-200 p-2" value={choice?.mode === "saved" ? choice.guest.id : mode} onChange={event => {
        const selected = guests.find(guest => guest.id === event.target.value);
        if (selected) onSaved(selected);
        else onChange(event.target.value === "upload" ? { mode: "upload", save: true } : { mode: "in-person" });
      }}>
        <option value="in-person">Show ID at check-in</option>
        <option value="upload">Upload Aadhaar images</option>
        {guests.map(guest => <option key={guest.id} value={guest.id}>Saved ID · {guest.name}</option>)}
      </select>
    </label>
    {choice?.mode === "upload" && <>
      <p className="text-xs text-slate-600">Choose the front and back. JPEG or PNG, up to 5 MB each.</p>
      <GuestIdImages front={choice.front} back={choice.back} onChange={(side, file) => onChange({ ...choice, [side]: file })} />
      <label className="flex items-center gap-2"><input type="checkbox" checked={choice.save} onChange={event => onChange({ ...choice, save: event.target.checked })} />Save for future bookings</label>
    </>}
  </div>;
}
