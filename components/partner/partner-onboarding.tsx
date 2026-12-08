"use client";

import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BedDouble,
  Building2,
  Check,
  ChevronDown,
  ClipboardList,
  Clock3,
  CreditCard,
  FileText,
  Headphones,
  ImageIcon,
  Loader2,
  MapPin,
  Plus,
  ShieldCheck,
  UsersRound,
  Wifi,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PropertySetup } from "@/components/partner/property-setup";
import { SiteHeader } from "@/components/shared/site-header";

export type OnboardingProperty = {
  id: string;
  name: string;
  status: string;
  approvalStatus: string;
  role?: string;
  submittedAt?: string | null;
  address?: { city?: string; state?: string };
  coverImageUrl?: string | null;
  updatedAt?: string | null;
  onboarding?: { currentStep: number; completedSteps?: number[] };
};

const SETUP_STEP_META = [
  { id: 1, label: "Property type" },
  { id: 2, label: "Location" },
  { id: 3, label: "Property details" },
  { id: 5, label: "Facilities" },
  { id: 6, label: "Photos" },
] as const;

const STEP_COUNT = SETUP_STEP_META.length;
const setupSteps = SETUP_STEP_META.map((s) => s.label);

const propertyTypeOptions: Array<[string, string]> = [
  ["hotel", "Hotel"],
  ["apartment", "Apartment"],
  ["villa", "Villa"],
  ["resort", "Resort"],
  ["hostel", "Hostel"],
  ["guest_house", "Guest House"],
  ["homestay", "Homestay"],
  ["other", "Other"],
];

const isDraft = (property: OnboardingProperty) =>
  property.status === "draft" &&
  !["approved", "pending"].includes(property.approvalStatus);

const canDiscard = (property: OnboardingProperty) => isDraft(property) && property.approvalStatus === "not_submitted" && !property.submittedAt && (!property.role || property.role === "owner");

function completedStepIds(property: OnboardingProperty): Set<number> {
  if (property.onboarding?.completedSteps?.length) {
    return new Set(
      property.onboarding.completedSteps.filter((step) =>
        SETUP_STEP_META.some((m) => m.id === step),
      ),
    );
  }
  const current = property.onboarding?.currentStep ?? 1;
  return new Set(
    SETUP_STEP_META.filter((m) => m.id < current).map((m) => m.id),
  );
}

function completedStepCount(property: OnboardingProperty) {
  return completedStepIds(property).size;
}

function nextSetupStepMeta(property: OnboardingProperty) {
  const done = completedStepIds(property);
  const current = property.onboarding?.currentStep ?? 1;
  return (
    SETUP_STEP_META.find((m) => m.id >= current && !done.has(m.id)) ??
    SETUP_STEP_META.find((m) => !done.has(m.id)) ??
    SETUP_STEP_META[SETUP_STEP_META.length - 1]
  );
}

function statusDetails(property: OnboardingProperty) {
  if (isDraft(property)) {
    const complete = completedStepCount(property);
    const nextStep = nextSetupStepMeta(property);
    return {
      label: `Draft · ${complete} of ${STEP_COUNT} complete`,
      action:
        complete > 0 && nextStep ? `Continue to ${nextStep.label}` : "Resume setup",
      href: `/partner/onboarding?propertyId=${property.id}`,
      tone: "bg-amber-50 text-amber-800 border border-amber-200/70",
      complete,
    };
  }
  if (property.approvalStatus === "approved") {
    return {
      label: "Live",
      action: "Manage property",
      href: `/partner/listing?propertyId=${property.id}`,
      tone: "bg-emerald-50 text-emerald-800 border border-emerald-200/70",
      complete: STEP_COUNT,
    };
  }
  if (property.approvalStatus === "pending") {
    return {
      label: "Under review",
      action: "View status",
      href: `/partner/listing?propertyId=${property.id}`,
      tone: "bg-sky-50 text-sky-800 border border-sky-200/70",
      complete: STEP_COUNT,
    };
  }
  if (property.approvalStatus === "changes_requested") {
    return {
      label: "Action needed",
      action: "Review changes",
      href: `/partner/onboarding?propertyId=${property.id}`,
      tone: "bg-rose-50 text-rose-800 border border-rose-200/70",
      complete: completedStepCount(property),
    };
  }
  if (property.approvalStatus === "rejected") {
    return {
      label: "Not approved",
      action: "View feedback",
      href: `/partner/listing?propertyId=${property.id}`,
      tone: "bg-rose-50 text-rose-800 border border-rose-200/70",
      complete: completedStepCount(property),
    };
  }
  return {
    label: "Listing",
    action: "View",
    href: `/partner/listing?propertyId=${property.id}`,
    tone: "bg-slate-100 text-slate-700 border border-slate-200",
    complete: completedStepCount(property),
  };
}

