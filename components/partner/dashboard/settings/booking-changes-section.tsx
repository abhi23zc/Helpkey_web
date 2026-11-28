"use client";

import { useId, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  Clock,
  Clock3,
  Loader2,
  MessageCircle,
  Moon,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api/client";
import {
  errorMessage,
  pmsButton,
  pmsCard,
  pmsInput,
  pmsPrimaryButton,
  SettingsNoticeBanner,
  SettingsSubpageHeader,
  type PmsStatus,
} from "./settings-shared";

export type RatePlan = {
  id: string;
  name: string;
  roomTypeId: string;
  roomTypeName: string;
  bookingMode: string;
  equivalents: string[];
};

export type BookingEditingSettingsData = {
  revision: number;
  cutoffHours: number;
  reservationsPhone: string | null;
  rates: RatePlan[];
};

const CUTOFF_PRESETS = [
  { hours: 0, label: "Until arrival (0h)" },
  { hours: 12, label: "12 hours" },
  { hours: 24, label: "24 hours (1 day)" },
  { hours: 48, label: "48 hours (2 days)" },
  { hours: 72, label: "72 hours (3 days)" },
];

function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  // Strip spaces, dashes, parentheses
  return trimmed.replace(/[\s\-\(\)]/g, "");
}

function isValidE164(phone: string): boolean {
  return /^\+\d{6,15}$/.test(phone);
}

function labelForMode(mode: string) {
  return mode === "hourly" ? "Hourly stay" : "Overnight stay";
}

