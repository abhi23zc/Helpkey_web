"use client";
import { useState } from "react";
import { ChevronDown, MessageSquarePlus } from "lucide-react";
import { unlistedRequestSchema } from "@/lib/stay/contracts";
import type { z } from "zod";
import { hotelTimeIso } from "./guest-input-fields";
import { DateTimeField } from "@/components/shared/date-picker";
export type UnlistedDraft = z.infer<typeof unlistedRequestSchema>;
export function UnlistedRequestForm({
  timezone,
  minDateTime,
  maxDateTime,
  disabled,
  onAdd,
}: {
  timezone: string;
  minDateTime?: string;
  maxDateTime?: string;
  disabled: boolean;
  onAdd: (v: UnlistedDraft) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [note, setNote] = useState(""),
    [when, setWhen] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--hk-border,#e7e4dc)] bg-white shadow-xs">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="unlisted-request-panel"
        className="flex w-full items-center justify-between gap-4 p-5 text-left transition hover:bg-slate-50/70 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <div className="flex items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#e8d9b5] bg-[#fbf7ee] text-[#785d1c]">
            <MessageSquarePlus className="h-4 w-4" />
          </div>
          <div>
            <span className="block text-sm font-bold text-[#0b1f3a]">
              Ask the hotel for something else
            </span>
            <span className="mt-0.5 block text-xs leading-5 text-slate-500">
              The hotel reviews requests manually. Availability and price are not
              confirmed.
            </span>
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
            open ? "rotate-180 text-[#0b1f3a]" : ""
          }`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          id="unlisted-request-panel"
          className="space-y-3 border-t border-slate-100 px-5 pt-4 pb-5"
        >
          <label className="block text-xs text-slate-600">
            Item or service *
            <input
              name="unlistedItemName"
              aria-label="Requested item or service"
              placeholder="e.g. Early check-in, baby crib, room fragrance"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 p-3 text-sm"
            />
          </label>
          <label className="block text-xs text-slate-600">
            Short note
            <textarea
              name="unlistedItemNote"
              placeholder="Any quantity, timing, or preparation preference..."
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm"
            />
          </label>
          <DateTimeField
            id="unlisted-request-when"
            label={`When needed · hotel time (${timezone}) *`}
            ariaLabel="Request needed time"
            value={when}
            minDateTime={minDateTime}
            maxDateTime={maxDateTime}
            disabled={disabled || busy}
            onChange={setWhen}
          />
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={disabled || busy}
            className="min-h-11 rounded-xl bg-[#0b1f3a] px-4 text-sm font-semibold text-white disabled:opacity-50"
            onClick={async () => {
              setError("");
              if (!when) {
                setError("Choose when you need this during your stay.");
                return;
              }
              const parsed = unlistedRequestSchema.safeParse({
                name,
                note,
                neededAt: hotelTimeIso(when, timezone),
              });
              if (!parsed.success) {
                setError(parsed.error.issues[0].message);
                return;
              }
              setBusy(true);
              try {
                await onAdd(parsed.data);
                setName("");
                setNote("");
                setWhen("");
                setOpen(false);
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "Unable to add request. Try again.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Saving…" : "Add request for hotel review"}
          </button>
        </div>
      )}
    </div>
  );
}
