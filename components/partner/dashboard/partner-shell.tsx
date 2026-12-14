"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { hasSubmittedOnboarding, onboardingDestination } from "@/lib/partner/onboarding-access";
import { Building2, Check, ChevronDown, CircleHelp, Loader2, LogOut, Menu, UserRound } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { HotelCapabilitiesProvider } from "./hotel-capabilities";
import { useAuth } from "@/components/auth/auth-provider";
import { WorkspaceAccessNotice } from "./workspace-access-notice";
import { ShellReservationWorkspace } from "./shell-reservation-workspace";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import type { PmsStatus } from "./pms-settings-page";
import { invalidateOperationalQueries } from "@/lib/partner/operational-queries";
import { ReservationSearch } from "./reservation-search";
import { PropertyImage } from "./property-image";
import { PartnerSidebar } from "./partner-sidebar";
import { NotificationBell } from "@/components/shared/notification-bell";
import { PartnerWorkspaceSkeleton } from "@/app/partner/loading";
import {
  type PartnerDashboardData,
  usePartnerDashboardData,
} from "./use-partner-dashboard-data";

/** Builds up-to-two-letter initials from a display name, e.g. "Daniel Carter" -> "DC". */
function toInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const letters = parts.length === 1 ? parts[0].slice(0, 2) : `${parts[0][0]}${parts[parts.length - 1][0]}`;
  return letters.toUpperCase();
}