export function savedLabel(value?: string | null, now = Date.now()) {
  if (!value) return "Last edited recently";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Last edited recently";
  const minutes = Math.max(0, Math.floor((now - date.valueOf()) / 60_000));
  if (minutes < 1) return "Last edited just now";
  if (minutes < 60) return `Last edited ${minutes}m ago`;
  if (minutes < 1_440) return `Last edited ${Math.floor(minutes / 60)}h ago`;
  return `Last edited ${Math.floor(minutes / 1_440)}d ago`;
}

function locationLabel(property?: OnboardingProperty) {
  return (
    [property?.address?.city, property?.address?.state]
      .filter(Boolean)
      .join(", ") || "India"
  );
}

export function validateOnboardingField(name: string, value: string): string {
  const trimmed = value.trim();
  if (name === "name") {
    if (trimmed.length < 2) {
      return "Please enter your property name (at least 2 characters).";
    }
    if (trimmed.length > 140) {
      return "Property name must be 140 characters or fewer.";
    }
    return "";
  }
  if (name === "propertyType") {
    return trimmed
      ? ""
      : "Choose the property type that best describes your place.";
  }
  return "";
}

async function fetchDashboardProperties(
  signal?: AbortSignal,
): Promise<OnboardingProperty[]> {
  const response = await fetch("/api/partner/onboarding", {
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error("We could not load your listings.");
  const result = (await response.json()) as {
    properties?: OnboardingProperty[];
  };
  return result.properties ?? [];
}

export function PartnerOnboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activePropertyId = searchParams.get("propertyId");

  const [properties, setProperties] = useState<OnboardingProperty[]>([]);
  const [loadingListings, setLoadingListings] = useState(!activePropertyId);
  const [listingsError, setListingsError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showNewProperty, setShowNewProperty] = useState(false);
  const [focusNewForm, setFocusNewForm] = useState(false);
  const [discardTarget, setDiscardTarget] = useState<OnboardingProperty | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [discardError, setDiscardError] = useState("");
  const discardDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (discardTarget) discardDialog.current?.showModal(); }, [discardTarget]);

  async function discardDraft() {
    if (!discardTarget || discarding) return;
    setDiscarding(true); setDiscardError("");
    try {
      const response = await fetch(`/api/partner/properties/${encodeURIComponent(discardTarget.id)}/discard`, { method: "POST" });
      if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.error?.message || result.message || (typeof result.error === "string" ? result.error : "Could not discard this draft. Please try again.")); }
      setProperties(items => items.filter(item => item.id !== discardTarget.id));
      discardDialog.current?.close(); setDiscardTarget(null);
    } catch (error) { setDiscardError(error instanceof Error ? error.message : "Could not discard this draft. Please try again."); }
    finally { setDiscarding(false); }
  }

  const retryListings = useCallback(() => {
    setLoadingListings(true);
    setListingsError("");
    void fetchDashboardProperties()
      .then((items) => {
        setProperties(items);
        setListingsError("");
      })
      .catch((cause) => {
        setListingsError(
          cause instanceof Error
            ? cause.message
            : "We could not load your listings.",
        );
      })
      .finally(() => {
        setLoadingListings(false);
      });
  }, []);

  useEffect(() => {
    if (activePropertyId) return undefined;
    const controller = new AbortController();
    void fetchDashboardProperties(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setProperties(items);
          setListingsError("");
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setListingsError(
          cause instanceof Error
            ? cause.message
            : "We could not load your listings.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingListings(false);
        }
      });
    return () => controller.abort();
  }, [activePropertyId]);

  const { drafts, managed } = useMemo(() => {
    const newest = [...properties].sort(
      (a, b) => Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? ""),
    );
    return {
      drafts: newest.filter(isDraft),
      managed: newest.filter((property) => !isDraft(property)),
    };
  }, [properties]);

  async function submit(form: FormData) {
    const name = String(form.get("name") ?? "").trim();
    const propertyType = String(form.get("propertyType") ?? "").trim();

    if (name.length < 2 || !propertyType) {
      setSubmitError("Please complete all required property details above.");
      return;
    }

    setSaving(true);
    setSubmitError("");
    try {
      const response = await fetch("/api/partner/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDraft: true,
          name,
          propertyType,
        }),
      });
      const result = (await response.json()) as {
        propertyId?: string;
        error?: string;
      };
      if (!response.ok || !result.propertyId) {
        throw new Error(result.error ?? "Could not create your draft listing.");
      }
      router.push(`/partner/onboarding?propertyId=${result.propertyId}`);
    } catch (cause) {
      setSubmitError(
        cause instanceof Error
          ? cause.message
          : "Could not create your draft listing.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (activePropertyId) return <PropertySetup propertyId={activePropertyId} />;

  const featuredDraft = drafts[0];
  const shouldShowSetupCard =
    !loadingListings && (!featuredDraft || showNewProperty);
  const isReturningHub = Boolean(!loadingListings && featuredDraft && !showNewProperty);

  return (
    <main className="min-h-screen bg-[var(--hk-background-warm)] text-[var(--hk-ink)]">
      <SiteHeader variant="partner" />
      {discardTarget && <dialog ref={discardDialog} onCancel={event => { if (discarding) event.preventDefault(); }} onClose={() => { if (!discarding) setDiscardTarget(null); }} aria-labelledby="discard-title" aria-describedby="discard-description" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50">
        <h2 id="discard-title" className="text-lg font-bold">Discard this draft?</h2>
        <p id="discard-description" className="mt-2 text-sm leading-relaxed text-slate-600">“{discardTarget.name}” will be removed from your listings, including its saved setup. Its uploaded photos and verification documents will be deleted. You won’t be able to continue this draft.</p>
        {discardError && <p role="alert" className="mt-3 text-sm text-rose-700">{discardError}</p>}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" disabled={discarding} onClick={() => discardDialog.current?.close()} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold disabled:opacity-50">Keep draft</button>
          <button type="button" disabled={discarding} onClick={discardDraft} className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50">{discarding ? "Discarding…" : "Discard draft"}</button>
        </div>
      </dialog>}

      <div className="mx-auto max-w-[1200px] space-y-6 px-3 py-5 sm:px-4 sm:py-6 lg:px-5 xl:px-0">
        {isReturningHub ? (
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--hk-gold-strong)]">
              Helpkey Partners
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--hk-ink)] sm:text-3xl">
              Continue your listing
            </h1>
            <p className="mt-1 text-sm text-[var(--hk-muted)]">
              Pick up right where you left off, or start a separate property
              draft.
            </p>
          </div>
        ) : null}

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4">
            {!loadingListings && !featuredDraft ? (
              <MobileChecklistBanner />
            ) : null}

            {loadingListings ? <ListingHubSkeleton /> : null}

            {!loadingListings && listingsError ? (
              <LoadListingsError onRetry={retryListings} />
            ) : null}

            {!loadingListings && featuredDraft ? (
              <ResumeStrip property={featuredDraft} onDiscard={() => { setDiscardError(""); setDiscardTarget(featuredDraft); }} />
            ) : null}

            {shouldShowSetupCard ? (
              <SetupCard
                error={submitError}
                onSubmit={submit}
                saving={saving}
                hasDraft={Boolean(featuredDraft)}
                focusOnMount={focusNewForm}
                onCancel={
                  featuredDraft
                    ? () => {
                        setShowNewProperty(false);
                        setFocusNewForm(false);
                        setSubmitError("");
                      }
                    : undefined
                }
              />
            ) : null}

            {isReturningHub ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-[var(--hk-border)] bg-white p-4 shadow-[var(--hk-shadow-soft)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--hk-ink)]">
                    Hosting another hotel or stay?
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--hk-muted)]">
                    Start a separate draft without affecting your current setup.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewProperty(true);
                    setFocusNewForm(true);
                  }}
                  className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--hk-primary)] bg-white px-4 text-sm font-bold text-[var(--hk-primary)] transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-primary)] sm:w-auto"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add another property</span>
                </button>
              </div>
            ) : null}
          </div>

          <PartnerGuidance featuredDraft={isReturningHub ? featuredDraft : undefined} />
        </div>

        {(drafts.length > 1 || managed.length > 0) && (
          <section className="min-w-0 rounded-2xl border border-[var(--hk-border)] bg-white p-4 shadow-[var(--hk-shadow-soft)] sm:p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[.2em] text-[var(--hk-gold-strong)]">
                  Your listings
                </p>
                <h2 className="mt-0.5 text-base font-bold text-[var(--hk-ink)]">
                  Your properties
                </h2>
              </div>
              {managed.length > 0 ? (
                <Link
                  href="/partner/dashboard"
                  className="inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-[var(--hk-primary)] hover:text-[var(--hk-gold-strong)]"
                >
                  View dashboard <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : null}
            </div>

            {drafts.length > 1 ? (
              <>
                <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-[var(--hk-muted)]">
                  More drafts
                </h3>
                <div className="mt-2.5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {drafts.slice(1).map((property) => (
                    <ListingRow key={property.id} property={property} onDiscard={() => { setDiscardError(""); setDiscardTarget(property); }} />
                  ))}
                </div>
              </>
            ) : null}

            {managed.length ? (
              <>
                <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-[var(--hk-muted)]">
                  Live &amp; under review
                </h3>
                <div className="mt-2.5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {managed.map((property) => (
                    <ListingRow key={property.id} property={property} onDiscard={() => { setDiscardError(""); setDiscardTarget(property); }} />
                  ))}
                </div>
              </>
            ) : null}
          </section>
        )}

        {!featuredDraft && managed.length === 0 ? (
          <section className="min-w-0">
            <div className="mb-3 flex items-end justify-between gap-4">
              <h2 className="text-base font-bold text-[var(--hk-ink)]">
                Why partner with Helpkey
              </h2>
              <p className="hidden text-xs font-medium text-[var(--hk-muted)] sm:block">
                More than hotels, we grow together.
              </p>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              <Benefit
                icon={<UsersRound className="h-5 w-5" />}
                title="Reach ready-to-book guests"
                text="Get your property in front of travelers looking for overnight and hourly stays."
              />
              <Benefit
                icon={<BarChart3 className="h-5 w-5" />}
                title="Manage bookings easily"
                text="Update availability, room rates, and policies from one simple dashboard."
              />
              <Benefit
                icon={<CreditCard className="h-5 w-5" />}
                title="Secure, predictable payouts"
                text="Get paid on time with transparent settlement statements and GST invoices."
              />
            </div>
          </section>
        ) : null}

        <footer className="flex flex-col gap-3 border-t border-[var(--hk-border)] pt-5 text-xs text-[var(--hk-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>
            Your draft stays private until you submit all required details for
            Helpkey review.
          </p>
          <div className="flex flex-wrap items-center gap-4 font-semibold text-[var(--hk-primary)]">
            <Link href="/help" className="hover:underline">
              Help Centre
            </Link>
            <Link href="/terms" className="hover:underline">
              Partner Terms
            </Link>
            <Link href="/privacy" className="hover:underline">
              Privacy Policy
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}

