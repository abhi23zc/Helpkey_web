"use client";

import { PartnerDatePicker } from "./partner-date-picker";
import { useEffect, useState } from "react";
import { resolveLocal } from "@/lib/booking/domain";
import { requestJson } from "@/lib/partner/upload-client";
import {
  AlertCircle,
  Ban,
  CalendarDays,
  Clock3,
  Loader2,
  Plus,
  Wrench,
} from "lucide-react";

type CalendarView = {
  capacity: number;
  calendar: {
    reserved?: Record<string, number>;
    blocked?: Record<string, number>;
    stopSell?: boolean;
  };
  blocks: {
    id: string;
    reason: string;
    quantity: number;
    startAt: string;
    endAt: string;
  }[];
};

const fieldInputClass =
  "mt-1.5 block w-full min-w-0 h-10 rounded-xl border border-slate-200/90 bg-white px-3 text-xs sm:text-sm font-semibold text-[#061224] placeholder:font-normal placeholder:text-slate-400 outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15";

export function CapacityControls({
  propertyId,
  roomTypeId,
  timezone,
}: {
  propertyId: string;
  roomTypeId: string;
  timezone: string;
}) {
  const [date, setDate] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("date") || "",
  );
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState("");
  const [view, setView] = useState<CalendarView | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [stopSellSaving, setStopSellSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const url = `/api/partner/properties/${propertyId}/inventory-blocks`;

  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    fetch(`${url}?${new URLSearchParams({ roomTypeId, date })}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return body;
      })
      .then(setView)
      .catch((error) => {
        if (error.name !== "AbortError") setMessage(error.message);
      });
    return () => controller.abort();
  }, [date, roomTypeId, url, version]);

  const mutate = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setVersion((n) => n + 1);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to save inventory",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleStopSell = async (nextStopSell: boolean) => {
    const previousStopSell = view?.calendar.stopSell ?? false;
    setMessage("");
    setStopSellSaving(true);
    setView((prev) =>
      prev
        ? {
            ...prev,
            calendar: {
              ...prev.calendar,
              stopSell: nextStopSell,
            },
          }
        : prev,
    );
    try {
      await requestJson(
        url,
        { roomTypeId, date, stopSell: nextStopSell },
        "PATCH",
      );
      setVersion((n) => n + 1);
    } catch (error) {
      setView((prev) =>
        prev
          ? {
              ...prev,
              calendar: {
                ...prev.calendar,
                stopSell: previousStopSell,
              },
            }
          : prev,
      );
      setMessage(
        error instanceof Error ? error.message : "Unable to save inventory",
      );
    } finally {
      setStopSellSaving(false);
    }
  };

  const reservedSlotCount = view
    ? Object.keys(view.calendar.reserved ?? {}).filter(
        (key) => (view.calendar.reserved?.[key] ?? 0) > 0,
      ).length
    : 0;
  const isStopSell = view?.calendar.stopSell ?? false;
  const canAddBlock = !busy && reason.trim().length >= 3;

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-4 shadow-2xs">
      {/* Section Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50/80 border border-amber-200/60 text-[#c89b3c]">
            <CalendarDays className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#061224] leading-tight">
              Time-based availability and maintenance
            </h3>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">
              Pause sales or hold rooms offline for a specific date &amp; time
            </p>
          </div>
        </div>
      </div>

      {/* Date Picker */}
      <label className="block text-xs font-semibold text-slate-700">
        Property-local date ({timezone})
        <PartnerDatePicker
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={fieldInputClass}
        />
      </label>

      {date && (
        <div className="space-y-4">
          {view && (
            <>
              {/* Compact Capacity Summary Strip */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tabular-nums">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-slate-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {view.capacity} {view.capacity === 1 ? "room" : "rooms"} total
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-slate-600">
                  <Clock3 className="h-3 w-3 text-slate-400" />
                  {reservedSlotCount} reserved{" "}
                  {reservedSlotCount === 1 ? "slot" : "slots"}
                </span>
              </div>

              {/* Stop-Sell Toggle Card */}
              <label
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-all cursor-pointer select-none ${
                  isStopSell
                    ? "border-rose-200 bg-rose-50/70 text-rose-950"
                    : "border-slate-200/85 bg-slate-50/60 hover:bg-slate-50 text-[#061224]"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Ban
                    className={`h-4 w-4 shrink-0 ${
                      isStopSell ? "text-rose-600" : "text-slate-400"
                    }`}
                  />
                  <div className="min-w-0">
                    <span className="flex items-center gap-2 text-xs font-bold leading-tight">
                      <span>Stop selling availability on this date</span>
                      {stopSellSaving && (
                        <Loader2
                          aria-label="Syncing availability"
                          className="h-3 w-3 animate-spin text-slate-400"
                        />
                      )}
                    </span>
                    <span className="block text-[11px] font-medium text-slate-500 mt-0.5">
                      {isStopSell
                        ? "Online bookings are paused for this date"
                        : "Room type is open for bookings"}
                    </span>
                  </div>
                </div>
                <span className="relative inline-flex shrink-0 items-center">
                  <input
                    type="checkbox"
                    checked={isStopSell}
                    onChange={(e) => void toggleStopSell(e.target.checked)}
                    className="peer sr-only"
                  />
                  <span
                    className={`h-5 w-9 rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#c89b3c] ${
                      isStopSell ? "bg-rose-600" : "bg-slate-200"
                    }`}
                  />
                  <span className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-4" />
                </span>
              </label>
            </>
          )}

          {/* Maintenance Block Builder Sub-card */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#061224]">
              <Wrench className="h-3.5 w-3.5 text-[#c89b3c]" />
              <span>Schedule maintenance block</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <label className="text-[11px] sm:text-xs font-semibold text-slate-600">
                Block begins
                <input
                  type="time"
                  step={900}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className={fieldInputClass}
                />
              </label>
              <label className="text-[11px] sm:text-xs font-semibold text-slate-600">
                Block ends
                <input
                  type="time"
                  step={900}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className={fieldInputClass}
                />
              </label>
              <label className="col-span-2 sm:col-span-1 text-[11px] sm:text-xs font-semibold text-slate-600">
                Room quantity
                <input
                  type="number"
                  min={1}
                  max={view?.capacity ?? 500}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className={`${fieldInputClass} tabular-nums`}
                />
              </label>
            </div>

            <label className="block text-[11px] sm:text-xs font-semibold text-slate-600">
              Reason
              <input
                value={reason}
                minLength={3}
                placeholder="e.g. AC servicing, deep cleaning (min. 3 chars)"
                onChange={(e) => setReason(e.target.value)}
                className={fieldInputClass}
              />
            </label>

            <button
              type="button"
              disabled={!canAddBlock}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              onClick={() =>
                void mutate(async () => {
                  if (end <= start) {
                    throw new Error("Select an end time after the start time.");
                  }
                  await requestJson(
                    url,
                    {
                      roomTypeId,
                      startAt: new Date(
                        resolveLocal(date, start, timezone),
                      ).toISOString(),
                      endAt: new Date(
                        resolveLocal(date, end, timezone),
                      ).toISOString(),
                      quantity,
                      reason,
                    },
                    "POST",
                  );
                  setReason("");
                })
              }
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5 text-[#c89b3c]" />
              )}
              Add maintenance block
            </button>
          </div>

          {/* Active Blocks on Selected Date */}
          {view && view.blocks.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-slate-400">
                Active blocks ({view.blocks.length})
              </p>
              <div className="space-y-2">
                {view.blocks.map((block) => (
                  <div
                    key={block.id}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/85 bg-white p-3 text-xs shadow-2xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[#061224]">
                          {block.reason}
                        </span>
                        <span className="rounded-full bg-amber-50 border border-amber-200/80 px-2 py-0.5 text-[10px] font-bold tabular-nums text-amber-900">
                          {block.quantity}{" "}
                          {block.quantity === 1 ? "room" : "rooms"}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-slate-500 tabular-nums">
                        {new Date(block.startAt).toLocaleTimeString("en-IN", {
                          timeZone: timezone,
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        –{" "}
                        {new Date(block.endAt).toLocaleTimeString("en-IN", {
                          timeZone: timezone,
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 transition-colors disabled:opacity-50 cursor-pointer"
                      onClick={() =>
                        void mutate(() =>
                          requestJson(`${url}/${block.id}`, {}, "DELETE"),
                        )
                      }
                    >
                      Release block
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{message}</span>
        </div>
      )}
    </section>
  );
}
