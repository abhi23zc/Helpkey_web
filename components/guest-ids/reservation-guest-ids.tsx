"use client";

import { useEffect, useState } from "react";
import { guestIdResponse } from "./guest-id-input";

export function ReservationGuestIds({ bookingId, audience }: { bookingId: string; audience: "admin" | "partner" }) {
  const base = `/api/guest-ids/reservations/${encodeURIComponent(bookingId)}?audience=${audience}`;
  const [adults, setAdults] = useState<{ index: number; name: string }[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetch(base, { cache: "no-store" }).then(guestIdResponse<{ adults: typeof adults }>)
      .then(result => { if (active) setAdults(result.adults); })
      .catch(() => { if (active) setError("Guest IDs could not be loaded."); });
    return () => { active = false; };
  }, [base]);
  return <div className="space-y-2 text-sm">
    {error && <p role="status">{error}</p>}
    {adults.map(adult => <div key={adult.index} className="rounded-lg border border-slate-200 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{adult.name} · Aadhaar uploaded</span>
        <button type="button" className="font-semibold underline" aria-expanded={open === adult.index} onClick={() => { setError(""); setOpen(open === adult.index ? null : adult.index); }}>
          {open === adult.index ? "Hide Aadhaar" : "View Aadhaar"}
        </button>
      </div>
      {open === adult.index && <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {(["front", "back"] as const).map(side => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={side} src={`${base}&index=${adult.index}&side=${side}`} alt={`Aadhaar ${side}`} className="max-h-80 w-full rounded object-contain" onError={() => setError("This guest ID is no longer available.")} />
        ))}
      </div>}
    </div>)}
  </div>;
}
