"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BedDouble,
  Briefcase,
  Building2,
  CalendarDays,
  Grid2X2,
  Headphones,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Star,
  Wallet,
  X,
} from "lucide-react";
import { visiblePartnerNav } from "@/lib/partner/dashboard/navigation";

const navItems = [
  { label: "Overview", href: "/partner/dashboard", icon: Grid2X2 },
  { label: "Reservations", href: "/partner/reservations", icon: CalendarDays },
  {
    label: "Stay Customizations",
    href: "/partner/stay-customizations",
    icon: Star,
  },
  { label: "Rooms", href: "/partner/rooms", icon: BedDouble },
  { label: "Property Listing", href: "/partner/listing", icon: Building2 },
  { label: "Reviews", href: "/partner/reviews", icon: Star },
  { label: "Finances", href: "/partner/finances", icon: Wallet },
  { label: "Settings", href: "/partner/settings", icon: Settings },
] as const;

export function PartnerSidebar({
  initialSetup = false,
  pmsActivated = false,
  approvalStatus,
  reviewStage,
  propertyId,
  permissions,
  owner,
  date,
  todayArrivals,
  open,
  collapsed,
  onClose,
  onToggleCollapse,
}: {
  initialSetup?: boolean;
  pmsActivated?: boolean;
  approvalStatus?: string;
  reviewStage?: "preliminary" | "final" | null;
  propertyId?: string;
  permissions?: readonly string[];
  owner?: boolean;
  date?: string;
  todayArrivals?: number;
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onToggleCollapse: () => void;
}) {
  const pathname = usePathname();
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const isExpanded = !collapsed || hoverExpanded;

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      {open && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={onClose}
          aria-label="Close partner menu overlay"
        />
      )}
      <aside
        onMouseEnter={() => {
          if (collapsed && !open && window.innerWidth >= 1024) {
            setHoverExpanded(true);
          }
        }}
        onMouseLeave={() => setHoverExpanded(false)}
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-[#061224] text-white shadow-2xl transition-[transform,width] duration-300 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        } ${isExpanded ? "w-[264px]" : "w-[264px] lg:w-20"}`}
      >
        <div
          className={`flex h-16 lg:h-20 items-center border-b border-white/10 px-4 transition-all duration-300 ${
            !isExpanded ? "justify-center px-0" : "justify-between px-5"
          }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <KeyRound
              className={`h-7 w-7 shrink-0 text-[#c89b3c] ${!isExpanded ? "lg:hidden" : ""}`}
            />
            <div
              className={`transition-opacity duration-300 ${
                !isExpanded ? "hidden" : "block"
              }`}
            >
              <p className="text-lg font-bold uppercase leading-none tracking-wide text-white">
                Helpkey
              </p>
              <p className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.22em] text-[#c89b3c]">
                Partner
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setHoverExpanded(false);
              onToggleCollapse();
            }}
            className={`hidden shrink-0 rounded-xl border border-white/10 bg-white/5 p-2 text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] lg:block`}
            aria-label={collapsed ? "Pin sidebar open" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto flex h-10 w-10 items-center justify-center rounded-xl text-white/80 hover:bg-white/10 hover:text-white transition-colors lg:hidden active:scale-95"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav
          aria-label="Partner navigation"
          className="flex-1 space-y-1.5 overflow-y-auto no-scrollbar [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden px-3 py-4"
        >
          {visiblePartnerNav(
            [
              ...navItems,
              {
                label: "My shift / Shift history",
                href: "/partner/cashier-shifts",
                icon: Wallet,
              },
              {
                label: "My hotel operations",
                href: "/partner/operations",
                icon: Briefcase,
              },
            ],
            { initialSetup, pmsActivated, approvalStatus, reviewStage, owner, permissions },
          ).map(({ label, href, icon: Icon }) => {
              const isActive = href
                ? pathname === href || pathname.startsWith(`${href}/`)
                : false;
              const baseClass = `group relative flex h-10 w-full items-center rounded-xl text-left text-xs font-semibold transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] ${
                !isExpanded ? "justify-center px-0" : "gap-3 px-3.5"
              } ${
                isActive
                  ? "bg-[#c89b3c]/15 text-white font-bold ring-1 ring-inset ring-[#c89b3c]/55"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`;

              const content = (
                <>
                  <Icon
                    className={`h-5 w-5 shrink-0 transition-colors ${
                      isActive
                        ? "text-[#c89b3c]"
                        : "text-slate-400 group-hover:text-white"
                    }`}
                  />
                  {href === "/partner/reservations" && todayArrivals !== undefined && !isExpanded && (
                    <span aria-hidden="true" className="absolute right-1 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c89b3c] px-1 text-[9px] font-bold leading-none text-[#061224]">{todayArrivals > 99 ? "99+" : todayArrivals}</span>
                  )}
                  <span
                    className={`truncate transition-opacity duration-200 ${
                      !isExpanded ? "hidden" : "block"
                    }`}
                  >
                    {label}
                  </span>
                  {href === "/partner/reservations" && todayArrivals !== undefined && isExpanded && (
                    <span aria-hidden="true" className="ml-auto flex min-w-6 items-center justify-center rounded-full border border-[#c89b3c]/35 bg-[#c89b3c]/15 px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#f0d389]">{todayArrivals > 99 ? "99+" : todayArrivals}</span>
                  )}
                  {!isExpanded && (
                    <span className="pointer-events-none fixed left-[72px] z-50 hidden rounded-lg bg-[#0c1f38] px-2.5 py-1 text-xs font-semibold text-white shadow-xl border border-white/10 group-hover:block whitespace-nowrap animate-in fade-in-50 zoom-in-95 duration-150">
                      {label}
                    </span>
                  )}
                  {!href && isExpanded && (
                    <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold uppercase text-white/55">
                      Soon
                    </span>
                  )}
                </>
              );

              return href ? (
                <Link
                  key={label}
                  href={`${href}?${new URLSearchParams({ ...(propertyId ? { propertyId } : {}), ...(date ? { date } : {}) })}`}
                  onClick={() => {
                    setHoverExpanded(false);
                    onClose();
                  }}
                  className={baseClass}
                  aria-label={href === "/partner/reservations" && todayArrivals !== undefined ? `Reservations, ${todayArrivals} expected arrivals today` : undefined}
                  title={!isExpanded ? label : undefined}
                >
                  {content}
                </Link>
              ) : (
                <button
                  key={label}
                  type="button"
                  disabled
                  className={`${baseClass} cursor-not-allowed opacity-50 hover:bg-transparent hover:text-slate-400`}
                  title={!isExpanded ? `${label} — coming soon` : undefined}
                >
                  {content}
                </button>
              );
            })}
        </nav>

        <div
          className={`mt-auto p-3 transition-opacity duration-300 ${!isExpanded ? "hidden" : "block"}`}
        >
          <Link
            href="/help"
            className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-slate-300 transition-all hover:bg-white/10 hover:text-white"
          >
            <Headphones className="h-4 w-4 text-[#c89b3c]" />
            <span>Need Support?</span>
          </Link>
        </div>

        <div
          className={`mt-auto flex justify-center border-t border-white/10 px-3 py-3 ${isExpanded ? "hidden" : "block"}`}
        >
          <Link
            href="/help"
            className="grid h-9 w-9 place-items-center rounded-xl text-[#c89b3c] hover:bg-white/10 transition-all"
            title="Need Support?"
          >
            <Headphones className="h-4 w-4" />
          </Link>
        </div>
      </aside>
    </>
  );
}
