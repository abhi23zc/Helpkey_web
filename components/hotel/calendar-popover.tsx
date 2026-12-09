"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export function CalendarPopoverModal({
  today,
  checkIn,
  checkOut,
  onPick,
  onClear,
  onClose,
}: {
  today: string;
  checkIn: string;
  checkOut: string;
  onPick: (date: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [currentMonth, setCurrentMonth] = useState(() => {
    const d = new Date(`${checkIn || today}T00:00:00`);
    d.setDate(1);
    return d;
  });

  const year = currentMonth.getFullYear();
  const monthIdx = currentMonth.getMonth();
  const nextMonthDate = new Date(year, monthIdx + 1, 1);

  return (
    <div
      role="dialog"
      aria-label="Choose stay dates"
      className="absolute right-0 top-[calc(100%+6px)] z-50 w-[min(320px,calc(100vw-3rem))] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl animate-in fade-in duration-150 md:w-[540px]"
    >
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setCurrentMonth(new Date(year, monthIdx - 1, 1))}
          aria-label="Previous month"
          className="rounded-full p-1.5 text-slate-500 transition hover:bg-slate-100"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="flex flex-1 justify-around text-xs font-bold text-[var(--hk-navy)]">
          <span>
            {currentMonth.toLocaleString("en-US", {
              month: "long",
              year: "numeric",
            })}
          </span>
          <span className="hidden md:inline">
            {nextMonthDate.toLocaleString("en-US", {
              month: "long",
              year: "numeric",
            })}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCurrentMonth(new Date(year, monthIdx + 1, 1))}
          aria-label="Next month"
          className="rounded-full p-1.5 text-slate-500 transition hover:bg-slate-100"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <MonthGrid
          monthDate={currentMonth}
          today={today}
          checkIn={checkIn}
          checkOut={checkOut}
          onPick={onPick}
        />
        <div className="hidden md:block">
          <MonthGrid
            monthDate={nextMonthDate}
            today={today}
            checkIn={checkIn}
            checkOut={checkOut}
            onPick={onPick}
          />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-medium text-slate-500 underline hover:text-slate-700"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-[var(--hk-navy)] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
        >
          Done
        </button>
      </div>
    </div>
  );
}

function MonthGrid({
  monthDate,
  today,
  checkIn,
  checkOut,
  onPick,
}: {
  monthDate: Date;
  today: string;
  checkIn: string;
  checkOut: string;
  onPick: (date: string) => void;
}) {
  const year = monthDate.getFullYear();
  const monthIdx = monthDate.getMonth();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const leadingBlankDays = new Date(year, monthIdx, 1).getDay();

  return (
    <div>
      <div className="mb-1.5 grid grid-cols-7 text-center text-[10px] font-bold uppercase text-slate-400">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {Array.from({ length: leadingBlankDays }).map((_, idx) => (
          <span key={`blank-${idx}`} />
        ))}
        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const dayNum = idx + 1;
          const dateStr = `${year}-${pad(monthIdx + 1)}-${pad(dayNum)}`;
          const isDisabled = dateStr < today;
          const isCheckIn = dateStr === checkIn;
          const isCheckOut = dateStr === checkOut;
          const isSelected = isCheckIn || isCheckOut;
          const isBetween =
            Boolean(checkIn && checkOut) && dateStr > checkIn && dateStr < checkOut;

          return (
            <div
              key={dateStr}
              className={
                isBetween
                  ? "bg-slate-100"
                  : isCheckIn && checkOut
                    ? "rounded-l-full bg-slate-100"
                    : isCheckOut && checkIn
                      ? "rounded-r-full bg-slate-100"
                      : ""
              }
            >
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => onPick(dateStr)}
                className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition disabled:opacity-25 disabled:hover:bg-transparent ${
                  isSelected
                    ? "bg-[var(--hk-navy)] font-bold text-white shadow-sm"
                    : isBetween
                      ? "text-[var(--hk-navy)] hover:bg-slate-200/70"
                      : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                {dayNum}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
