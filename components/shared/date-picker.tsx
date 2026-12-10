"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export function localTodayIso(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatReadableDate(
  iso: string,
  options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  },
) {
  if (!iso) return "";
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", options);
}

function monthStart(isoOrToday: string) {
  const parsed = isoOrToday ? new Date(`${isoOrToday}T00:00:00`) : new Date();
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    now.setDate(1);
    return now;
  }
  parsed.setDate(1);
  return parsed;
}

function diffNights(checkIn: string, checkOut: string) {
  if (!checkIn || !checkOut || checkOut <= checkIn) return 0;
  const a = Date.parse(`${checkIn}T00:00:00Z`);
  const b = Date.parse(`${checkOut}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

type SharedCalendarProps = {
  minDate?: string;
  maxDate?: string;
  align?: "left" | "right";
  dialogLabel?: string;
  className?: string;
  onClose?: () => void;
};

export type SingleCalendarProps = SharedCalendarProps & {
  mode: "single";
  value: string;
  onSelect: (date: string) => void;
  showQuickPicks?: boolean;
};

export type RangeCalendarProps = SharedCalendarProps & {
  mode: "range";
  checkIn: string;
  checkOut: string;
  onPick: (date: string) => void;
  onClear?: () => void;
  showFooterDone?: boolean;
};

export type UniversalCalendarProps = SingleCalendarProps | RangeCalendarProps;

/**
 * Shared styled calendar dialog supporting both single-date (hourly / single
 * date inputs) and two-month range selection (overnight stays).
 */
export function UniversalCalendar(props: UniversalCalendarProps) {
  const minDate = props.minDate ?? localTodayIso(0);
  const maxDate = props.maxDate;
  const align = props.align ?? "left";
  const initialAnchor =
    props.mode === "single" ? props.value || minDate : props.checkIn || minDate;

  const [currentMonth, setCurrentMonth] = useState(() =>
    monthStart(initialAnchor),
  );
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  useEffect(() => {
    if (!props.onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [props]);

  const year = currentMonth.getFullYear();
  const monthIdx = currentMonth.getMonth();
  const nextMonthDate = new Date(year, monthIdx + 1, 1);

  const minMonth = monthStart(minDate);
  const canGoPrev =
    year > minMonth.getFullYear() ||
    (year === minMonth.getFullYear() && monthIdx > minMonth.getMonth());

  const maxMonth = maxDate ? monthStart(maxDate) : null;
  const canGoNext =
    !maxMonth ||
    year < maxMonth.getFullYear() ||
    (year === maxMonth.getFullYear() && monthIdx < maxMonth.getMonth());

  const isRange = props.mode === "range";
  const nights = isRange ? diffNights(props.checkIn, props.checkOut) : 0;

  const today = localTodayIso(0);
  const tomorrow = localTodayIso(1);
  const quickChips = [
    { label: "Today", iso: today },
    { label: "Tomorrow", iso: tomorrow },
  ].filter(
    (chip) => chip.iso >= minDate && (!maxDate || chip.iso <= maxDate),
  );

  const alignClass = align === "right" ? "right-0" : "left-0";
  const widthClass = isRange
    ? "w-[min(320px,calc(100vw-2rem))] md:w-[560px]"
    : "w-[min(320px,calc(100vw-2rem))]";

  const dialogLabel =
    props.dialogLabel ??
    (isRange ? "Choose stay dates" : "Choose arrival date");

  return (
    <div
      role="dialog"
      aria-label={dialogLabel}
      className={`absolute ${alignClass} top-[calc(100%+8px)] z-50 ${widthClass} rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_20px_48px_rgba(11,31,58,0.18)] animate-in fade-in duration-150 ${props.className ?? ""}`}
    >
      {/* Top Status / Quick Picks */}
      {props.mode === "single" &&
        (props.showQuickPicks ?? true) &&
        (quickChips.length > 0 || Boolean(props.value)) && (
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-1.5">
              {quickChips.map((chip) => {
                const active = props.value === chip.iso;
                return (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => props.onSelect(chip.iso)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? "bg-[#000615] text-white shadow-xs"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
            {props.value && (
              <span className="truncate text-[11px] font-semibold text-[#785d1c]">
                {formatReadableDate(props.value, {
                  day: "numeric",
                  month: "short",
                })}
              </span>
            )}
          </div>
        )}

      {props.mode === "range" && (
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <span className="text-xs font-semibold text-slate-600">
            {!props.checkIn
              ? "Select check-in date"
              : !props.checkOut
                ? "Select check-out date"
                : `${formatReadableDate(props.checkIn, { day: "numeric", month: "short" })} → ${formatReadableDate(props.checkOut, { day: "numeric", month: "short" })}`}
          </span>
          {nights > 0 && (
            <span className="rounded-full border border-[#e8d9b5] bg-[#fbf7ee] px-2.5 py-0.5 text-[11px] font-bold text-[#785d1c]">
              {nights} {nights === 1 ? "night" : "nights"}
            </span>
          )}
        </div>
      )}

      {/* Month Header */}
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          disabled={!canGoPrev}
          onClick={() => setCurrentMonth(new Date(year, monthIdx - 1, 1))}
          aria-label="Previous month"
          className="rounded-full p-1.5 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-25"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="flex flex-1 justify-around text-xs font-bold text-[#000615] sm:text-sm">
          <span>
            {currentMonth.toLocaleString("en-IN", {
              month: "long",
              year: "numeric",
            })}
          </span>
          {isRange && (
            <span className="hidden md:inline">
              {nextMonthDate.toLocaleString("en-IN", {
                month: "long",
                year: "numeric",
              })}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={!canGoNext}
          onClick={() => setCurrentMonth(new Date(year, monthIdx + 1, 1))}
          aria-label="Next month"
          className="rounded-full p-1.5 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-25"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Month Grid(s) */}
      <div className={isRange ? "grid gap-6 md:grid-cols-2" : ""}>
        <CalendarMonthGrid
          monthDate={currentMonth}
          minDate={minDate}
          maxDate={maxDate}
          today={today}
          mode={props.mode}
          selectedSingle={props.mode === "single" ? props.value : ""}
          checkIn={props.mode === "range" ? props.checkIn : ""}
          checkOut={props.mode === "range" ? props.checkOut : ""}
          hoverDate={isRange ? hoverDate : null}
          onHoverDate={isRange ? setHoverDate : undefined}
          onPick={(date) => {
            if (props.mode === "single") {
              props.onSelect(date);
            } else {
              props.onPick(date);
            }
          }}
        />
        {isRange && (
          <div className="hidden md:block">
            <CalendarMonthGrid
              monthDate={nextMonthDate}
              minDate={minDate}
              maxDate={maxDate}
              today={today}
              mode="range"
              selectedSingle=""
              checkIn={props.checkIn}
              checkOut={props.checkOut}
              hoverDate={hoverDate}
              onHoverDate={setHoverDate}
              onPick={props.onPick}
            />
          </div>
        )}
      </div>

      {/* Footer Actions */}
      {props.mode === "range" && (props.onClear || props.onClose) && (
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
          {props.onClear ? (
            <button
              type="button"
              onClick={props.onClear}
              className="text-xs font-semibold text-slate-500 underline transition hover:text-[#000615]"
            >
              Clear dates
            </button>
          ) : (
            <span />
          )}
          {props.onClose && (props.showFooterDone ?? true) && (
            <button
              type="button"
              onClick={props.onClose}
              className="rounded-xl bg-[#000615] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
            >
              Done
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CalendarMonthGrid({
  monthDate,
  minDate,
  maxDate,
  today,
  mode,
  selectedSingle,
  checkIn,
  checkOut,
  hoverDate,
  onHoverDate,
  onPick,
}: {
  monthDate: Date;
  minDate: string;
  maxDate?: string;
  today: string;
  mode: "single" | "range";
  selectedSingle: string;
  checkIn: string;
  checkOut: string;
  hoverDate: string | null;
  onHoverDate?: (date: string | null) => void;
  onPick: (date: string) => void;
}) {
  const year = monthDate.getFullYear();
  const monthIdx = monthDate.getMonth();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const leadingBlankDays = new Date(year, monthIdx, 1).getDay();

  const previewEnd =
    mode === "range" && checkIn && !checkOut && hoverDate && hoverDate > checkIn
      ? hoverDate
      : checkOut;

  return (
    <div>
      <div className="mb-1.5 grid grid-cols-7 text-center text-[10px] font-bold uppercase tracking-wide text-slate-400">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div
        className="grid grid-cols-7 gap-y-1 text-center"
        onMouseLeave={() => onHoverDate?.(null)}
      >
        {Array.from({ length: leadingBlankDays }).map((_, idx) => (
          <span key={`blank-${idx}`} />
        ))}
        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const dayNum = idx + 1;
          const dateStr = `${year}-${pad(monthIdx + 1)}-${pad(dayNum)}`;
          const isDisabled =
            dateStr < minDate || Boolean(maxDate && dateStr > maxDate);
          const isToday = dateStr === today;

          const isSelected =
            mode === "single"
              ? dateStr === selectedSingle
              : dateStr === checkIn || dateStr === checkOut;

          const hasBand = mode === "range" && Boolean(checkIn && previewEnd);
          const isStart = hasBand && dateStr === checkIn;
          const isEnd = hasBand && dateStr === previewEnd;
          const isBetween =
            hasBand && dateStr > checkIn && dateStr < previewEnd!;

          return (
            <div
              key={dateStr}
              className={
                isBetween
                  ? "bg-[#f1f4fb]"
                  : isStart
                    ? "rounded-l-full bg-[#f1f4fb]"
                    : isEnd
                      ? "rounded-r-full bg-[#f1f4fb]"
                      : ""
              }
            >
              <button
                type="button"
                disabled={isDisabled}
                aria-pressed={isSelected}
                onMouseEnter={() => {
                  if (!isDisabled && mode === "range") onHoverDate?.(dateStr);
                }}
                onClick={() => onPick(dateStr)}
                className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent ${
                  isSelected
                    ? "bg-[#000615] font-bold text-white shadow-xs"
                    : isBetween
                      ? "text-[#0b1f3a] hover:bg-[#dfe6f7]"
                      : isToday
                        ? "border border-[#b48a3c]/60 font-bold text-[#000615] hover:bg-[#fbf7ee]"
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

/**
 * Self-contained single-date input trigger + styled calendar popover,
 * replacing native `<input type="date">` controls.
 */
export function SingleDateField({
  id,
  label,
  value,
  minDate,
  maxDate,
  onChange,
  align = "left",
  disabled = false,
  dialogLabel = "Choose arrival date",
  placeholder = "Select date",
  className = "",
}: {
  id?: string;
  label: string;
  value: string;
  minDate?: string;
  maxDate?: string;
  onChange: (date: string) => void;
  align?: "left" | "right";
  disabled?: boolean;
  dialogLabel?: string;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-white p-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
          open
            ? "border-[#000615] ring-2 ring-[#000615]/10"
            : "border-slate-200 hover:border-slate-300"
        }`}
      >
        <div className="min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
            {label}
          </span>
          <span className="mt-1 block truncate text-xs font-semibold text-[#000615] md:text-sm">
            {value ? formatReadableDate(value) : placeholder}
          </span>
        </div>
        <Calendar
          className={`h-4 w-4 shrink-0 transition-colors ${
            open ? "text-[#000615]" : "text-slate-400"
          }`}
        />
      </button>

      {open && (
        <UniversalCalendar
          mode="single"
          value={value}
          minDate={minDate}
          maxDate={maxDate}
          align={align}
          dialogLabel={dialogLabel}
          onClose={() => setOpen(false)}
          onSelect={(date) => {
            onChange(date);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

const TIME_SLOTS = Array.from({ length: 48 }, (_, index) => {
  const hour24 = Math.floor(index / 2);
  const minute = index % 2 === 0 ? "00" : "30";
  const value = `${pad(hour24)}:${minute}`;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  return { value, label: `${hour12}:${minute} ${period}` };
});

function formatTime12h(hhmm: string) {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${mStr} ${period}`;
}

/**
 * Styled Date + Time selector producing `"YYYY-MM-DDTHH:mm"` values,
 * bounded to the guest's stay `[minDateTime, maxDateTime]` window.
 */
export function DateTimeField({
  id,
  label,
  value,
  minDate,
  minDateTime,
  maxDateTime,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  id?: string;
  label: string;
  value: string;
  minDate?: string;
  minDateTime?: string;
  maxDateTime?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const boundMinDate = minDateTime ? minDateTime.slice(0, 10) : (minDate ?? localTodayIso(0));
  const boundMaxDate = maxDateTime ? maxDateTime.slice(0, 10) : undefined;
  const boundMinTime = minDateTime ? minDateTime.slice(11, 16) : undefined;
  const boundMaxTime = maxDateTime ? maxDateTime.slice(11, 16) : undefined;
  const isSingleDay = Boolean(boundMinDate && boundMaxDate && boundMinDate === boundMaxDate);

  const [rawDatePart, rawTimePart] = value ? value.split("T") : ["", ""];
  const datePart = rawDatePart || (isSingleDay ? boundMinDate : "");
  const timePart = rawTimePart ? rawTimePart.slice(0, 5) : "";

  const validSlotsForDate = (targetDate: string) => {
    const extras = [boundMinTime, boundMaxTime, timePart].filter(
      (t): t is string => Boolean(t && /^\d{2}:\d{2}$/.test(t)),
    );
    const mergedMap = new Map(TIME_SLOTS.map((s) => [s.value, s]));
    for (const t of extras) {
      if (!mergedMap.has(t)) mergedMap.set(t, { value: t, label: formatTime12h(t) });
    }
    const sorted = Array.from(mergedMap.values()).sort((a, b) =>
      a.value.localeCompare(b.value),
    );
    return sorted.filter((slot) => {
      if (boundMinTime && targetDate === boundMinDate && slot.value < boundMinTime) {
        return false;
      }
      if (boundMaxTime && targetDate === boundMaxDate && slot.value > boundMaxTime) {
        return false;
      }
      return true;
    });
  };

  const activeDateForSlots = datePart || boundMinDate;
  const timeOptions = validSlotsForDate(activeDateForSlots);

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) {
      onChange("");
      return;
    }
    const allowed = validSlotsForDate(nextDate);
    if (!allowed.length) return;
    const nextTime =
      timePart && allowed.some((s) => s.value === timePart)
        ? timePart
        : allowed[0].value;
    onChange(`${nextDate}T${nextTime}`);
  };

  const handleTimeChange = (nextTime: string) => {
    if (!nextTime) {
      onChange("");
      return;
    }
    const baseDate = datePart || boundMinDate;
    onChange(`${baseDate}T${nextTime}`);
  };

  return (
    <div className="space-y-1.5" role="group" aria-label={ariaLabel ?? label}>
      <span className="block text-xs font-medium text-slate-600">{label}</span>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <SingleDateField
          id={id ? `${id}-date` : undefined}
          label="Date"
          value={datePart}
          minDate={boundMinDate}
          maxDate={boundMaxDate}
          disabled={disabled}
          dialogLabel="Choose date"
          onChange={handleDateChange}
        />
        <label
          htmlFor={id ? `${id}-time` : undefined}
          className={`flex flex-col justify-center rounded-xl border border-slate-200 bg-white p-3 text-left transition-all focus-within:border-[#000615] focus-within:ring-2 focus-within:ring-[#000615]/10 hover:border-slate-300 ${
            disabled ? "cursor-not-allowed opacity-50" : ""
          }`}
        >
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Time
          </span>
          <span className="relative mt-1 flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-slate-400" />
            <select
              id={id ? `${id}-time` : undefined}
              name="serviceTime"
              disabled={disabled}
              aria-label={ariaLabel ? `${ariaLabel} time` : "Time"}
              value={timePart}
              onChange={(e) => handleTimeChange(e.target.value)}
              className="w-full appearance-none bg-transparent pr-6 text-xs font-semibold text-[#000615] focus:outline-none md:text-sm"
            >
              <option value="">Select time</option>
              {timeOptions.map((slot) => (
                <option key={slot.value} value={slot.value}>
                  {slot.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-0 h-4 w-4 text-slate-400" />
          </span>
        </label>
      </div>
    </div>
  );
}
