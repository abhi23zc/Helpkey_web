"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Building2, Check, ChevronsUpDown, Loader2, Search } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { BTN_BASE, INPUT_CLS } from "./ui";

type Options = { items: { propertyId: string; hotelName: string }[]; nextCursor: string | null };

export function HotelSelector({
  value,
  name,
  label,
  onChange,
  allowAll = false,
}: {
  value: string;
  name?: string;
  label: string;
  onChange: (id: string) => void;
  allowAll?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const query = useInfiniteQuery({
    queryKey: ["admin-finances", "hotel-options", search],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      apiFetch<Options>(
        `/api/admin/finances/hotels?${new URLSearchParams({ q: search, ...(pageParam ? { cursor: pageParam } : {}) })}`,
        { signal, cache: "no-store" },
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const options = [
    ...new Map((query.data?.pages ?? []).flatMap((p) => p.items).map((h) => [h.propertyId, h])).values(),
  ];

  const selectedName =
    options.find((h) => h.propertyId === value)?.hotelName ??
    (value ? (name ?? value) : allowAll ? "All hotels" : "Choose hotel");

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectOption = (id: string) => {
    onChange(id);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`${BTN_BASE} w-full justify-between gap-2 bg-white px-3 py-2 text-left sm:min-w-[210px] sm:max-w-[260px]`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Building2 className="h-3.5 w-3.5 shrink-0 text-navy-500" />
          <span className="truncate font-semibold text-navy-900">{selectedName}</span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 w-full min-w-[240px] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-white p-2 shadow-lg sm:left-auto sm:right-0 sm:w-80">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              ref={searchRef}
              type="search"
              aria-label={`Search ${label.toLowerCase()}`}
              placeholder="Find hotel by name, city, or ID…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${INPUT_CLS} py-1.5 pl-8 text-xs`}
            />
          </div>

          <div
            id={listboxId}
            role="listbox"
            aria-label={label}
            className="mt-2 max-h-60 space-y-0.5 overflow-y-auto"
          >
            {allowAll && (
              <button
                type="button"
                role="option"
                aria-selected={value === ""}
                onClick={() => selectOption("")}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                  value === "" ? "bg-navy-900 font-semibold text-white" : "text-ink hover:bg-surface-muted"
                }`}
              >
                <span className="truncate">All hotels</span>
                {value === "" && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            )}

            {!options.some((h) => h.propertyId === value) && value && (
              <button
                type="button"
                role="option"
                aria-selected
                onClick={() => selectOption(value)}
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-navy-900 px-2.5 py-2 text-left text-xs font-semibold text-white"
              >
                <span className="truncate">{name ?? value}</span>
                <Check className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}

            {options.map((h) => {
              const selected = h.propertyId === value;
              return (
                <button
                  key={h.propertyId}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => selectOption(h.propertyId)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    selected ? "bg-navy-900 font-semibold text-white" : "text-ink hover:bg-surface-muted"
                  }`}
                >
                  <span className="truncate">{h.hotelName}</span>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}

            {query.isLoading && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading hotels…
              </div>
            )}

            {!query.isLoading && !query.isError && options.length === 0 && (
              <p className="py-4 text-center text-xs text-muted">No matching hotels</p>
            )}
          </div>

          {(query.isError || query.hasNextPage) && (
            <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-2">
              {query.isError && (
                <button type="button" className={`${BTN_BASE} w-full justify-center py-1.5 text-xs`} onClick={() => void query.refetch()}>
                  Retry hotel list
                </button>
              )}
              {query.hasNextPage && (
                <button
                  type="button"
                  className={`${BTN_BASE} w-full justify-center py-1.5 text-xs`}
                  disabled={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? "Loading…" : "Load more hotels"}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
