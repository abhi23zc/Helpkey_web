"use client";

import { useState } from "react";
import { GuestIdImages, guestIdResponse, uploadGuestId, useSavedGuestIds } from "./guest-id-input";

export function SavedGuestIds() {
  const { guests, reload, error: loadError } = useSavedGuestIds();
  const [editing, setEditing] = useState<{ id?: string; name: string } | null>(null);
  const [images, setImages] = useState<{ front?: File; back?: File }>({});
  const [authorized, setAuthorized] = useState(false);
  const [removeId, setRemoveId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function change(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try { await action(); setEditing(null); setRemoveId(undefined); reload(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The change could not be saved."); }
    finally { setBusy(false); }
  }
  function edit(guest: { id?: string; name: string }) {
    setEditing(guest);
    setAuthorized(false);
    setImages({});
    setRemoveId(undefined);
  }
  return <section id="saved-guest-ids" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-bold">Saved Guest IDs</h2>
    <p className="text-sm text-slate-600">Choose a saved adult at checkout to reuse their Aadhaar images.</p>
    {(error || loadError) && <p role="alert" className="text-sm text-rose-700">{error || loadError}</p>}
    <ul className="divide-y divide-slate-200">
      {guests.map(guest => <li key={guest.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        <span className="flex-1 font-semibold">{guest.name}</span>
        <button type="button" className="underline" disabled={busy} onClick={() => edit(guest)}>Replace images</button>
        <button type="button" className="underline" disabled={busy} onClick={() => setRemoveId(guest.id)}>Remove</button>
        {removeId === guest.id && <div className="w-full rounded bg-slate-50 p-3">
          <p>Remove this ID from your account? Images shared with current bookings stay available until those stays end.</p>
          <button type="button" className="mt-2 mr-3 underline" disabled={busy} onClick={() => void change(() => fetch("/api/guest-ids", {
            method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: guest.id }),
          }).then(guestIdResponse))}>Confirm removal</button>
          <button type="button" className="underline" onClick={() => setRemoveId(undefined)}>Cancel</button>
        </div>}
      </li>)}
    </ul>
    {!editing ? <button type="button" className="rounded-xl bg-[#061224] px-4 py-2 text-sm font-semibold text-white" onClick={() => edit({ name: "" })}>Add guest ID</button> :
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        if (!authorized || !images.front || !images.back || busy) return;
        const { front, back } = images;
        void change(() => uploadGuestId(editing.name, front, back, true, editing.id));
      }}>
        <label className="block text-sm font-semibold">Adult guest name
          <input className="mt-1 block w-full rounded border border-slate-200 p-2" required minLength={2} maxLength={120} value={editing.name} readOnly={!!editing.id} onChange={event => setEditing({ name: event.target.value })} />
        </label>
        <GuestIdImages key={editing.id ?? "new"} {...images} onChange={(side, file) => setImages(current => ({ ...current, [side]: file }))} />
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={authorized} onChange={event => setAuthorized(event.target.checked)} />I have this adult’s permission to save both Aadhaar images in my account for future bookings.</label>
        <button type="submit" disabled={busy || !authorized || !images.front || !images.back} className="mr-3 rounded-xl bg-[#061224] px-4 py-2 text-sm text-white disabled:opacity-50">{busy ? "Saving…" : "Save guest ID"}</button>
        <button type="button" disabled={busy} onClick={() => setEditing(null)} className="text-sm underline">Cancel</button>
      </form>}
  </section>;
}
