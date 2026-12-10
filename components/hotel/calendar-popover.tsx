"use client";

import { UniversalCalendar } from "@/components/shared/date-picker";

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
  return (
    <UniversalCalendar
      mode="range"
      minDate={today}
      checkIn={checkIn}
      checkOut={checkOut}
      align="right"
      dialogLabel="Choose stay dates"
      onPick={onPick}
      onClear={onClear}
      onClose={onClose}
    />
  );
}