function PropertyDropdown({
  properties,
  selectedId,
  onSelect,
  selectedCover,
  loading = false,
}: {
  properties: Array<{ id: string; name: string }>;
  selectedId: string;
  onSelect: (id: string) => void;
  selectedCover: string;
  loading?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedProperty = useMemo(() => {
    return properties.find((p) => p.id === selectedId) || properties[0];
  }, [properties, selectedId]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  return (
    <div ref={dropdownRef} className="relative min-w-[220px]">
      <button
        type="button"
        onClick={() => !loading && setIsOpen((prev) => !prev)}
        disabled={loading}
        aria-busy={loading}
        aria-label={`Selected hotel: ${selectedProperty?.name || "Choose a hotel"}`}
        className={`flex h-12 w-full items-center justify-between gap-3 rounded-2xl border bg-white px-3.5 shadow-xs transition-all duration-200 disabled:cursor-progress ${
          isOpen ? "border-[#c89b3c] ring-1 ring-[#c89b3c]" : "border-slate-200 hover:border-slate-300"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {loading ? (
            <>
              <div className="h-7 w-8 shrink-0 animate-pulse rounded-lg bg-slate-200" />
              <span className="h-4 w-28 animate-pulse rounded bg-slate-200" />
            </>
          ) : (
            <>
              <div className="relative h-7 w-8 shrink-0 overflow-hidden rounded-lg bg-slate-100 border border-slate-200">
                <PropertyImage src={selectedCover} name={selectedProperty?.name || "Property"} />
              </div>
              <span className="truncate text-sm font-bold text-[#061224]">
                {selectedProperty?.name ?? "Select a property"}
              </span>
            </>
          )}
        </div>
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#c89b3c]" />
        ) : (
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
              isOpen ? "rotate-180 text-[#c89b3c]" : ""
            }`}
          />
        )}
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full z-50 mt-1.5 w-full min-w-[240px] rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg shadow-slate-950/5 animate-in fade-in-50 zoom-in-95 duration-150">
          <div className="max-h-60 overflow-y-auto space-y-1">
            {properties.length ? (
              properties.map((property) => {
                const isSelected = property.id === selectedProperty?.id;
                return (
                  <button
                    key={property.id}
                    type="button"
                    onClick={() => {
                      onSelect(property.id);
                      setIsOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                      isSelected
                        ? "bg-[#fbf5e8] text-[#061224] font-bold"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-slate-100 text-[#061224]">
                        <Building2 className="h-3.5 w-3.5 text-slate-500" />
                      </div>
                      <span className="truncate">{property.name}</span>
                    </div>
                    {isSelected && <Check className="h-4 w-4 text-[#c89b3c] shrink-0" />}
                  </button>
                );
              })
            ) : <Link href="/partner/onboarding" className="block p-3 text-xs font-semibold">Add your first property</Link>
            }
          </div>
        </div>
      )}
    </div>
  );
}

export function PartnerShell({
  children,
  contentLoading = false,
}: {
  children: (data: PartnerDashboardData) => ReactNode;
  /** Keeps the route fallback visible while page-specific dashboard data loads. */
  contentLoading?: boolean;
}) {
  const data = usePartnerDashboardData();
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [accountError, setAccountError] = useState("");
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setSidebarCollapsed(true);
        return;
      }
      try {
        const saved = window.localStorage.getItem(
          "helpkey.partnerSidebarCollapsed",
        );
        setSidebarCollapsed(saved !== "false");
      } catch {
        setSidebarCollapsed(true);
      }
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [accountMenuOpen]);

  const displayName = data.user?.fullName?.trim() || "Partner";
  const initials = useMemo(() => toInitials(displayName), [displayName]);
  const coverImage = data.selectedProperty?.coverImageUrl || "";
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);

  const signOut = async () => {
    setSigningOut(true);
    setAccountError("");
    try {
      await logout();

    } catch (cause) {
      setAccountError(cause instanceof Error ? cause.message : "We could not sign you out. Please try again.");
      setSigningOut(false);
    }
  };

  const operationalClient = useQueryClient();
  useEffect(() => {
    const refresh = () => { if (data.selectedPropertyId) void invalidateOperationalQueries(operationalClient, data.selectedPropertyId); };
    window.addEventListener("operational-data-changed", refresh);
    window.addEventListener("stay-request-updated", refresh);
    return () => { window.removeEventListener("operational-data-changed", refresh); window.removeEventListener("stay-request-updated", refresh); };
  }, [operationalClient, data.selectedPropertyId]);
  const selected = data.selectedProperty;
  const onboardingRedirect = !data.loading && !data.error && (!selected || !hasSubmittedOnboarding(selected))
    ? onboardingDestination(selected) : null;
  useEffect(() => {
    if (onboardingRedirect) router.replace(onboardingRedirect);
  }, [onboardingRedirect, router]);
  const setupQuery = useQuery({ queryKey: ["partner", selected?.id, "pms"], enabled: !!selected?.id && !onboardingRedirect, queryFn: ({ signal }) => apiFetch<PmsStatus>(`/api/partner/properties/${selected!.id}/pms`, { signal }), refetchInterval: 15000 });
  const initialSetup = setupQuery.data?.marketplace.firstActivationPending === true;
  const arrivalsQuery = useQuery({
    queryKey: ["partner", selected?.id, "sidebar-arrivals"],
    enabled: !!selected?.id && !initialSetup && selected.permissions?.includes("reservation.read") === true,
    queryFn: ({ signal }) => apiFetch<{ count: number }>(`/api/partner/bookings/today-arrivals?${new URLSearchParams({ propertyId: selected!.id })}`, { signal, cache: "no-store" }),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const pmsActivated = setupQuery.data?.activated === true && setupQuery.data.state !== "disabled";
  const shiftRoute = pathname.startsWith("/partner/cashier-shifts");
  const shiftUnavailable = shiftRoute && !setupQuery.isPending && !pmsActivated;
  useEffect(() => {
    if (shiftUnavailable) router.replace("/partner/dashboard");
  }, [shiftUnavailable, router]);
  const required: Record<string, string> = { "/partner/cashier-shifts": "shift.operate", "/partner/dashboard": "reports.read", "/partner/reservations": "reservation.read", "/partner/rooms": "rooms.manage", "/partner/listing": "listing.manage", "/partner/reviews": "reviews.manage", "/partner/stay-customizations": "listing.manage" };
  const denied = selected?.permissions && required[pathname] && !selected.permissions.includes(required[pathname]) && !(pathname === "/partner/dashboard" && (initialSetup || setupQuery.isPending || setupQuery.isError));
  const blockedReason = !initialSetup && !setupQuery.isPending && !setupQuery.isError && ["/partner/dashboard", "/partner/reservations", "/partner/operations"].includes(pathname) ? selected?.operationsReason || null : null;
  // Content cannot report its loading state when an access/setup/error gate
  // prevents it from mounting. Never let that stale state cover the gate.
  const showLoading = data.loading || (!!selected && !data.error && !denied && !blockedReason && !initialSetup && !setupQuery.isError && !setupQuery.isPending && contentLoading);
  if (onboardingRedirect || (shiftRoute && (setupQuery.isPending || shiftUnavailable))) return <PartnerWorkspaceSkeleton />;
  return (
    <>
    {showLoading ? <div className="fixed inset-0 z-[100] overflow-y-auto"><PartnerWorkspaceSkeleton /></div> : null}
    <main
      className={`min-h-screen bg-[#f7f5f0] text-[#061224] font-sans transition-[padding] duration-300 ${
        sidebarCollapsed ? "lg:pl-20" : "lg:pl-[264px]"
      }`}
    >
      <PartnerSidebar initialSetup={initialSetup} pmsActivated={pmsActivated} approvalStatus={setupQuery.data?.marketplace.approvalStatus} reviewStage={setupQuery.data?.marketplace.reviewStage} owner={selected?.role === "owner"} permissions={selected?.permissions} propertyId={data.selectedPropertyId} date={data.reportingDate} todayArrivals={arrivalsQuery.isError ? undefined : arrivalsQuery.data?.count}
        open={menuOpen}
        collapsed={sidebarCollapsed}
        onClose={() => setMenuOpen(false)}
        onToggleCollapse={() =>
          setSidebarCollapsed((current) => {
            const next = !current;
            try {
              window.localStorage.setItem(
                "helpkey.partnerSidebarCollapsed",
                String(next),
              );
            } catch {
              // Ignore storage errors in restricted contexts.
            }
            return next;
          })
        }
      />

      <section className="mx-auto max-w-[1680px] space-y-4 px-3 py-4 sm:px-5 lg:px-6 2xl:px-8">
        <header className="grid gap-3 xl:grid-cols-[minmax(260px,320px)_minmax(260px,1fr)_auto] xl:items-center">
          <div className="flex items-center gap-3 lg:hidden">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#061224] shadow-2xs hover:bg-slate-50 active:scale-95 transition-all"
              aria-label="Open partner menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-lg font-bold text-[#061224]">
              Helpkey Partner
            </h1>
          </div>

          <PropertyDropdown
            properties={data.properties}
            selectedId={data.selectedProperty?.id ?? ""}
            onSelect={data.setSelectedPropertyId}
            selectedCover={coverImage}
            loading={data.loading}
          />

          {!initialSetup && (!selected?.permissions || selected.permissions.includes("reservation.read")) && <ReservationSearch key={data.selectedPropertyId} propertyId={data.selectedPropertyId} date={data.reportingDate} />}

          <div className="flex items-center justify-end gap-3 md:justify-self-end">
            <NotificationBell partner />
            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => { setAccountError(""); setAccountMenuOpen((open) => !open); }}
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                aria-label={`Open account menu for ${displayName}`}
                className="flex items-center gap-3 rounded-2xl px-1 py-1 text-left transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c]"
              >
                {data.user?.photoURL && failedAvatar !== data.user.photoURL ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img onError={() => setFailedAvatar(data.user!.photoURL)} src={data.user.photoURL} alt="" className="h-11 w-11 rounded-full object-cover shadow-xs ring-2 ring-[#c89b3c]/30" />
                ) : (
                  <div className="grid h-11 w-11 place-items-center rounded-full bg-[#061224] text-xs font-bold text-white shadow-xs ring-2 ring-[#c89b3c]/30">{initials}</div>
                )}
                <div className="hidden text-left sm:block"><p className="text-sm font-bold leading-tight text-[#061224]">{displayName}</p><p className="text-[11px] font-semibold capitalize text-slate-500">{selected?.role || "Owner"}</p></div>
                <ChevronDown className={`hidden h-4 w-4 text-slate-400 transition-transform sm:block ${accountMenuOpen ? "rotate-180" : ""}`} />
              </button>

              {accountMenuOpen ? (
                <div role="menu" aria-label="Account menu" className="absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-950/10">
                  <div className="border-b border-slate-100 px-3 py-3"><p className="truncate text-sm font-bold text-[#061224]">{displayName}</p><p className="mt-0.5 truncate text-xs text-slate-500">{data.user?.email ?? "Partner account"}</p></div>
                  <div className="py-1.5">
                    <Link role="menuitem" href="/profile" onClick={() => setAccountMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-[#061224]"><UserRound className="h-4 w-4 text-slate-500" />Account &amp; profile</Link>
                    <Link role="menuitem" href="/partner/onboarding" onClick={() => setAccountMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-[#061224]"><Building2 className="h-4 w-4 text-slate-500" />Your listings</Link>
                    <Link role="menuitem" href="/help" onClick={() => setAccountMenuOpen(false)} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-[#061224]"><CircleHelp className="h-4 w-4 text-slate-500" />Help Centre</Link>
                  </div>
                  <div className="border-t border-slate-100 pt-1.5">
                    <button type="button" role="menuitem" disabled={signingOut} onClick={() => void signOut()} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-wait disabled:opacity-60">{signingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}{signingOut ? "Signing out..." : "Sign out"}</button>
                    {accountError ? <p role="alert" className="px-3 pb-1 pt-2 text-xs font-medium text-rose-700">{accountError}</p> : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {data.error && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
            {data.error}
          </div>
        )}

        {data.loading ? null : data.error ? <button type="button" className="underline" onClick={() => void data.reload()}>Retry loading hotels</button> : (denied || blockedReason) && selected ? <WorkspaceAccessNotice property={selected} reason={blockedReason} /> : <div key={`${data.user?.uid}:${selected?.id}:${selected?.role}:${selected?.accessRevision}`}><HotelCapabilitiesProvider value={selected?.permissions ?? null}>{children(data)}{!initialSetup && selected?.permissions?.includes("reservation.read") && <ShellReservationWorkspace propertyId={selected.id} />}</HotelCapabilitiesProvider></div>}
      </section>
    </main>
    </>
  );
}
