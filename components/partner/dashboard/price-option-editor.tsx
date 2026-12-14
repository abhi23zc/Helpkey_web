"use client";

import { CancellationPolicyModal } from "@/components/booking/cancellation-policy-modal";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Clock3, CreditCard, Edit3, Info, Moon, Plus } from "lucide-react";
import { DurationPriceEditor } from "@/components/partner/duration-price-editor";
import { validDurationPrices } from "@/lib/booking/duration-pricing";
import { formatPaise } from "@/lib/currency";
import { requestJson } from "@/lib/partner/upload-client";
import type { ListingRatePlan, ListingResponse } from "./use-property-listing";
import type { Policy } from "@/lib/finance-settings/domain";

const inputClass =
  "mt-1.5 block w-full min-w-0 h-10 rounded-xl border border-slate-200/90 bg-white px-3 text-xs sm:text-sm font-semibold text-[#061224] placeholder:font-normal placeholder:text-slate-400 outline-none transition-all focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/15 disabled:bg-slate-50";
const sectionClass =
  "space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-2xs";
const amount = (value: string) =>
  /^\d+(\.\d{1,2})?$/.test(value.trim()) &&
  Number.isSafeInteger(Math.round(Number(value) * 100))
    ? Math.round(Number(value) * 100)
    : NaN;
const money = (value: number) => formatPaise(value, { withFractions: true });

function useGuestPaymentPolicy(propertyId: string) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/partner/properties/${encodeURIComponent(propertyId)}/finance-settings`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("Unable to load guest payments.");
        const data = await response.json();
        if (!data.effective || typeof data.effective !== "object") throw new Error("Unable to load guest payments.");
        setPolicy(data.effective as Policy);
        setState("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, [propertyId]);
  return { policy, state };
}

function GuestPaymentSummary({ policy, state }: { policy: Policy | null; state: "loading" | "ready" | "error" }) {
  const options = [
    { id: "full_online", label: "Full online payment", detail: "Paid in full online" },
    { id: "partial_advance", label: "Partial advance", detail: "Balance paid at the hotel" },
    { id: "at_hotel", label: "Full payment at hotel", detail: "Paid at the property" },
  ] as const;
  const advance = policy?.advance;
  const advanceLabel = advance?.type === "percentage" ? `${advance.basisPoints / 100}%` : advance?.type === "fixed" ? money(advance.amountPaise) : "Not configured";
  return (
    <section aria-label="Guest payment options" className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
      <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#eadfc6] bg-[#f8f3e7] text-[#8b6927]"><CreditCard className="h-4.5 w-4.5" aria-hidden="true" /></span>
        <div><h3 className="text-[15px] font-bold tracking-[-0.015em] text-[#061224]">Guest payments</h3><p className="mt-0.5 text-xs font-medium text-slate-500">Payment options for this hotel</p></div>
      </div>
      {state === "loading" ? <p role="status" className="pt-4 text-xs text-slate-500">Loading payment options…</p> : state === "error" ? <p role="status" className="pt-4 text-xs text-slate-500">Payment options are unavailable.</p> : (
        <>
          {policy?.paymentPolicyEnabled !== true && <p className="mt-3 text-xs text-slate-500">Payment option restrictions are not active.{policy?.advance ? " The configured advance still applies." : ""}</p>}
          {!policy?.guestPaymentOptions?.length ? <p className="pt-4 text-xs text-slate-500">Payment options have not been configured.</p> : <fieldset disabled className="mt-3 space-y-2">
            <legend className="sr-only">Permitted guest payment options</legend>
            {options.map(option => {
              const selected = policy.guestPaymentOptions?.includes(option.id) ?? false;
              return <label key={option.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${selected ? "border-[#e8dfca] bg-[#fcfaf5]" : "border-slate-200/70 bg-slate-50/60"}`}>
                <input type="checkbox" checked={selected} readOnly className="h-4 w-4 shrink-0 accent-[#a98235]" />
                <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-slate-700">{option.label}</span><span className="mt-0.5 block text-[11px] text-slate-500">{option.detail}</span></span>
                {selected && option.id === "partial_advance" && <span className="shrink-0 rounded-lg border border-[#e8dfca] bg-white px-2 py-1 text-xs font-bold tabular-nums text-[#806023]">{advanceLabel}</span>}
              </label>;
            })}
          </fieldset>}
        </>
      )}
    </section>
  );
}

