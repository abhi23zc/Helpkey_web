"use client";

import { useState } from "react";
import { guestIdResponse } from "./guest-id-input";

type Result = { guests: { id: string; name: string; saved: boolean }[]; deletions: { id: string; deleted: boolean; acknowledged: boolean }[] };

export function PrivacyGuestIds({ requestId }: { requestId: string }) {
  const [uid, setUid] = useState("");
  const [searched, setSearched] = useState("");
  const [result, setResult] = useState<Result>();
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/api/admin/privacy-requests/${requestId}/guest-ids`;
  async function run(action?: "revoke" | "acknowledge", id?: string) {
    setBusy(true);
    setError("");
    try {
      if (action && searched === uid) await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, id, action, verified }),
      }).then(guestIdResponse);
      const data = await fetch(`${path}?uid=${encodeURIComponent(uid)}`, { cache: "no-store" }).then(guestIdResponse<Result>);
      setResult(data);
      setSearched(uid);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request could not be updated.");
    } finally { setBusy(false); }
  }
  return <details className="space-y-3 border-t pt-3 text-sm">
    <summary className="cursor-pointer font-semibold">Aadhaar permission withdrawal</summary>
    <label className="block">Verified booking account user ID
      <input value={uid} onChange={event => { setUid(event.target.value); setVerified(false); }} className="ml-2 rounded border p-1" />
    </label>
    <button type="button" className="underline" disabled={!uid || busy} onClick={() => void run()}>Find IDs or refresh deletion status</button>
    {error && <p role="alert">{error}</p>}
    {result && searched === uid && <div className="space-y-2">
      <label className="flex gap-2"><input type="checkbox" checked={verified} onChange={event => setVerified(event.target.checked)} />I verified the requester is entitled to withdraw permission for the selected ID.</label>
      {result.guests.map(guest => <p key={guest.id}>{guest.name} · {guest.saved ? "Saved" : "Booking only"} · {guest.id.slice(0, 8)} <button type="button" disabled={busy || !verified} className="underline" onClick={() => void run("revoke", guest.id)}>Revoke and delete</button></p>)}
      {result.deletions.map(row => <p key={row.id}>{row.id.slice(0, 8)} · {row.acknowledged ? "Acknowledged" : row.deleted ? "Deleted" : "Deletion queued"} {row.deleted && !row.acknowledged && <button type="button" disabled={busy || !verified} className="underline" onClick={() => void run("acknowledge", row.id)}>Record acknowledgment sent</button>}</p>)}
    </div>}
  </details>;
}
