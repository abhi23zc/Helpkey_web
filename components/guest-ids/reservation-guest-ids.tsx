"use client";

import { useEffect, useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { guestIdResponse } from "./guest-id-input";

export function ReservationGuestIds({ bookingId, audience }: { bookingId: string; audience: "admin" | "partner" }) {
  const base = `/api/guest-ids/reservations/${encodeURIComponent(bookingId)}?audience=${audience}`;
  const [adults, setAdults] = useState<{ index: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [loadedImages, setLoadedImages] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    // Reset the loading indicator when the reservation being fetched changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetch(base, { cache: "no-store" }).then(guestIdResponse<{ adults: typeof adults }>)
      .then(result => { if (active) setAdults(result.adults); })
      .catch(() => { if (active) setError("Guest IDs could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [base]);

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading Aadhaar details"
        className="flex items-center justify-between gap-2 rounded-xl border border-[#e4ded2] bg-[#fdfcfa] px-3.5 py-2.5 text-xs text-[#68758c]"
      >
        <span className="inline-flex items-center gap-2 font-medium">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#c89b3c]" />
          <span>Checking Aadhaar ID…</span>
        </span>
        <span className="h-6 w-24 animate-pulse rounded-lg bg-[#ede7dc]" />
      </div>
    );
  }

  if (!error && adults.length === 0) return null;
  return <div className="space-y-2 text-xs">
    {error && <p role="status" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-800">{error}</p>}
    {adults.map(adult => <div key={adult.index} className="rounded-xl border border-[#e4ded2] bg-[#fdfcfa] px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-semibold text-[#061224]">
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{adult.name} · Aadhaar uploaded</span>
        </span>
        <button
          type="button"
          className="inline-flex items-center rounded-lg border border-[#e4ded2] bg-white px-2.5 py-1 text-xs font-bold text-[#061224] shadow-2xs hover:border-[#c89b3c] hover:bg-[#fbf5e8] transition cursor-pointer"
          aria-expanded={open === adult.index}
          onClick={() => { setError(""); setOpen(open === adult.index ? null : adult.index); }}
        >
          {open === adult.index ? "Hide Aadhaar" : "View Aadhaar"}
        </button>
      </div>
      {open === adult.index && <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(["front", "back"] as const).map(side => {
          const imageKey = `${adult.index}:${side}`;
          const isLoaded = Boolean(loadedImages[imageKey]);
          return (
            <div key={side} className="relative min-h-40 overflow-hidden rounded-lg border border-[#e4ded2] bg-white">
              {!isLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#faf8f4] text-[11px] font-semibold text-[#68758c]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#c89b3c]" />
                  <span className="capitalize">Loading {side}…</span>
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`${base}&index=${adult.index}&side=${side}`}
                alt={`Aadhaar ${side}`}
                className={`max-h-80 w-full object-contain transition-opacity duration-200 ${isLoaded ? "opacity-100" : "opacity-0"}`}
                onLoad={() => setLoadedImages(prev => ({ ...prev, [imageKey]: true }))}
                onError={() => {
                  setLoadedImages(prev => ({ ...prev, [imageKey]: true }));
                  setError("This guest ID is no longer available.");
                }}
              />
            </div>
          );
        })}
      </div>}
    </div>)}
  </div>;
}
