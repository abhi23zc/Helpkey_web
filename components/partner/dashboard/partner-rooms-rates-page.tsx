"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { Drawer } from "./drawer";
import { RoomNumbersSection } from "./settings/room-numbers-section";
import { PartnerDatePicker } from "./partner-date-picker";
import { validDate } from "@/lib/booking/domain";
import { useRouter, useSearchParams } from "next/navigation";
import { PartnerRoomsRatesView } from "./partner-rooms-rates-view";
import { RoomsMatrixView } from "./rooms-matrix-view";
import { PartnerShell } from "./partner-shell";
import { usePropertyListing } from "./use-property-listing";
import {
  RoomsOperations,
  shiftDate,
  useRoomsWorkspace,
} from "./rooms-operations";
const ROOM_TABS = ["board", "types", "calendar", "housekeeping"] as const;
type RoomTab = (typeof ROOM_TABS)[number];
function isRoomTab(v: string | null): v is RoomTab {
  return v !== null && (ROOM_TABS as readonly string[]).includes(v);
}

function Workspace({ propertyId, date }: { propertyId: string; date: string }) {
  const router = useRouter(),
    params = useSearchParams();
  const [registerOpen, setRegisterOpen] = useState(false);
  const rawTab = params.get("tab");
  const rawSection = params.get("section");
  const tab: RoomTab = isRoomTab(rawTab)
    ? rawTab
    : isRoomTab(rawSection)
      ? rawSection
      : "board";
  const requestedStart = params.get("calendarStart");
  const start =
    requestedStart && validDate(requestedStart) ? requestedStart : date;
  const requestedEnd = params.get("calendarEnd");
  const rangeLength = requestedEnd
    ? (Date.parse(requestedEnd) - Date.parse(start)) / 86400000
    : -1;
  const end =
    requestedEnd &&
    validDate(requestedEnd) &&
    rangeLength >= 0 &&
    rangeLength < 31
      ? requestedEnd
      : shiftDate(start, 6);
  const setRange = (from: string, to: string) => {
    const q = new URLSearchParams(params.toString());
    q.set("calendarStart", from);
    q.set("calendarEnd", to);
    router.replace(`/partner/rooms?${q}`, { scroll: false });
  };
  const listing = usePropertyListing(propertyId, "rooms"),
    query = useRoomsWorkspace(propertyId, start, end);
  const activeUnitCount = useMemo(
    () =>
      (query.data?.units ?? []).filter(
        (unit) => unit.status !== "archived" && unit.status !== "inactive",
      ).length,
    [query.data?.units],
  );
  const boardDisabled =
    !query.isPending && !query.isError && activeUnitCount === 0;
  useEffect(() => {
    if (!boardDisabled || tab !== "board") return;
    const q = new URLSearchParams(params.toString());
    q.set("tab", "types");
    q.set("section", "types");
    router.replace(`/partner/rooms?${q}`, { scroll: false });
  }, [boardDisabled, tab, params, router]);
  const setTab = (section: string) => {
    const q = new URLSearchParams(params.toString());
    q.set("tab", section);
    q.set("section", section);
    router.replace(`/partner/rooms?${q}`, { scroll: false });
  };
  const tabsNav = (
    <nav
      aria-label="Room management sections"
      className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-slate-200/80 bg-white/90 p-1 shadow-2xs [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden shrink-0"
    >
      {[
        ["board", "Live Room Board"],
        ["types", "Room types"],
        ["calendar", "Availability & rates"],
        ["housekeeping", "Housekeeping"],
      ].map(([id, label]) => {
        const isActive = tab === id;
        const disabled = id === "board" && boardDisabled;
        return (
          <button
            key={id}
            type="button"
            disabled={disabled}
            title={
              disabled
                ? "Register physical room numbers to unlock the Live Room Board."
                : undefined
            }
            aria-current={isActive ? "page" : undefined}
            onClick={() => setTab(id)}
            className={`inline-flex h-9 shrink-0 whitespace-nowrap items-center gap-2 rounded-lg px-3.5 text-[13px] font-semibold tracking-[-0.005em] transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:cursor-not-allowed ${
              isActive
                ? "bg-[#061224] text-white shadow-xs"
                : disabled
                  ? "text-slate-400"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-[#061224]"
            }`}
          >
            <span>{label}</span>
            {id === "board" && query.data?.units && (
              <span
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
                  isActive
                    ? "bg-[#c89b3c] text-[#061224]"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {activeUnitCount}
              </span>
            )}
            {id === "types" && listing.data?.roomTypes && (
              <span
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
                  isActive
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {listing.data.roomTypes.length}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
  return (
    <div className="space-y-4 text-[#061224] pb-10">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200/80 pb-3.5">
        <div className="space-y-0.5">
          <h1 className="text-2xl sm:text-[26px] font-bold tracking-[-0.02em] leading-tight text-[#061224]">
            Rooms
          </h1>
          <p className="text-[13px] sm:text-sm leading-relaxed text-slate-500">
            Manage your room inventory, rate plans, live calendar, and
            housekeeping operations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {boardDisabled ? (
            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              title="Add physical room numbers to unlock the Live Room Board"
              className="group inline-flex items-center gap-2.5 rounded-xl border border-amber-300/90 bg-amber-50/95 px-3.5 py-2 text-left shadow-xs hover:bg-amber-100/80 hover:border-amber-400 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c]"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-200/75 text-amber-800">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-[10px] font-bold uppercase tracking-[0.06em] text-amber-800 leading-none">
                  Attention · Next step
                </span>
                <span className="mt-1 flex items-center gap-1 text-xs font-bold text-[#061224] leading-none">
                  <span>Register room numbers to unlock board</span>
                  <ArrowRight className="h-3.5 w-3.5 text-amber-800 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              className="inline-flex h-9 items-center rounded-xl border border-slate-200/90 bg-white px-3.5 text-[13px] font-semibold text-[#061224] shadow-2xs hover:bg-slate-50 hover:border-slate-300 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c]"
            >
              Manage room numbers
            </button>
          )}
          {tab === "calendar" && (
            <div className="w-full sm:w-auto">
              <PartnerDatePicker
                range
                value={start}
                endValue={end}
                maxDays={31}
                onRangeChange={setRange}
                onChange={() => {}}
                timezone={listing.property?.timezone}
                aria-label="Rooms calendar date range"
              />
            </div>
          )}
        </div>
      </header>

      {tab !== "types" && tabsNav}

      <Drawer open={registerOpen} onClose={() => setRegisterOpen(false)} title="Room numbers" description="Add and manage the physical rooms in your hotel." spacious>
        {registerOpen && <RoomNumbersSection propertyId={propertyId} embedded />}
      </Drawer>

      {tab === "board" ? (
        query.isPending || listing.loading ? (
          <p role="status" className="text-sm font-medium text-slate-500">
            Loading room board…
          </p>
        ) : query.isError || listing.error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
          >
            <span>{query.error?.message || listing.error}</span>
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100/60 transition-colors cursor-pointer"
              onClick={() => {
                void query.refetch();
                listing.reload();
              }}
            >
              Retry
            </button>
          </div>
        ) : (
          query.data &&
          listing.data && (
            <RoomsMatrixView
              propertyId={propertyId}
              propertyName={listing.property?.name || "Property"}
              date={start}
              onDateChange={(d) => {
                const q = new URLSearchParams(params.toString());
                q.set("date", d);
                q.set("calendarStart", d);
                router.replace(`/partner/rooms?${q}`, { scroll: false });
              }}
              data={query.data}
              rooms={listing.data.roomTypes}
              rates={listing.data.ratePlans}
              refresh={() => query.refetch()}
            />
          )
        )
      ) : tab === "types" ? (
        <PartnerRoomsRatesView
          propertyId={propertyId}
          propertyName={listing.property?.name || "Property"}
          tabsBar={tabsNav}
        />
      ) : (
        <>
          {query.isPending || listing.loading ? (
            <p role="status" className="text-sm font-medium text-slate-500">
              Loading room operations…
            </p>
          ) : query.isError || listing.error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
            >
              <span>{query.error?.message || listing.error}</span>
              <button
                type="button"
                className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100/60 transition-colors cursor-pointer"
                onClick={() => {
                  void query.refetch();
                  listing.reload();
                }}
              >
                Retry
              </button>
            </div>
          ) : (
            query.data &&
            listing.data && (
              <RoomsOperations
                key={`${propertyId}:${start}:${end}:${tab}`}
                propertyId={propertyId}
                rooms={listing.data.roomTypes}
                rates={listing.data.ratePlans}
                start={start}
                data={query.data}
                refresh={() => query.refetch()}
                onManageRoomNumbers={() => setRegisterOpen(true)}
                mode={tab === "housekeeping" ? "housekeeping" : "calendar"}
              />
            )
          )}
        </>
      )}
    </div>
  );
}
export function PartnerRoomsRatesPage() {
  return (
    <PartnerShell>
      {({ selectedProperty, reportingDate }) =>
        selectedProperty ? (
          <Workspace
            key={selectedProperty.id}
            propertyId={selectedProperty.id}
            date={reportingDate}
          />
        ) : (
          <p>Select a property to manage its rooms.</p>
        )
      }
    </PartnerShell>
  );
}