function MobileChecklistBanner() {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-[var(--hk-border)] bg-white shadow-[var(--hk-shadow-soft)] lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <ClipboardList className="h-4 w-4 shrink-0 text-[var(--hk-gold-strong)]" />
          <span className="truncate text-xs font-bold text-[var(--hk-ink)] sm:text-sm">
            What you&apos;ll need (10–15 min)
          </span>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--hk-muted)] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open ? (
        <div className="border-t border-[var(--hk-border)] px-4 pb-3.5 pt-3">
          <ul className="grid gap-2 text-xs font-medium text-[var(--hk-ink)] sm:grid-cols-2">
            <GuideItem
              icon={<MapPin className="h-3.5 w-3.5 text-[var(--hk-muted)]" />}
              text="Property address & map pin"
            />
            <GuideItem
              icon={<BedDouble className="h-3.5 w-3.5 text-[var(--hk-muted)]" />}
              text="Room types & nightly/hourly prices"
            />
            <GuideItem
              icon={<ImageIcon className="h-3.5 w-3.5 text-[var(--hk-muted)]" />}
              text="3 hotel photos and a cover"
            />
            <GuideItem
              icon={<Wifi className="h-3.5 w-3.5 text-[var(--hk-muted)]" />}
              text="Amenities & house rules"
            />
            <GuideItem
              icon={<ShieldCheck className="h-3.5 w-3.5 text-[var(--hk-muted)]" />}
              text="Verification documents"
            />
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ResumeStrip({ property, onDiscard }: { property: OnboardingProperty; onDiscard: () => void }) {
  const status = statusDetails(property);
  const doneSet = completedStepIds(property);
  const nextStep = nextSetupStepMeta(property);
  const progressPct = Math.round((status.complete / STEP_COUNT) * 100);

  return (
    <article className="space-y-4 rounded-2xl border border-[var(--hk-border)] bg-white p-4 shadow-[var(--hk-shadow-soft)] sm:p-5">
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--hk-border)] bg-[#FBF3DF] text-[var(--hk-primary)] sm:h-15 sm:w-16">
            {property.coverImageUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={property.coverImageUrl}
                alt={`${property.name} cover`}
                className="h-full w-full object-cover"
              />
            ) : (
              <Building2 className="h-6 w-6 text-[var(--hk-gold-strong)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${status.tone}`}
              >
                {status.label}
              </span>
              <span className="text-xs font-medium text-[var(--hk-muted)]">
                {savedLabel(property.updatedAt)}
              </span>
            </div>
            <h2 className="mt-1 truncate text-lg font-bold text-[var(--hk-ink)]">
              {property.name}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[var(--hk-muted)]">
              {locationLabel(property)}
            </p>
          </div>
        </div>

        <Link
          href={status.href}
          className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--hk-primary)] px-4 text-sm font-bold text-white shadow-xs transition hover:bg-[var(--hk-primary-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-primary)] sm:w-auto"
        >
          <span>{status.action}</span>
          <ArrowRight className="h-4 w-4 text-[#FED88B]" />
        </Link>
      </div>

      {canDiscard(property) && <button type="button" onClick={onDiscard} className="min-h-10 text-xs font-semibold text-rose-700 underline decoration-rose-300 underline-offset-4 hover:text-rose-900">Discard draft</button>}

      {/* Progress Meter */}
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-[var(--hk-primary)] transition-all duration-300"
            style={{ width: `${Math.max(8, progressPct)}%` }}
          />
        </div>
        <span className="shrink-0 text-xs font-bold text-[var(--hk-primary)]">
          {progressPct}%
        </span>
      </div>

      {/* Clean Step Roadmap (connected horizontal on md+, compact summary on mobile) */}
      <div className="border-t border-slate-100 pt-3.5">
        <p className="text-xs font-semibold text-[var(--hk-muted)] md:hidden">
          Next step:{" "}
          <span className="font-bold text-[var(--hk-primary)]">
            {nextStep.label}
          </span>
        </p>

        <ol
          aria-label="Draft step progress"
          className="hidden grid-cols-5 gap-1 md:grid"
        >
          {SETUP_STEP_META.map((step, index) => {
            const isDone = doneSet.has(step.id);
            const isNext = step.id === nextStep.id && !isDone;
            const clickable = isDone || isNext;
            const stepHref = `/partner/onboarding?propertyId=${property.id}&step=${step.id}`;

            const inner = (
              <>
                <span
                  className={`relative z-10 grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold transition-colors ${
                    isDone
                      ? "bg-emerald-600 text-white"
                      : isNext
                        ? "bg-[var(--hk-primary)] text-white ring-4 ring-[#FBF3DF]"
                        : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {isDone ? <Check className="h-3.5 w-3.5 stroke-[2.5]" /> : index + 1}
                </span>
                <span
                  className={`truncate text-[11px] ${
                    isDone
                      ? "font-semibold text-emerald-700"
                      : isNext
                        ? "font-bold text-[var(--hk-primary)]"
                        : "font-medium text-slate-400"
                  }`}
                >
                  {step.label}
                </span>
              </>
            );

            return (
              <li
                key={step.id}
                className="relative flex min-w-0 flex-col items-center gap-1.5 text-center"
              >
                {index < SETUP_STEP_META.length - 1 ? (
                  <span
                    className={`absolute left-1/2 top-3 h-px w-full ${
                      isDone ? "bg-emerald-300" : "bg-slate-200"
                    }`}
                  />
                ) : null}
                {clickable ? (
                  <Link
                    href={stepHref}
                    className="relative z-10 flex w-full flex-col items-center gap-1.5 rounded-lg px-1 py-0.5 transition hover:opacity-80"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div className="relative z-10 flex w-full flex-col items-center gap-1.5 px-1 py-0.5">
                    {inner}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </article>
  );
}

function SetupCard({
  error,
  onSubmit,
  saving,
  hasDraft,
  focusOnMount,
  onCancel,
}: {
  error: string;
  onSubmit: (form: FormData) => Promise<void>;
  saving: boolean;
  hasDraft: boolean;
  focusOnMount?: boolean;
  onCancel?: () => void;
}) {
  const nameInputRef = useRef<HTMLInputElement>(null);
  const propertyTypeRef = useRef<HTMLSelectElement>(null);

  const [values, setValues] = useState({
    name: "",
    propertyType: "",
  });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (focusOnMount) {
      nameInputRef.current?.focus();
    }
  }, [focusOnMount]);

  const handleFieldChange = (name: "name" | "propertyType", value: string) => {
    setValues((current) => ({ ...current, [name]: value }));
    if (touched[name] || fieldErrors[name]) {
      setFieldErrors((current) => ({
        ...current,
        [name]: validateOnboardingField(name, value),
      }));
    }
  };

  const handleBlur = (name: "name" | "propertyType", value: string) => {
    if (!value.trim() && !touched[name]) return;
    setTouched((current) => ({ ...current, [name]: true }));
    setFieldErrors((current) => ({
      ...current,
      [name]: validateOnboardingField(name, value),
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextErrors: Record<string, string> = {};
    for (const field of ["name", "propertyType"] as const) {
      const message = validateOnboardingField(
        field,
        String(form.get(field) ?? ""),
      );
      if (message) nextErrors[field] = message;
    }

    setTouched({ name: true, propertyType: true });
    setFieldErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.name) nameInputRef.current?.focus();
      else if (nextErrors.propertyType) propertyTypeRef.current?.focus();
      return;
    }

    void onSubmit(form);
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="overflow-hidden rounded-2xl border border-[var(--hk-border)] bg-white shadow-[var(--hk-shadow-card)]"
    >
      <div className="border-b border-[var(--hk-border)] bg-[#071633] bg-[linear-gradient(120deg,#071633_0%,#0b2c4f_68%,#173f67_100%)] px-4 py-5 text-white sm:px-7 sm:py-7">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[.2em] text-[var(--hk-gold-light)]">
              Helpkey Partners
            </p>
            <h1 className="mt-2 text-2xl font-bold leading-snug tracking-tight sm:text-3xl">
              {hasDraft
                ? "Add another property"
                : "Let\u2019s create your property listing"}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/80">
              Start with a few basic details. Each completed step saves when you
              continue, so you can pause and finish anytime.
            </p>
          </div>
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Cancel adding new property"
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="px-4 pt-5 sm:px-7">
        <Stepper />
      </div>

      <div className="mx-4 mt-5 border-t border-slate-200/80 pb-6 pt-5 sm:mx-7 sm:mt-6 sm:pb-7">
        <div>
          <h2 className="text-base font-bold text-[var(--hk-ink)]">
            Start with the property basics
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--hk-muted)] sm:text-sm">
            We&apos;ll create your private draft from these details and take you
            straight to location setup.
          </p>
        </div>

        <div className="mt-5 grid gap-x-5 gap-y-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label
              className="block text-xs font-semibold text-[var(--hk-ink)] sm:text-sm"
              htmlFor="property-name"
            >
              Property name <span className="text-rose-600">*</span>
            </label>
            <input
              ref={nameInputRef}
              id="property-name"
              name="name"
              minLength={2}
              maxLength={140}
              required
              value={values.name}
              onChange={(event) => handleFieldChange("name", event.target.value)}
              onBlur={(event) => handleBlur("name", event.target.value)}
              placeholder="e.g. The Sunrise Hotel"
              aria-describedby={
                fieldErrors.name ? "property-name-error" : "property-name-help"
              }
              aria-invalid={Boolean(fieldErrors.name)}
              className={`mt-1.5 h-12 w-full rounded-xl border px-3.5 text-sm font-normal text-[var(--hk-ink)] outline-none transition placeholder:text-slate-400 focus:ring-2 ${
                fieldErrors.name
                  ? "border-rose-500 focus:border-rose-600 focus:ring-rose-100"
                  : "border-slate-300 focus:border-[var(--hk-primary)] focus:ring-[#0b1f3a]/15"
              }`}
            />
            {fieldErrors.name ? (
              <p
                id="property-name-error"
                aria-live="polite"
                className="mt-1.5 text-xs font-semibold text-rose-700"
              >
                {fieldErrors.name}
              </p>
            ) : (
              <p
                id="property-name-help"
                className="mt-1.5 text-xs font-normal text-[var(--hk-muted)]"
              >
                Use the public name guests see on your signboard or Google Maps.
              </p>
            )}
          </div>

          <div className="min-w-0">
            <label
              className="block text-xs font-semibold text-[var(--hk-ink)] sm:text-sm"
              htmlFor="property-propertyType"
            >
              Property type <span className="text-rose-600">*</span>
            </label>
            <div className="relative mt-1.5">
              <select
                ref={propertyTypeRef}
                id="property-propertyType"
                name="propertyType"
                required
                value={values.propertyType}
                onChange={(event) =>
                  handleFieldChange("propertyType", event.target.value)
                }
                onBlur={(event) => handleBlur("propertyType", event.target.value)}
                aria-describedby={
                  fieldErrors.propertyType
                    ? "property-propertyType-error"
                    : "property-propertyType-help"
                }
                aria-invalid={Boolean(fieldErrors.propertyType)}
                className={`h-12 w-full appearance-none rounded-xl border bg-white px-3.5 pr-9 text-sm font-normal outline-none transition focus:ring-2 ${
                  values.propertyType ? "text-[var(--hk-ink)]" : "text-slate-400"
                } ${
                  fieldErrors.propertyType
                    ? "border-rose-500 focus:border-rose-600 focus:ring-rose-100"
                    : "border-slate-300 focus:border-[var(--hk-primary)] focus:ring-[#0b1f3a]/15"
                }`}
              >
                <option value="" disabled>
                  Select a property type
                </option>
                {propertyTypeOptions.map(([value, optionLabel]) => (
                  <option key={value} value={value} className="text-[var(--hk-ink)]">
                    {optionLabel}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            </div>
            {fieldErrors.propertyType ? (
              <p
                id="property-propertyType-error"
                aria-live="polite"
                className="mt-1.5 text-xs font-semibold text-rose-700"
              >
                {fieldErrors.propertyType}
              </p>
            ) : (
              <p
                id="property-propertyType-help"
                className="mt-1.5 text-xs font-normal text-[var(--hk-muted)]"
              >
                Pick the closest fit—you can update this anytime before submitting.
              </p>
            )}
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-800 sm:text-sm"
          >
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-3 rounded-xl border border-[var(--hk-border)] bg-[#fcfaf6] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--hk-primary)] px-5 text-sm font-bold text-white shadow-[0_7px_16px_rgba(7,22,51,0.16)] transition hover:bg-[var(--hk-primary-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hk-primary)] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[190px]"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[var(--hk-gold-light)]" />
                <span>Creating draft...</span>
              </>
            ) : (
              <>
                <span>Start listing</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
          <p className="text-xs font-medium leading-relaxed text-[var(--hk-muted)] sm:max-w-sm sm:text-right">
            Your draft is created when you continue. After that, each step
            saves when you click Save and continue.
          </p>
        </div>
      </div>
    </form>
  );
}

function Stepper() {
  return (
    <div aria-label="Listing setup progress">
      {/* Compact mobile & tablet progress bar */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 lg:hidden">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[var(--hk-primary)]">
            Step 1 of {STEP_COUNT} · {setupSteps[0]}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--hk-muted)]">
            Next: {setupSteps[1]}
          </p>
        </div>
        <div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full w-[14%] rounded-full bg-[var(--hk-primary)]" />
        </div>
      </div>

      {/* Full 7-step horizontal stepper on desktop */}
      <ol className="hidden grid-cols-5 gap-1 lg:grid">
        {setupSteps.map((step, index) => {
          const active = index === 0;
          return (
            <li
              key={step}
              aria-current={active ? "step" : undefined}
              className="relative flex flex-col items-center gap-1.5 text-center"
            >
              {index < setupSteps.length - 1 && (
                <span className="absolute left-1/2 top-3.5 h-px w-full bg-slate-200" />
              )}
              <span
                className={`relative z-10 grid h-7 w-7 place-items-center rounded-full text-xs font-bold transition-colors ${
                  active
                    ? "bg-[var(--hk-primary)] text-white shadow-sm"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                {index + 1}
              </span>
              <span
                className={`text-xs ${
                  active
                    ? "font-semibold text-[var(--hk-primary)]"
                    : "font-medium text-[var(--hk-muted)]"
                }`}
              >
                {step}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PartnerGuidance({
  featuredDraft,
}: {
  featuredDraft?: OnboardingProperty;
}) {
  if (featuredDraft) {
    return (
      <aside className="grid gap-3.5 sm:grid-cols-2 lg:block lg:space-y-3.5">
        <InfoPanel className="py-3.5">
          <div className="flex items-center gap-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--hk-primary)] text-white">
              <Check className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[var(--hk-ink)]">
                Reviewed before going live
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--hk-muted)]">
                Helpkey verifies listings for accuracy and guest trust.
              </p>
            </div>
          </div>
        </InfoPanel>

        <InfoPanel className="overflow-hidden p-0">
          <Link
            href="/help"
            className="flex min-h-14 items-center gap-3.5 p-3.5 transition-colors hover:bg-[#fdfaf3] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--hk-primary)]"
          >
            <Headphones className="h-8 w-8 shrink-0 text-[var(--hk-gold-strong)]" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-[var(--hk-ink)]">
                Need help getting listed?
              </h2>
              <p className="mt-0.5 text-xs text-[var(--hk-muted)]">
                Partner support is available to guide you.
              </p>
              <span className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--hk-gold-strong)]">
                Contact partner support <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </Link>
        </InfoPanel>
      </aside>
    );
  }

  return (
    <aside className="grid gap-3.5 sm:grid-cols-2 lg:block lg:space-y-3.5">
      <InfoPanel className="sm:col-span-2 lg:col-span-1">
        <div className="flex gap-3.5">
          <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-[var(--hk-gold-strong)]" />
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--hk-ink)]">
              What you will need
            </h2>
            <ul className="mt-3 space-y-2.5 text-xs font-medium text-[var(--hk-ink)]">
              <GuideItem
                icon={<MapPin className="h-4 w-4 text-slate-400" />}
                text="Property address & map pin"
              />
              <GuideItem
                icon={<BedDouble className="h-4 w-4 text-slate-400" />}
                text="Room types & nightly/hourly prices"
              />
              <GuideItem
                icon={<ImageIcon className="h-4 w-4 text-slate-400" />}
                text="3 hotel photos and a cover"
              />
              <GuideItem
                icon={<Wifi className="h-4 w-4 text-slate-400" />}
                text="Amenities & house rules"
              />
              <GuideItem
                icon={<FileText className="h-4 w-4 text-slate-400" />}
                text="Check-in times & cancellation policy"
              />
              <GuideItem
                icon={<ShieldCheck className="h-4 w-4 text-slate-400" />}
                text="Verification documents"
              />
            </ul>
          </div>
        </div>
      </InfoPanel>

      <InfoPanel className="py-3.5">
        <div className="flex items-center gap-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-[#c4a04f]/60 bg-[#fdfaf3] text-[var(--hk-gold-strong)]">
            <Clock3 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--hk-ink)]">
              Usually takes 5 minutes
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--hk-muted)]">
              You can save your progress and continue later.
            </p>
          </div>
        </div>
      </InfoPanel>

      <InfoPanel className="py-3.5">
        <div className="flex items-center gap-3.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--hk-primary)] text-white">
            <Check className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--hk-ink)]">
              Reviewed before going live
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--hk-muted)]">
              Helpkey verifies listings for accuracy and guest trust.
            </p>
          </div>
        </div>
      </InfoPanel>

      <InfoPanel className="overflow-hidden p-0 sm:col-span-2 lg:col-span-1">
        <Link
          href="/help"
          className="flex min-h-14 items-center gap-3.5 p-3.5 transition-colors hover:bg-[#fdfaf3] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--hk-primary)]"
        >
          <Headphones className="h-8 w-8 shrink-0 text-[var(--hk-gold-strong)]" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-[var(--hk-ink)]">
              Need help getting listed?
            </h2>
            <p className="mt-0.5 text-xs text-[var(--hk-muted)]">
              Partner support is available to guide you.
            </p>
            <span className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--hk-gold-strong)]">
              Contact partner support <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </Link>
      </InfoPanel>
    </aside>
  );
}

