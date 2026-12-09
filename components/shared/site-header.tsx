"use client";
import { Suspense } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { withoutStayOffer } from "@/lib/customer/stay-search";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { hasSubmittedOnboarding, onboardingDestination, type OnboardingAccessProperty } from "@/lib/partner/onboarding-access";

function usePartnerEntry(uid: string | undefined, isPartner: boolean) {
  const query = useQuery({
    queryKey: ["partner", "onboarding-entry", uid],
    enabled: Boolean(uid && isPartner),
    queryFn: ({ signal }) => apiFetch<{ properties: OnboardingAccessProperty[] }>("/api/partner/onboarding", { signal, cache: "no-store" }),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const properties = query.data?.properties;
  const hasSubmitted = properties?.some(hasSubmittedOnboarding) ?? false;
  return {
    href: hasSubmitted ? "/partner/dashboard" : onboardingDestination(properties?.[0]),
    label: hasSubmitted ? "Partner dashboard" : "Continue onboarding",
    description: hasSubmitted ? "Manage your property listings" : "Complete your property setup",
  };
}

type IconProps = {
  className?: string;
};

export type SiteHeaderNavItem = {
  label: string;
  href: string;
};

const TRAVELER_NAV_ITEMS: SiteHeaderNavItem[] = [
  { label: "Find Stays", href: "/search" },
  { label: "Deals", href: "/search" },
  { label: "For Business", href: "/join" },
  { label: "Help", href: "/help" },
];

const PARTNER_NAV_ITEMS: SiteHeaderNavItem[] = [
  { label: "Why list with us", href: "/partner" },
  { label: "How it works", href: "/join" },
  { label: "Help", href: "/help" },
];

/**
 * Shared brand mark used across every header variant so the logo never
 * drifts between pages.
 */
export function BrandMark({ tagline }: { tagline?: string }) {
  return (
    <span className="flex flex-col leading-none">
      <span className="flex items-center gap-2 text-[21px] font-bold tracking-[-0.03em]">
        <KeyIcon className="h-4 w-4 text-[var(--hk-gold-strong)]" />
        Helpkey
      </span>
      {tagline ? (
        <span className="mt-0.5 hidden text-[10px] font-medium leading-none text-white/75 sm:block">
          {tagline}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Single source of truth for the site header. Renders the traveler-facing
 * header (white, business/traveler audience toggle, auth-aware profile menu)
 * by default, or the partner header (navy, partner-specific nav) via
 * `variant="partner"`. Both variants share the same logo, typography scale,
 * and theme tokens so the header stays consistent across the app.
 */
export function SiteHeader(props: Parameters<typeof SiteHeaderContent>[0]) {
  return <Suspense fallback={<header className="h-20 border-b border-slate-200 bg-white" aria-label="Loading navigation" />}><SiteHeaderContent {...props} /></Suspense>;
}

function SiteHeaderContent({
  variant = "traveler",
  activeHref,
  onLoginClick,
  showAudienceToggle = true,
  stayType,
  onStayTypeChange,
  availableStayTypes,
}: {
  variant?: "traveler" | "partner";
  activeHref?: string;
  onLoginClick?: () => void;
  showAudienceToggle?: boolean;
  stayType?: "overnight" | "dayuse";
  onStayTypeChange?: (mode: "overnight" | "dayuse") => void;
  availableStayTypes?: Array<"overnight" | "dayuse">;
}) {
  if (variant === "partner") {
    return <PartnerHeader />;
  }

  return (
    <TravelerHeader
      activeHref={activeHref}
      onLoginClick={onLoginClick}
      showAudienceToggle={showAudienceToggle}
      stayType={stayType}
      onStayTypeChange={onStayTypeChange}
      availableStayTypes={availableStayTypes}
    />
  );
}

function TravelerHeader({
  activeHref,
  onLoginClick,
  showAudienceToggle,
  stayType,
  onStayTypeChange,
  availableStayTypes,
}: {
  activeHref?: string;
  onLoginClick?: () => void;
  showAudienceToggle: boolean;
  stayType?: "overnight" | "dayuse";
  onStayTypeChange?: (mode: "overnight" | "dayuse") => void;
  availableStayTypes?: Array<"overnight" | "dayuse">;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentStayType =
    stayType ??
    (searchParams?.get("bookingMode") === "hourly" ? "dayuse" : "overnight");

  const handleStayTypeChange = (mode: "overnight" | "dayuse") => {
    if (onStayTypeChange) {
      onStayTypeChange(mode);
      return;
    }
    const previousParams = new URLSearchParams(searchParams?.toString() ?? "");
    const bookingMode = mode === "dayuse" ? "hourly" : "overnight";
    const currentParams = (previousParams.get("bookingMode") ?? "overnight") === bookingMode
      ? previousParams
      : withoutStayOffer(previousParams);
    currentParams.set(
      "bookingMode",
      mode === "dayuse" ? "hourly" : "overnight",
    );
    if (mode === "dayuse") {
      currentParams.delete("checkOut");
      if (!currentParams.get("arrivalTime"))
        currentParams.set("arrivalTime", "10:00");
      if (!currentParams.get("durationMinutes"))
        currentParams.set("durationMinutes", "180");
    } else {
      currentParams.delete("arrivalTime");
      currentParams.delete("durationMinutes");
    }
    const pathname =
      typeof window !== "undefined" ? window.location.pathname : "/";
    router.push(`${pathname}?${currentParams.toString()}`);
  };
  const { appUser, loading, logout } = useAuth();
  const partnerEntry = usePartnerEntry(appUser?.uid, Boolean(appUser?.roles.includes("partner")));
  const [mounted, setMounted] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isProfileMenuOpen) return undefined;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node))
        setIsProfileMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsProfileMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isProfileMenuOpen]);

  const showUser = mounted && Boolean(appUser);
  const showLoading = mounted && loading;
  const isPartner = mounted && Boolean(appUser?.roles?.includes("partner"));
  const visibleNavItems = isPartner
    ? TRAVELER_NAV_ITEMS.filter((item) => item.label !== "For Business")
    : TRAVELER_NAV_ITEMS;
  const userLabel =
    appUser?.fullName.split(" ")[0] || appUser?.fullName || "Account";

  return (
    <header className="sticky top-0 z-50 border-b border-[rgba(196,198,206,0.7)] bg-white">
      <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-5 px-4 py-4 sm:px-6 lg:px-10">
        <div className="flex items-center gap-6 lg:gap-8">
          <Link href="/" className="text-[var(--hk-navy-strong)]">
            <BrandMark />
          </Link>
          <nav className="hidden items-center gap-6 lg:flex">
            {visibleNavItems.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={`border-b-2 pb-1 text-[14px] font-medium ${
                  activeHref === item.href
                    ? "border-[var(--hk-navy-strong)] text-[var(--hk-navy-strong)]"
                    : "border-transparent text-[var(--hk-muted)] hover:text-[var(--hk-navy-strong)]"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {showAudienceToggle ? (
          <div className="hidden lg:flex">
            <div className="flex items-center rounded-full border border-[var(--hk-border-strong)] bg-[var(--hk-surface-soft)] p-1">
              <button
                type="button"
                disabled={availableStayTypes && !availableStayTypes.includes("overnight")}
                onClick={() => handleStayTypeChange("overnight")}
                aria-pressed={currentStayType === "overnight"}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-[13px] disabled:opacity-40 disabled:cursor-not-allowed ${
                  currentStayType === "overnight"
                    ? "bg-[var(--hk-navy-strong)] text-white shadow-sm"
                    : "text-[var(--hk-ink)]"
                }`}
              >
                <BriefcaseIcon className="h-4 w-4" />
                <span className="font-medium">Overnight Stays</span>
              </button>
              <button
                type="button"
                disabled={availableStayTypes && !availableStayTypes.includes("dayuse")}
                onClick={() => handleStayTypeChange("dayuse")}
                aria-pressed={currentStayType === "dayuse"}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-[13px] disabled:opacity-40 disabled:cursor-not-allowed ${
                  currentStayType === "dayuse"
                    ? "bg-[var(--hk-navy-strong)] text-white shadow-sm"
                    : "text-[var(--hk-ink)]"
                }`}
              >
                <UsersIcon className="h-4 w-4" />
                <span className="font-medium">Hourly Stays</span>
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex items-center gap-2 sm:gap-3">
          <span
            aria-label="Currency: Indian Rupee"
            className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] font-semibold text-[var(--hk-ink)] sm:flex"
          >
            <GlobeIcon className="h-4 w-4 text-[var(--hk-muted)]" />
            INR
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-[var(--hk-navy-strong)] transition hover:bg-slate-50 lg:hidden"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
              {mobileMenuOpen ? (
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              )}
            </svg>
          </button>
          {showUser ? (
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsProfileMenuOpen((current) => !current)}
                aria-haspopup="menu"
                aria-expanded={isProfileMenuOpen}
                className="flex items-center gap-2 rounded-full bg-[var(--hk-navy-strong)] px-4 py-2.5 text-[14px] font-medium text-white shadow-sm hover:bg-[var(--hk-navy-panel)]"
              >
                <UserCircleIcon className="h-5 w-5" />
                <span className="max-w-24 truncate sm:max-w-none">
                  {userLabel}
                </span>
                <ChevronDownIcon
                  className={`h-4 w-4 transition-transform ${isProfileMenuOpen ? "rotate-180" : ""}`}
                />
              </button>
              {isProfileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Profile menu"
                  className="absolute right-0 top-[calc(100%+10px)] z-[60] w-72 overflow-hidden rounded-2xl border border-[var(--hk-border)] bg-white p-2 shadow-[0_18px_45px_rgba(15,31,56,0.18)]"
                >
                  <div className="border-b border-[var(--hk-border)] px-3 py-3">
                    <p className="truncate text-sm font-bold text-[var(--hk-navy-strong)]">
                      {appUser?.fullName || "Your account"}
                    </p>
                    <p className="mt-1 truncate text-xs text-[var(--hk-muted)]">
                      {appUser?.email ||
                        appUser?.phoneNumber ||
                        "Helpkey traveler"}
                    </p>
                  </div>
                  <div className="py-2">
                    <ProfileMenuLink
                      href="/profile"
                      onSelect={() => setIsProfileMenuOpen(false)}
                      label="My profile"
                      description="Personal details and preferences"
                    />
                    <ProfileMenuLink
                      href="/trips"
                      onSelect={() => setIsProfileMenuOpen(false)}
                      label="My bookings"
                      description="Upcoming stays and past trips"
                    />
                    <ProfileMenuLink
                      href="/wishlist"
                      onSelect={() => setIsProfileMenuOpen(false)}
                      label="Saved stays"
                      description="Your favorite properties"
                    />
                    {appUser?.roles.includes("partner") && (
                      <ProfileMenuLink
                        href={partnerEntry.href}
                        onSelect={() => setIsProfileMenuOpen(false)}
                        label={partnerEntry.label}
                        description={partnerEntry.description}
                      />
                    )}
                    {appUser?.roles.includes("admin") && (
                      <ProfileMenuLink
                        href="/admin"
                        onSelect={() => setIsProfileMenuOpen(false)}
                        label="Admin console"
                        description="Platform operations"
                      />
                    )}
                  </div>
                  <div className="border-t border-[var(--hk-border)] pt-2">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center rounded-xl px-3 py-3 text-left text-sm font-semibold text-red-700 hover:bg-red-50"
                    >
                      Log out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={onLoginClick}
              disabled={showLoading}
              className="flex items-center gap-2 rounded-full bg-[var(--hk-navy-strong)] px-5 py-2.5 text-[14px] font-medium text-white shadow-sm hover:bg-[var(--hk-navy-panel)] disabled:cursor-wait disabled:opacity-70"
            >
              <UserCircleIcon className="h-5 w-5" />
              Log in
            </button>
          )}
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 lg:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {visibleNavItems.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`rounded-xl px-3 py-2.5 text-sm font-semibold ${
                  activeHref === item.href
                    ? "bg-[var(--hk-surface-soft)] text-[var(--hk-navy-strong)]"
                    : "text-[var(--hk-ink)] hover:bg-slate-50"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          {showAudienceToggle && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--hk-border-strong)] bg-[var(--hk-surface-soft)] p-1">
                <button
                  type="button"
                  disabled={availableStayTypes && !availableStayTypes.includes("overnight")}
                  onClick={() => {
                    handleStayTypeChange("overnight");
                    setMobileMenuOpen(false);
                  }}
                  aria-pressed={currentStayType === "overnight"}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40 ${
                    currentStayType === "overnight"
                      ? "bg-[var(--hk-navy-strong)] text-white shadow-sm"
                      : "text-[var(--hk-ink)]"
                  }`}
                >
                  Overnight Stays
                </button>
                <button
                  type="button"
                  disabled={availableStayTypes && !availableStayTypes.includes("dayuse")}
                  onClick={() => {
                    handleStayTypeChange("dayuse");
                    setMobileMenuOpen(false);
                  }}
                  aria-pressed={currentStayType === "dayuse"}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40 ${
                    currentStayType === "dayuse"
                      ? "bg-[var(--hk-navy-strong)] text-white shadow-sm"
                      : "text-[var(--hk-ink)]"
                  }`}
                >
                  Hourly Stays
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

function PartnerHeader() {
  const { appUser, logout } = useAuth();
  const partnerEntry = usePartnerEntry(appUser?.uid, Boolean(appUser?.roles.includes("partner")));
  const [mounted, setMounted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  const showUser = mounted && Boolean(appUser);
  const userLabel =
    appUser?.fullName?.split(" ")[0] || appUser?.fullName || "Partner";

  return (
    <header className="bg-[var(--hk-navy-strong)] text-white shadow-[0_4px_20px_rgba(7,22,51,0.18)]">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-3 px-3 sm:px-6 lg:px-10">
        <Link href="/" className="min-w-0 text-white">
          <BrandMark tagline="Hotels for a better tomorrow" />
        </Link>

        <div className="flex items-center gap-2 lg:hidden">
          <Link
            href="/help"
            className="inline-flex min-h-11 items-center rounded-lg px-2.5 text-sm font-semibold text-white/90 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Help
          </Link>
          <button
            type="button"
            onClick={() => setMobileNavOpen((open) => !open)}
            aria-expanded={mobileNavOpen}
            aria-label={mobileNavOpen ? "Close partner menu" : "Open partner menu"}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <span>{showUser ? userLabel : "Menu"}</span>
            <ChevronDownIcon
              className={`h-4 w-4 transition-transform ${mobileNavOpen ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        <nav
          aria-label="Partner navigation"
          className="hidden items-center gap-6 text-sm font-medium text-white/90 lg:flex"
        >
          {PARTNER_NAV_ITEMS.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="transition-colors hover:text-white"
            >
              {item.label}
            </Link>
          ))}
          <span className="h-5 w-px bg-white/25" />
          {showUser ? (
            <div className="flex items-center gap-4">
              <Link
                href={partnerEntry.href}
                className="inline-flex items-center gap-1.5 font-semibold text-[var(--hk-gold-light)] transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--hk-gold-light)]"
              >
                {partnerEntry.label} <ArrowRightIcon className="h-3.5 w-3.5" />
              </Link>
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((current) => !current)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm font-semibold text-white transition hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <UserCircleIcon className="h-4 w-4" />
                  <span className="max-w-28 truncate">{userLabel}</span>
                  <ChevronDownIcon
                    className={`h-4 w-4 transition-transform ${menuOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {menuOpen ? (
                  <div
                    role="menu"
                    aria-label="Partner account menu"
                    className="absolute right-0 top-[calc(100%+10px)] z-[60] w-64 overflow-hidden rounded-2xl border border-[var(--hk-border)] bg-white p-2 text-[var(--hk-ink)] shadow-[0_18px_45px_rgba(15,31,56,0.18)]"
                  >
                    <div className="border-b border-[var(--hk-border)] px-3 py-2.5">
                      <p className="truncate text-sm font-bold text-[var(--hk-navy-strong)]">
                        {appUser?.fullName || "Partner account"}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--hk-muted)]">
                        {appUser?.email || appUser?.phoneNumber || "Signed in"}
                      </p>
                    </div>
                    <div className="py-1.5">
                      <ProfileMenuLink
                        href="/partner/onboarding"
                        onSelect={() => setMenuOpen(false)}
                        label="Your listings"
                        description="Resume drafts or add a property"
                      />
                      <ProfileMenuLink
                        href={partnerEntry.href}
                        onSelect={() => setMenuOpen(false)}
                        label={partnerEntry.label}
                        description={partnerEntry.description}
                      />
                      <ProfileMenuLink
                        href="/help"
                        onSelect={() => setMenuOpen(false)}
                        label="Partner help"
                        description="Guides and support"
                      />
                    </div>
                    <div className="border-t border-[var(--hk-border)] pt-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          void logout();
                        }}
                        className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-700 hover:bg-red-50"
                      >
                        Log out
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <span className="text-white/75">Already a partner?</span>
              <Link
                href="/partner/dashboard"
                className="inline-flex items-center gap-2 font-bold text-[var(--hk-gold-light)] transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--hk-gold-light)]"
              >
                Sign in <ArrowRightIcon className="h-3.5 w-3.5" />
              </Link>
            </>
          )}
        </nav>
      </div>

      {mobileNavOpen ? (
        <nav
          aria-label="Mobile partner navigation"
          className="border-t border-white/15 bg-[var(--hk-primary)] px-3 py-3 lg:hidden"
        >
          <div className="flex flex-col gap-1">
            {showUser ? (
              <>
                <Link
                  href={partnerEntry.href}
                  onClick={() => setMobileNavOpen(false)}
                  className="flex min-h-11 items-center justify-between rounded-lg px-3 text-sm font-bold text-[var(--hk-gold-light)] hover:bg-white/10"
                >
                  <span>{partnerEntry.label}</span>
                  <ArrowRightIcon className="h-4 w-4" />
                </Link>
                <Link
                  href="/partner/onboarding"
                  onClick={() => setMobileNavOpen(false)}
                  className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-white/90 hover:bg-white/10"
                >
                  Your listings
                </Link>
              </>
            ) : (
              <Link
                href="/partner/dashboard"
                onClick={() => setMobileNavOpen(false)}
                className="flex min-h-11 items-center justify-between rounded-lg px-3 text-sm font-bold text-[var(--hk-gold-light)] hover:bg-white/10"
              >
                <span>Already a partner? Sign in</span>
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            )}
            {PARTNER_NAV_ITEMS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-white/90 hover:bg-white/10"
              >
                {item.label}
              </Link>
            ))}
            {showUser ? (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  void logout();
                }}
                className="mt-1 flex min-h-11 w-full items-center rounded-lg border-t border-white/15 px-3 pt-2 text-left text-sm font-semibold text-rose-300 hover:bg-white/10"
              >
                Log out
              </button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </header>
  );
}

function ProfileMenuLink({
  href,
  label,
  description,
  onSelect,
}: {
  href: string;
  label: string;
  description: string;
  onSelect: () => void;
}) {
  return (
    <Link
      href={href}
      role="menuitem"
      onClick={onSelect}
      className="block rounded-xl px-3 py-2.5 text-left hover:bg-[var(--hk-surface-soft)]"
    >
      <p className="text-sm font-semibold text-[var(--hk-navy-strong)]">
        {label}
      </p>
      <p className="mt-0.5 text-xs text-[var(--hk-muted)]">{description}</p>
    </Link>
  );
}

function KeyIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M14.5 8.5a4.5 4.5 0 1 1-8.63 1.75A4.5 4.5 0 0 1 14.5 8.5ZM14.5 8.5H22m-3.5 0v3.25m-3.25-3.25V12"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.5" cy="8.5" r="1.1" fill="currentColor" />
    </svg>
  );
}

function GlobeIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 0c2.35 0 4.25-4.03 4.25-9S14.35 3 12 3 7.75 7.03 7.75 12 9.65 21 12 21Zm-8-9h16M5.56 6.75h12.88M5.56 17.25h12.88"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronDownIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="m5 7.5 5 5 5-5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UserCircleIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 8a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-5-2.2c.91-1.7 2.74-2.8 5-2.8s4.09 1.1 5 2.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BriefcaseIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M8 7V5.75C8 4.78 8.78 4 9.75 4h4.5C15.22 4 16 4.78 16 5.75V7m-8 3.5h8m-12 7h16A1.5 1.5 0 0 0 21.5 16V8.5A1.5 1.5 0 0 0 20 7H4A1.5 1.5 0 0 0 2.5 8.5V16A1.5 1.5 0 0 0 4 17.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UsersIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 11c1.66 0 3-1.34 3-3s-1.34-3-3-3m-8 6c1.66 0 3-1.34 3-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3Zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4Zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45v2h6v-2c0-2.66-4.33-4-7-4Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ArrowRightIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M5 12h14m-6-7 7 7-7 7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