export function PriceOptionEditor({
  propertyId,
  roomTypeId,
  policies,
  rates,
  selectedRate: rate,
  selection,
  hourlyEnabled,
  canAddPrices,
  onPricingReload,
  selectRate,
  saving,
  setSaving,
  onMessage,
  onRateAdded,
  onRateUpdated,
  onDirty,
}: {
  selection: string;
  hourlyEnabled: boolean;
  canAddPrices: boolean;
  onPricingReload: () => void;
  propertyId: string;
  roomTypeId: string;
  policies: ListingResponse["policies"];
  rates: ListingRatePlan[];
  selectedRate: ListingRatePlan | null;
  selectRate: (id: string) => void;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onMessage: (ok: boolean, text: string) => void;
  onRateAdded: (rate: ListingRatePlan) => void;
  onRateUpdated: (rate: ListingRatePlan) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { policy: paymentPolicy, state: paymentPolicyState } = useGuestPaymentPolicy(propertyId);
  const controlledAdvance = paymentPolicy?.advance;
  // The parent keys by option ID. Refreshing the same saved option must never replace a draft.
  const [form, setForm] = useState(() => ({
    name: rate?.name ?? "",
    mode:
      rate?.bookingMode === "hourly" || selection === "new-hourly"
        ? "hourly"
        : "overnight",
    price: rate ? String(rate.basePricePaise / 100) : "",
    breakfast: rate?.breakfastIncluded ?? false,
    policy: rate?.cancellationPolicyId ?? policies[0]?.id ?? "",
    payment: rate?.paymentMode ?? "full",
    status: rate?.status ?? "active",
    gstPriceTreatment: rate?.gstPriceTreatment ?? "extra",
    fee: String((rate?.customerFeePaise ?? 0) / 100),
    deposit: String((rate?.depositBasisPoints ?? 2500) / 100),
    minimum: String(rate?.minimumNights ?? 1),
    maximum: rate?.maximumNights ? String(rate.maximumNights) : "",
    durations: rate?.durationPrices ?? [],
    arrivalStart: rate?.arrivalWindow?.start ?? "00:00",
    arrivalEnd: rate?.arrivalWindow?.end ?? "23:59",
    opens: rate?.operatingWindow?.start ?? "00:00",
    closes: rate?.operatingWindow?.end ?? "00:00",
    midnight: rate?.allowMidnightCrossing ?? false,
  }));
  const [localPolicies, setLocalPolicies] = useState(policies);
  const [creatingPolicy, setCreatingPolicy] = useState(false);

  const [enableHourly, setEnableHourly] = useState(false);
  const [baseline, setBaseline] = useState(JSON.stringify(form));
  const dirty = JSON.stringify(form) !== baseline;
  const busy = useRef(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [exampleHours, setExampleHours] = useState(
    rate?.durationPrices?.[0]?.hours ?? 0,
  );
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function update<K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  function switchOption(id: string) {
    if (saving || id === (rate?.id ?? "new")) return;
    if (
      !dirty ||
      window.confirm("Discard unsaved changes to this price option?")
    ) {
      onDirty(false);
      selectRate(id);
    }
  }
  const hourly = form.mode === "hourly";
  const minimum = Number(form.minimum),
    maximum = form.maximum.trim() ? Number(form.maximum) : null;
  const fee = amount(form.fee),
    deposit = amount(form.deposit);
  const selectedDuration =
    form.durations.find((row) => row.hours === exampleHours) ??
    form.durations[0];
  const validNights =
    Number.isInteger(minimum) &&
    minimum >= 1 &&
    minimum <= 30 &&
    (maximum === null || maximum >= minimum);
  const exampleRoomPrice = hourly
    ? selectedDuration?.pricePaise
    : validNights && amount(form.price) > 0
      ? amount(form.price) * minimum
      : undefined;
  const error = (key: string) =>
    errors[key] ? (
      <p role="alert" className="mt-1 text-xs text-rose-700">
        {errors[key]}
      </p>
    ) : null;
  const numberField = (
    key: "price" | "fee" | "deposit" | "minimum" | "maximum",
    label: string,
  ) => (
    <label className="block min-w-0 text-xs font-semibold text-slate-600">
      {label}
      <input
        type="number"
        step={key === "minimum" || key === "maximum" ? "1" : "0.01"}
        min={key === "minimum" ? 1 : 0}
        value={form[key]}
        onChange={(event) => update(key, event.target.value)}
        aria-invalid={!!errors[key]}
        className={inputClass}
      />
      {error(key)}
    </label>
  );
  async function submit() {
    if (busy.current || saving) return;
    const next: Record<string, string> = {};
    if (
      form.name.trim() &&
      (form.name.trim().length < 2 || form.name.trim().length > 140)
    )
      next.name = "Use 2–140 characters for the price option name.";
    if (!hourly && !(amount(form.price) > 0))
      next.price =
        "Enter a room price greater than ₹0, with up to two decimal places.";
    if (hourly && !validDurationPrices(form.durations))
      next.durations =
        "Add a unique duration and a total price greater than ₹0 for each row.";
    if (hourly && !rate && !hourlyEnabled && !enableHourly)
      next.enableHourly =
        "Confirm that hourly stays should be enabled when this price is saved.";
    if (!form.policy) next.policy = "Choose a cancellation policy.";
    if (!(fee >= 0))
      next.fee = "Enter ₹0 or more, with up to two decimal places.";
    if (form.payment === "deposit" && paymentPolicyState !== "ready") next.deposit = "Unable to confirm the hotel payment settings. Please try again.";
    if (form.payment === "deposit" && !controlledAdvance && !(deposit >= 0 && deposit <= 10000))
      next.deposit =
        "Enter a percentage from 0 to 100, with up to two decimal places.";
    if (!hourly && (!Number.isInteger(minimum) || minimum < 1 || minimum > 365))
      next.minimum = "Enter a whole number from 1 to 365.";
    if (
      !hourly &&
      maximum !== null &&
      (!Number.isInteger(maximum) || maximum < minimum || maximum > 365)
    )
      next.maximum =
        "Enter a whole number at least the minimum, up to 365, or leave blank.";
    if (
      hourly &&
      (!form.arrivalStart ||
        !form.arrivalEnd ||
        form.arrivalStart > form.arrivalEnd)
    )
      next.times =
        "The latest check-in time must be after the earliest check-in time.";
    if (hourly && (!form.opens || !form.closes))
      next.times = "Choose opening and closing times.";
    setErrors(next);
    setNotice("");
    if (Object.keys(next).length) return;
    const payload = {
      name: form.name.trim() || (hourly ? "Hourly Rate" : "Overnight Rate"),
      bookingMode: form.mode,
      pricingModel: hourly ? "duration" : "nightly",
      ...(hourly
        ? {
            durationPrices: form.durations,
            arrivalWindow: { start: form.arrivalStart, end: form.arrivalEnd },
            operatingWindow: { start: form.opens, end: form.closes },
            allowMidnightCrossing: form.midnight,
          }
        : { minimumNights: minimum, maximumNights: maximum }),
      basePricePaise: hourly
        ? Math.min(...form.durations.map((row) => row.pricePaise))
        : amount(form.price),
      breakfastIncluded: form.breakfast,
      cancellationPolicyId: form.policy,
      paymentMode: form.payment,
      gstPriceTreatment: form.gstPriceTreatment,
      customerFeePaise: fee,
      ...(form.payment === "deposit" && !controlledAdvance ? { depositBasisPoints: deposit } : {}),
    };
    busy.current = true;
    setSaving(true);
    try {
      const result = await requestJson<{ ratePlan: ListingRatePlan }>(
        `/api/partner/properties/${propertyId}/rate-plans${rate ? `/${rate.id}` : ""}`,
        rate
          ? { ...payload, status: form.status }
          : { ...payload, roomTypeId, enableHourly },
        rate ? "PATCH" : "POST",
      );
      if (!result.ratePlan)
        throw new Error(
          "Could not confirm the saved price option. Please try again.",
        );
      setBaseline(JSON.stringify(form));
      onDirty(false);
      if (rate) onRateUpdated(result.ratePlan);
      else {
        onRateAdded(result.ratePlan);
        if (hourly && enableHourly) onPricingReload();
        selectRate("overview");
      }
      setNotice("Price option saved.");
      onMessage(true, "Price option saved.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setNotice(
        message && !/^[A-Z_]+$/.test(message) && !/code|\[|\{/.test(message)
          ? message
          : "Could not save the price option. Your changes are still here; please try again.",
      );
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  const summary = [
    fee > 0 && `${money(fee)} per booking`,
    !hourly &&
      (minimum > 1 || maximum !== null) &&
      `${form.minimum}–${maximum ?? "no maximum"} nights`,
    hourly && `Check-in ${form.arrivalStart}–${form.arrivalEnd}`,
    hourly &&
      (form.opens === form.closes
        ? "Available all day"
        : `Room use ${form.opens}–${form.closes}${form.closes < form.opens ? " next day" : ""}`),
    hourly &&
      (form.midnight
        ? "Stays may continue past midnight"
        : "Stays must end before midnight"),
    rate?.eligibleWeekdays?.length &&
      `Check-in days: ${rate.eligibleWeekdays.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ")}`,
    rate?.minimumAdvanceMinutes &&
      `Book at least ${rate.minimumAdvanceMinutes} minutes ahead`,
    rate?.maximumAdvanceDays != null &&
      `Book up to ${rate.maximumAdvanceDays} days ahead`,
    rate?.minimumDurationMinutes &&
      rate.minimumDurationMinutes !== 15 &&
      `Minimum ${rate.minimumDurationMinutes} minutes`,
    rate?.maximumDurationMinutes &&
      rate.maximumDurationMinutes !== 1440 &&
      `Maximum ${rate.maximumDurationMinutes} minutes`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="min-w-0 space-y-4">
      {selection === "overview" ? (
        <div className="grid grid-cols-1 gap-3.5">
          {(["overnight", "hourly"] as const).map((mode) => {
            const options = rates.filter(
              (item) => (item.bookingMode ?? "overnight") === mode,
            );
            const isHourlyCard = mode === "hourly";
            return (
              <section
                key={mode}
                className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        isHourlyCard
                          ? "bg-amber-50/80 border-amber-200/60 text-[#c89b3c]"
                          : "bg-slate-100/90 border-slate-200/70 text-[#061224]"
                      }`}
                    >
                      {isHourlyCard ? (
                        <Clock3 className="h-4.5 w-4.5" />
                      ) : (
                        <Moon className="h-4.5 w-4.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold tracking-[-0.015em] text-[#061224] leading-snug">
                        {isHourlyCard ? "Hourly stays" : "Overnight stays"}
                      </h3>
                      <p className="text-xs font-medium text-slate-500 mt-0.5 truncate">
                        {isHourlyCard
                          ? "Daytime short-stay slots"
                          : "Standard nightly bookings"}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                      options.length
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200/80"
                        : "bg-slate-50 text-slate-500 border-slate-200/80"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        options.length ? "bg-emerald-500" : "bg-slate-400"
                      }`}
                    />
                    {options.length ? "Set up" : "Not set up"}
                  </span>
                </div>

                {options.length > 0 ? (
                  <div className="space-y-2.5">
                    {options.map((item) => {
                      const taxLabel =
                        item.gstPriceTreatment === "included"
                          ? "Tax included"
                          : "Tax extra";
                      const mealLabel = item.breakfastIncluded
                        ? "Breakfast included"
                        : "Room only";
                      return (
                        <div
                          key={item.id}
                          className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5"
                        >
                          <div className="min-w-0 space-y-1.5">
                            {mode === "hourly" ? (
                              <div className="flex flex-wrap gap-1.5">
                                {item.durationPrices?.length ? (
                                  item.durationPrices.map((row) => (
                                    <span
                                      key={row.hours}
                                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-xs font-bold tabular-nums text-[#061224] shadow-2xs"
                                    >
                                      <span className="text-slate-400 font-semibold">
                                        {row.hours}h
                                      </span>
                                      <span>{money(row.pricePaise)}</span>
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-xs text-amber-700 font-semibold">
                                    Duration prices needed
                                  </span>
                                )}
                              </div>
                            ) : (
                              <p className="flex items-baseline gap-1.5 tabular-nums">
                                <span className="text-lg font-extrabold tracking-[-0.02em] text-[#061224]">
                                  {money(item.basePricePaise)}
                                </span>
                                <span className="text-xs font-medium text-slate-500">
                                  / night
                                </span>
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span className="font-semibold text-slate-700">
                                {item.name}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span>{taxLabel}</span>
                              <span className="text-slate-300">·</span>
                              <span>{mealLabel}</span>
                              {item.status === "paused" && (
                                <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                                  Paused
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3.5 text-xs font-semibold text-[#061224] shadow-2xs hover:border-[#061224] hover:bg-[#061224] hover:text-white transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] cursor-pointer"
                            onClick={() => switchOption(item.id)}
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-3.5">
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {!canAddPrices ? "You can add room prices after Helpkey approves your hotel." : isHourlyCard
                        ? "Offer 2h, 4h, or 6h daytime stays to capture transit and day-use guests."
                        : "Set a base nightly rate, stay limits, and cancellation policy."}
                    </p>
                    {canAddPrices && <button
                      type="button"
                      className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0c1f3b] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] transition-all cursor-pointer"
                      onClick={() => switchOption(`new-${mode}`)}
                    >
                      <Plus className="h-3.5 w-3.5 text-[#c89b3c]" />
                      Set up {mode} stays
                    </button>}
                  </div>
                )}
              </section>
            );
          })}
          <GuestPaymentSummary policy={paymentPolicy} state={paymentPolicyState} />
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => switchOption("overview")}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3 text-xs font-semibold text-[#061224] shadow-2xs hover:bg-slate-50 hover:border-slate-300 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-slate-500" />
            <span>All stay types</span>
          </button>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <section className={sectionClass} aria-label="Stay and price">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                      hourly
                        ? "bg-amber-50/80 border-amber-200/60 text-[#c89b3c]"
                        : "bg-slate-100 border-slate-200/70 text-[#061224]"
                    }`}
                  >
                    {hourly ? (
                      <Clock3 className="h-3.5 w-3.5" />
                    ) : (
                      <Moon className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-[#061224]">
                    Stay and price
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  {hourly ? "Hourly stays" : "Overnight stays"}
                </span>
              </div>
              {hourly && !rate && !hourlyEnabled && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <Info className="h-4 w-4 shrink-0 text-[#c89b3c] mt-0.5" />
                    <p className="text-xs font-medium text-amber-950 leading-relaxed">
                      Hourly stays are disabled for this hotel or room. Enable
                      them when this price saves?
                    </p>
                  </div>
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-amber-200/80 bg-white/90 px-3 py-2 text-xs font-semibold text-[#061224] cursor-pointer select-none">
                    <span>Enable hourly stays for this hotel and room</span>
                    <span className="relative inline-flex shrink-0 items-center">
                      <input
                        type="checkbox"
                        checked={enableHourly}
                        onChange={(e) => setEnableHourly(e.target.checked)}
                        className="peer sr-only"
                      />
                      <span className="h-5 w-9 rounded-full bg-slate-200 transition-colors peer-checked:bg-[#061224] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#c89b3c]" />
                      <span className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-xs transition-transform peer-checked:translate-x-4" />
                    </span>
                  </label>
                  {error("enableHourly")}
                </div>
              )}
              <label className="block text-xs font-semibold text-slate-600">
                Price option name (optional)
                <input
                  className={inputClass}
                  value={form.name}
                  placeholder={hourly ? "Hourly Rate" : "Overnight Rate"}
                  onChange={(e) => update("name", e.target.value)}
                  aria-invalid={!!errors.name}
                />
                {error("name")}
              </label>
              {hourly ? (
                <>
                  <DurationPriceEditor
                    compact
                    initialPrices={form.durations}
                    onChange={(rows) => update("durations", rows)}
                  />
                  {error("durations")}
                </>
              ) : (
                numberField("price", "Price per room, per night (₹)")
              )}
              <label className="block text-xs font-semibold text-slate-600">
                GST price treatment
                <select
                  className={inputClass}
                  value={form.gstPriceTreatment}
                  onChange={(e) =>
                    update(
                      "gstPriceTreatment",
                      e.target.value as "included" | "extra",
                    )
                  }
                >
                  <option value="extra">Tax extra</option>
                  <option value="included">Tax included</option>
                </select>
              </label>
              <p className="text-xs text-slate-500">
                Helpkey uses the GST approved for this hotel. Choose whether it
                is part of your entered room price or added on top.
              </p>
              <label className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-3 text-xs font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={form.breakfast}
                  onChange={(e) => update("breakfast", e.target.checked)}
                />
                Breakfast included in the room price
              </label>
            </section>
            <section className={sectionClass} aria-label="Booking terms">
              <h3 className="text-sm font-bold text-[#092442]">
                Booking terms
              </h3>
              <label className="block text-xs font-semibold text-slate-600">
                Cancellation policy
                <select
                  className={inputClass}
                  value={form.policy}
                  onChange={(e) => update("policy", e.target.value)}
                  aria-invalid={!!errors.policy}
                >
                  <option value="">Select a policy</option>
                  {localPolicies.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name ?? "Policy"}
                    </option>
                  ))}
                </select>
                {error("policy")}
              </label>
              {localPolicies.find((p) => p.id === form.policy)?.description && (
                <p className="text-xs leading-relaxed text-slate-500">
                  {localPolicies.find((p) => p.id === form.policy)?.description}
                </p>
              )}
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-1.5 text-xs font-semibold text-[#061224] transition hover:border-slate-300 hover:bg-slate-100"
                onClick={() => setCreatingPolicy(true)}
              >
                <Plus className="h-3.5 w-3.5 text-[#c89b3c]" />
                <span>Create a cancellation policy</span>
              </button>
              <CancellationPolicyModal
                open={creatingPolicy}
                onClose={() => setCreatingPolicy(false)}
                templateUrl={`/api/partner/properties/${propertyId}/cancellation-policies`}
                onSave={async (input) => {
                  const result = await requestJson<{ policy: ListingResponse["policies"][number] }>(
                    `/api/partner/properties/${propertyId}/cancellation-policies`,
                    input,
                    "POST",
                  );
                  setLocalPolicies((current) => [...current, result.policy]);
                  update("policy", result.policy.id);
                  setCreatingPolicy(false);
                  onPricingReload();
                }}
              />
              <label className="block text-xs font-semibold text-slate-600">
                When the guest pays
                <select
                  className={inputClass}
                  value={form.payment}
                  onChange={(e) => update("payment", e.target.value)}
                >
                  <option value="full">Pay the full amount when booking</option>
                  <option value="deposit">
                    Pay part now, balance at the hotel
                  </option>
                  <option value="pay_at_property">Pay at the hotel</option>
                </select>
              </label>
              {form.payment === "deposit" && (paymentPolicyState !== "ready" ? <p className="text-xs text-slate-500">{paymentPolicyState === "loading" ? "Loading hotel payment settings…" : "Hotel payment settings could not be loaded."}{error("deposit")}</p> : controlledAdvance ? <div className="rounded-xl border border-[#e8dfca] bg-[#fcfaf5] px-3.5 py-3"><p className="text-xs font-semibold text-slate-600">Guest advance</p><p className="mt-1 text-sm font-bold text-[#806023]">{controlledAdvance.type === "percentage" ? `${controlledAdvance.basisPoints / 100}%` : money(controlledAdvance.amountPaise)}</p><p className="mt-1 text-xs text-slate-500">Set in hotel guest payment settings.</p></div> : numberField("deposit", "Percentage paid when booking (%)"))}
              {rate && (
                <label className="block text-xs font-semibold text-slate-600">
                  Booking availability
                  <select
                    className={inputClass}
                    value={form.status}
                    onChange={(e) =>
                      update("status", e.target.value as typeof form.status)
                    }
                  >
                    <option value="active">Available for booking</option>
                    <option value="paused">
                      Not available for new bookings
                    </option>
                  </select>
                </label>
              )}
              <p className="text-xs text-slate-500">
                The room and property must also allow this stay type before
                guests can book.
              </p>
            </section>
            <details
              className="group space-y-4 rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5"
              open={
                Object.keys(errors).some((key) =>
                  ["fee", "minimum", "maximum", "times"].includes(key),
                ) || undefined
              }
            >
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 text-sm font-semibold text-[#092442] [&::-webkit-details-marker]:hidden">
                <span>
                  Advanced settings
                  <span className="mt-1.5 block text-xs font-normal leading-relaxed text-slate-500">
                    {summary || "No additional charges or stay length limits"}
                  </span>
                </span>
                <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              {numberField("fee", "Additional charge per booking (₹)")}
              <p className="text-xs text-slate-500">
                Charged once per booking, regardless of nights or hours.
              </p>
              {!hourly ? (
                <div className="space-y-3">
                  <h4 className="text-sm font-bold">Stay length limits</h4>
                  <div className="grid grid-cols-2 gap-3">
                    {numberField("minimum", "Minimum nights")}
                    {numberField("maximum", "Maximum nights (optional)")}
                  </div>
                  <p className="text-xs text-slate-500">
                    A blank maximum means no additional limit. Bookings are
                    currently limited to 30 nights.
                  </p>
                </div>
              ) : (
                <>
                  <h4 className="text-sm font-bold">
                    When guests can check in
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ["arrivalStart", "Earliest check-in"],
                        ["arrivalEnd", "Latest check-in"],
                      ] as const
                    ).map(([key, label]) => (
                      <label className="min-w-0 text-xs" key={key}>
                        {label}
                        <input
                          type="time"
                          className={inputClass}
                          value={form[key]}
                          onChange={(e) => update(key, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  <h4 className="text-sm font-bold">
                    Hours guests can use the room
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ["opens", "Opens"],
                        ["closes", "Closes"],
                      ] as const
                    ).map(([key, label]) => (
                      <label className="min-w-0 text-xs" key={key}>
                        {label}
                        <input
                          type="time"
                          className={inputClass}
                          value={form[key]}
                          onChange={(e) => update(key, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-slate-500">
                    {form.opens === form.closes
                      ? "Available all day. Equal opening and closing times mean 24-hour availability."
                      : form.closes < form.opens
                        ? "Operating hours end the following day."
                        : "Guests must finish their stay within these hours."}
                  </p>
                  <label className="flex gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={form.midnight}
                      onChange={(e) => update("midnight", e.target.checked)}
                    />
                    Allow a stay to continue past midnight
                  </label>
                  <p className="text-xs text-slate-500">
                    {form.midnight
                      ? "Stays may continue into the next day within the operating hours."
                      : "Stays must end before midnight, even when operating hours extend into the next day."}
                  </p>
                  {error("times")}
                </>
              )}
            </details>
          </fieldset>
          <section
            aria-label="Room price example"
            className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 sm:p-5"
          >
            <h3 className="text-sm font-bold text-[#061224]">
              Room price example
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              For one room,{" "}
              {hourly
                ? `${selectedDuration?.hours ?? "—"} hours (the total for this duration)`
                : `${validNights ? minimum : "—"} night(s)`}
              . Use a dated booking quote to see the exact GST, payment amounts
              and total.
            </p>
            {hourly && form.durations.length > 1 && (
              <label className="block text-xs font-semibold text-slate-600">
                Example duration
                <select
                  value={selectedDuration?.hours ?? ""}
                  onChange={(e) => setExampleHours(Number(e.target.value))}
                  className={inputClass}
                >
                  {form.durations.map((row, index) => (
                    <option key={index} value={row.hours}>
                      {row.hours} hours — {money(row.pricePaise)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {exampleRoomPrice ? (
              <dl className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-3.5 text-xs sm:text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-600">
                    Entered room price (
                    {form.gstPriceTreatment === "included"
                      ? "tax included"
                      : "tax extra"}
                    )
                  </dt>
                  <dd className="font-bold text-[#061224] tabular-nums">
                    {money(exampleRoomPrice)}
                  </dd>
                </div>
                {fee > 0 && (
                  <div className="flex justify-between gap-3 pt-2 border-t border-slate-100">
                    <dt className="text-slate-600">
                      Additional charge per booking
                    </dt>
                    <dd className="font-bold text-[#061224] tabular-nums">
                      {money(fee)}
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-xs font-medium text-slate-500">
                Enter valid prices and stay limits to see an example.
              </p>
            )}
          </section>
          <div className="sticky -bottom-5 z-10 -mx-5 space-y-2 border-t border-slate-200/80 bg-white/95 px-5 pb-4 pt-3 backdrop-blur-sm">
            {notice && (
              <p
                role="status"
                className="rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
              >
                {notice}
              </p>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit()}
              className="w-full rounded-xl bg-[#061224] px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-xs transition-all hover:bg-[#0c1f3b] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:opacity-50 cursor-pointer"
            >
              {saving
                ? "Saving…"
                : rate
                  ? "Save price option"
                  : "Add price option"}
            </button>
            <p className="text-center text-[10px] leading-relaxed text-slate-400">
              Changes apply to future bookings. Existing bookings keep their
              agreed price and terms.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