function InfoPanel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-[var(--hk-border)] bg-white p-4 shadow-[var(--hk-shadow-soft)] ${className}`}
    >
      {children}
    </section>
  );
}

function GuideItem({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="leading-snug">{text}</span>
    </li>
  );
}

function Benefit({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <article className="flex min-h-[88px] gap-3.5 rounded-2xl border border-[var(--hk-border)] bg-white p-4 shadow-[var(--hk-shadow-soft)]">
      <span className="mt-0.5 shrink-0 text-[var(--hk-gold-strong)]">
        {icon}
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-[var(--hk-ink)]">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-[var(--hk-muted)]">
          {text}
        </p>
      </div>
    </article>
  );
}

function ListingRow({ property, onDiscard }: { property: OnboardingProperty; onDiscard: () => void }) {
  const status = statusDetails(property);

  return (
    <article className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/90 bg-[#FCFBF8]/60 p-3.5 transition hover:border-slate-300">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="grid h-12 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            {property.coverImageUrl ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={property.coverImageUrl}
                alt={`${property.name} property cover`}
                className="h-full w-full object-cover"
              />
            ) : (
              <Building2 className="h-5 w-5 text-slate-400" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-sm font-bold text-[var(--hk-ink)]">
              {property.name}
            </h4>
            <p className="mt-0.5 truncate text-xs text-[var(--hk-muted)]">
              {locationLabel(property)}
            </p>
          </div>
        </div>

        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${status.tone}`}
        >
          {status.label}
        </span>
      </div>

      {canDiscard(property) && <button type="button" onClick={onDiscard} className="min-h-9 self-start text-xs font-semibold text-rose-700 underline underline-offset-4">Discard draft</button>}
      <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5">
        <span className="text-[11px] font-medium text-[var(--hk-muted)]">
          {savedLabel(property.updatedAt)}
        </span>
        <Link
          href={status.href}
          className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-[var(--hk-primary)] transition hover:text-[var(--hk-gold-strong)]"
        >
          <span>{status.action}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </article>
  );
}

function ListingHubSkeleton() {
  return (
    <div aria-busy="true" aria-live="polite" className="space-y-4">
      <span className="sr-only">Loading your listings</span>
      <div className="rounded-2xl border border-[var(--hk-border)] bg-white p-4 shadow-[var(--hk-shadow-soft)]">
        <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 flex items-center gap-3">
          <div className="h-12 w-16 animate-pulse rounded-lg bg-slate-200" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-36 animate-pulse rounded bg-slate-200" />
            <div className="h-3 w-24 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      </div>
      <div className="h-80 animate-pulse rounded-2xl border border-[var(--hk-border)] bg-white p-6" />
    </div>
  );
}

function LoadListingsError({ onRetry }: { onRetry: () => void }) {
  return (
    <section
      role="alert"
      className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
    >
      <p className="font-bold">We couldn&apos;t load your listings.</p>
      <p className="mt-1 text-xs leading-relaxed">
        Your saved drafts are safe. Please try again before making changes to
        an existing property.
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-rose-300 bg-white px-4 text-xs font-bold text-rose-800 transition hover:bg-rose-100"
      >
        Try again
      </button>
    </section>
  );
}