export function BookingChangesSection({
  propertyId,
  propertyName,
  data: pmsData,
}: {
  propertyId: string;
  propertyName?: string;
  data: PmsStatus;
}) {
  const client = useQueryClient();
  const phoneHelpId = useId();
  const cutoffHelpId = useId();

  const url = `/api/partner/properties/${propertyId}/booking-editing`;
  const query = useQuery({
    queryKey: ["partner", propertyId, "booking-editing"],
    queryFn: () => apiFetch<BookingEditingSettingsData>(url),
  });

  const [draft, setDraft] = useState<BookingEditingSettingsData | null>(null);
  const [phoneInput, setPhoneInput] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<"all" | "overnight" | "hourly">("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const serverData = query.data;
  const effectiveData = draft ?? serverData;

  // Track whether there are unsaved modifications
  const isDirty = useMemo(() => {
    if (!draft || !serverData) return false;
    if (draft.cutoffHours !== serverData.cutoffHours) return true;
    const cleanPhone = normalizePhone(phoneInput ?? draft.reservationsPhone ?? "");
    if (cleanPhone !== (serverData.reservationsPhone ?? null)) return true;
    for (const rate of draft.rates) {
      const serverRate = serverData.rates.find((r) => r.id === rate.id);
      if (!serverRate) return true;
      if (
        rate.equivalents.length !== serverRate.equivalents.length ||
        rate.equivalents.some((eq) => !serverRate.equivalents.includes(eq))
      ) {
        return true;
      }
    }
    return false;
  }, [draft, serverData, phoneInput]);

  if (query.isPending && !serverData) {
    return (
      <div className="space-y-6 pb-10 text-[#061224]">
        <SettingsSubpageHeader
          propertyId={propertyId}
          propertyName={propertyName}
          section="booking-changes"
          title="Customer Booking Changes"
          description="Configure guest self-service modification window, WhatsApp concierge support contact, and automatic room package exchange eligibility."
          data={pmsData}
        />
        <div className={`${pmsCard} flex items-center justify-center py-16`} role="status">
          <div className="flex items-center gap-3 text-sm font-medium text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-[#c89b3c]" aria-hidden="true" />
            Loading customer booking change settings…
          </div>
        </div>
      </div>
    );
  }

  if (query.isError || !effectiveData) {
    return (
      <div className="space-y-6 pb-10 text-[#061224]">
        <SettingsSubpageHeader
          propertyId={propertyId}
          propertyName={propertyName}
          section="booking-changes"
          title="Customer Booking Changes"
          description="Configure guest self-service modification window, WhatsApp concierge support contact, and automatic room package exchange eligibility."
          data={pmsData}
        />
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm font-medium text-rose-800"
        >
          <span>{errorMessage(query.error)}</span>
          <button
            type="button"
            className={pmsButton}
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const currentPhone = phoneInput !== null ? phoneInput : (effectiveData.reservationsPhone ?? "");

  const toggleEquivalent = (rateId: string, equivalentId: string) => {
    const base = draft ?? effectiveData;
    setDraft({
      ...base,
      rates: base.rates.map((rate) => {
        if (rate.id !== rateId) return rate;
        const exists = rate.equivalents.includes(equivalentId);
        return {
          ...rate,
          equivalents: exists
            ? rate.equivalents.filter((id) => id !== equivalentId)
            : [...rate.equivalents, equivalentId],
        };
      }),
    });
  };

  const setAllEquivalents = (rateId: string, candidates: RatePlan[], selectAll: boolean) => {
    const base = draft ?? effectiveData;
    const candidateIds = candidates.map((c) => c.id);
    setDraft({
      ...base,
      rates: base.rates.map((rate) => {
        if (rate.id !== rateId) return rate;
        return {
          ...rate,
          equivalents: selectAll ? candidateIds : [],
        };
      }),
    });
  };

  const resetChanges = () => {
    setDraft(null);
    setPhoneInput(null);
    setError(null);
    setNotice(null);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanPhone = normalizePhone(currentPhone);
    if (cleanPhone && !isValidE164(cleanPhone)) {
      setError(
        "WhatsApp phone number must include a valid country code starting with '+' (e.g. +91 98765 43210).",
      );
      return;
    }

    setBusy(true);
    try {
      const payload = {
        revision: effectiveData.revision,
        cutoffHours: effectiveData.cutoffHours,
        reservationsPhone: cleanPhone,
        mappings: effectiveData.rates.map((rate) => ({
          ratePlanId: rate.id,
          equivalents: rate.equivalents,
        })),
      };

      const saved = await apiFetch<BookingEditingSettingsData>(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      setDraft(saved);
      setPhoneInput(null);
      setNotice(
        "Booking change settings saved successfully. They apply to eligible guest bookings immediately.",
      );
      await client.invalidateQueries({ queryKey: ["partner", propertyId] });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setError(
          "Settings conflict: Another team member recently updated these settings. Please refresh to load the latest configuration.",
        );
        void query.refetch();
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  };

  // Filter rates for display
  const filteredRates = effectiveData.rates.filter((rate) => {
    if (modeFilter === "all") return true;
    return rate.bookingMode === modeFilter;
  });

  const overnightCount = effectiveData.rates.filter((r) => r.bookingMode === "overnight").length;
  const hourlyCount = effectiveData.rates.filter((r) => r.bookingMode === "hourly").length;

  return (
    <div className="space-y-6 pb-12 text-[#061224]">
      {/* Header */}
      <SettingsSubpageHeader
        propertyId={propertyId}
        propertyName={propertyName}
        section="booking-changes"
        title="Customer Booking Changes"
        description="Configure guest self-service modification cutoffs, WhatsApp concierge support contact, and automatic room package exchange eligibility."
        data={pmsData}
        actions={
          <div className="flex items-center gap-2.5">
            {isDirty && (
              <button
                type="button"
                onClick={resetChanges}
                disabled={busy}
                className={pmsButton}
              >
                <RotateCcw className="h-4 w-4 text-slate-500" aria-hidden="true" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={busy || !isDirty}
              className={pmsPrimaryButton}
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                  Save changes
                </>
              )}
            </button>
          </div>
        }
      />

      {/* Notice / Error banner */}
      <SettingsNoticeBanner
        notice={notice ?? undefined}
        error={error ?? undefined}
        onDismissNotice={() => setNotice(null)}
        onDismissError={() => setError(null)}
      />

      {/* Top 2-Column Controls */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Stay-change window */}
        <section className={`${pmsCard} flex flex-col justify-between space-y-4`}>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#e9ddc1] bg-[#fbf5e8] text-[#936c22]">
                <Clock3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#061224]">Stay-change window</h2>
                <p className="text-xs text-slate-500">Self-service cutoff before arrival</p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-slate-600">
              Online guests can modify their check-in dates, length of stay, or room package up until this many hours prior to scheduled arrival.
            </p>

            {/* Quick preset chips */}
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Quick presets
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {CUTOFF_PRESETS.map((preset) => {
                  const active = effectiveData.cutoffHours === preset.hours;
                  return (
                    <button
                      key={preset.hours}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...(draft ?? effectiveData),
                          cutoffHours: preset.hours,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? "bg-[#061224] text-white shadow-2xs"
                          : "border border-slate-200 bg-slate-50/80 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      {active && <Check className="h-3 w-3 text-[#c89b3c]" />}
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Numeric input */}
            <div className="pt-1">
              <label htmlFor="cutoff-hours" className="block text-xs font-semibold text-slate-700">
                Custom cutoff hours
              </label>
              <div className="mt-1.5 flex items-center gap-3">
                <input
                  id="cutoff-hours"
                  type="number"
                  min={0}
                  max={8760}
                  required
                  aria-describedby={cutoffHelpId}
                  value={effectiveData.cutoffHours}
                  onChange={(e) =>
                    setDraft({
                      ...(draft ?? effectiveData),
                      cutoffHours: Math.max(0, Math.min(8760, Number(e.target.value) || 0)),
                    })
                  }
                  className={`${pmsInput} w-32 text-center text-base font-bold text-[#061224]`}
                />
                <span className="text-sm font-medium text-slate-600">hours before arrival</span>
              </div>
            </div>
          </div>

          {/* Helper feedback badge */}
          <div
            id={cutoffHelpId}
            className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs leading-5 text-slate-600"
          >
            {effectiveData.cutoffHours === 0 ? (
              <span className="flex items-start gap-2 text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  <strong>Flexible self-service:</strong> Guests may self-service modify their stay right up until their scheduled arrival time.
                </span>
              </span>
            ) : (
              <span className="flex items-start gap-2 text-slate-700">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <strong>Advance cutoff active:</strong> Self-service changes close <strong>{effectiveData.cutoffHours} hours</strong> before check-in. Inside that cutoff, guest changes require hotel staff assistance.
                </span>
              </span>
            )}
          </div>
        </section>

        {/* Card 2: Help with a change / WhatsApp */}
        <section className={`${pmsCard} flex flex-col justify-between space-y-4`}>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-emerald-200/80 bg-emerald-50 text-emerald-700">
                <MessageCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#061224]">WhatsApp Concierge Assistance</h2>
                <p className="text-xs text-slate-500">Guest support for complex modifications</p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-slate-600">
              When a guest requests a change within the cutoff window or wants an unlinked room package, this WhatsApp number is presented on their portal.
            </p>

            <div className="space-y-1.5 pt-1">
              <label htmlFor="whatsapp-phone" className="block text-xs font-semibold text-slate-700">
                Hotel WhatsApp phone number (with country code)
              </label>
              <div className="relative">
                <input
                  id="whatsapp-phone"
                  type="tel"
                  placeholder="+91 98765 43210"
                  aria-describedby={phoneHelpId}
                  value={currentPhone}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    if (!draft && serverData) {
                      setDraft({ ...serverData });
                    }
                  }}
                  className={`${pmsInput} font-mono text-sm`}
                />
                {currentPhone && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneInput("");
                      if (!draft && serverData) setDraft({ ...serverData });
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live preview */}
          <div
            id={phoneHelpId}
            className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 text-xs leading-5 text-emerald-950"
          >
            {normalizePhone(currentPhone) ? (
              <div className="space-y-1">
                <p className="font-semibold text-emerald-900">
                  Guest portal preview:
                </p>
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200/80 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 shadow-2xs">
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Chat on WhatsApp: {normalizePhone(currentPhone)}</span>
                </div>
              </div>
            ) : (
              <p className="text-slate-500">
                Optional: Leave blank if you prefer guests to contact front desk exclusively via email or main hotel line.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Main Card: Automatic room-package changes */}
      <section className={`${pmsCard} space-y-6`}>
        {/* Section title & explanation */}
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200/90 bg-slate-100 text-[#061224]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#061224]">
                Automatic Room-Package Changes
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">
                Select which room packages guests can swap between automatically. Link only packages with equivalent inclusions, breakfast policies, and benefits. Unlinked package changes are routed to your team for approval.
              </p>
            </div>
          </div>

          {/* Mode Filter Tabs */}
          <div className="flex shrink-0 items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/80 p-1">
            <button
              type="button"
              onClick={() => setModeFilter("all")}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                modeFilter === "all"
                  ? "bg-white text-[#061224] shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              All ({effectiveData.rates.length})
            </button>
            <button
              type="button"
              onClick={() => setModeFilter("overnight")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                modeFilter === "overnight"
                  ? "bg-white text-[#061224] shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Moon className="h-3 w-3 text-indigo-500" />
              Overnight ({overnightCount})
            </button>
            <button
              type="button"
              onClick={() => setModeFilter("hourly")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                modeFilter === "hourly"
                  ? "bg-white text-[#061224] shadow-2xs"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Clock className="h-3 w-3 text-amber-500" />
              Hourly ({hourlyCount})
            </button>
          </div>
        </div>

        {/* Rates List */}
        {filteredRates.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-8 text-center text-sm text-slate-500">
            No active rate plans found for this filter.
          </div>
        ) : (
          <div className="space-y-5">
            {filteredRates.map((rate) => {
              // Candidates are rates with the same booking mode but in DIFFERENT room types
              const candidates = effectiveData.rates.filter(
                (candidate) =>
                  candidate.id !== rate.id &&
                  candidate.roomTypeId !== rate.roomTypeId &&
                  candidate.bookingMode === rate.bookingMode,
              );

              const linkedCount = rate.equivalents.length;
              const allCandidatesLinked =
                candidates.length > 0 &&
                candidates.every((c) => rate.equivalents.includes(c.id));

              return (
                <div
                  key={rate.id}
                  className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xs transition-all hover:border-slate-300"
                >
                  {/* Rate header bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-[#061224]">
                        {rate.name}
                      </span>
                      <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {rate.roomTypeName}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200/70 bg-white px-2 py-0.5 text-xs font-medium text-slate-500">
                        {rate.bookingMode === "hourly" ? (
                          <Clock className="h-3 w-3 text-amber-500" />
                        ) : (
                          <Moon className="h-3 w-3 text-indigo-500" />
                        )}
                        {labelForMode(rate.bookingMode)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          linkedCount > 0
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-slate-200 bg-slate-50 text-slate-500"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            linkedCount > 0 ? "bg-emerald-500" : "bg-slate-300"
                          }`}
                        />
                        {linkedCount} {linkedCount === 1 ? "package" : "packages"} linked
                      </span>

                      {candidates.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAllEquivalents(rate.id, candidates, !allCandidatesLinked)
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
                        >
                          {allCandidatesLinked ? "Unlink all" : "Link all"}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Candidates */}
                  <div className="mt-4">
                    {candidates.length ? (
                      <div>
                        <p className="text-xs font-medium text-slate-500 mb-2.5">
                          Eligible exchange targets in other room categories:
                        </p>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {candidates.map((candidate) => {
                            const isChecked = rate.equivalents.includes(candidate.id);
                            return (
                              <label
                                key={candidate.id}
                                className={`group relative flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all select-none ${
                                  isChecked
                                    ? "border-[#061224] bg-slate-50/80 shadow-2xs ring-1 ring-[#061224]/10"
                                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/40"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleEquivalent(rate.id, candidate.id)}
                                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-[#061224] focus:ring-[#c89b3c]"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="block truncate text-sm font-bold text-[#061224]">
                                      {candidate.name}
                                    </span>
                                  </div>
                                  <div className="mt-1 flex items-center gap-1.5">
                                    <span className="inline-block rounded-md bg-white border border-slate-200/90 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                                      {candidate.roomTypeName}
                                    </span>
                                    {isChecked && (
                                      <span className="text-[11px] font-semibold text-emerald-700">
                                        • Instant swap
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-xs text-slate-500">
                        No other {labelForMode(rate.bookingMode).toLowerCase()} package exists in a different room category. Create rate plans in your other room types to enable automatic room swaps.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bottom Save Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold text-[#061224]">
            Hotel Policy Snapshotting
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Guest bookings snapshot change policies at booking creation time. New rules take effect immediately for all subsequent modifications.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {isDirty && (
            <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={busy || !isDirty}
            className={pmsPrimaryButton}
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-white" aria-hidden="true" />
                Saving…
              </>
            ) : (
              <>
                <Check className="h-4 w-4 text-emerald-300" aria-hidden="true" />
                Save changes
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
