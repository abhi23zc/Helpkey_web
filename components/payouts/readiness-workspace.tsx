"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Landmark,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { offeringCategoryLabels } from "@/lib/stay/contracts";
import { bankSchema, businessAddressText } from "@/lib/payout-readiness/domain";
import type { readReadiness } from "@/lib/payout-readiness/service";
type View = Awaited<ReturnType<typeof readReadiness>>;
const inputClass =
  "mt-1.5 min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-sm font-medium text-[#061224] placeholder:text-slate-400 outline-none transition focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/20 disabled:bg-slate-50 disabled:text-slate-500";
const button =
  "inline-flex max-w-full min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-2 text-sm font-semibold text-[#061224] shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer";
const primaryButton =
  "inline-flex max-w-full min-h-10 items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0d2240] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer";
const card =
  "min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs";
const emptyBank = {
  holderName: "",
  accountNumber: "",
  confirmation: "",
  ifsc: "",
  bankName: "",
};
const termLabels: Record<string, string> = {
  commissionBasisPoints: "Commission",
  commissionBasis: "Commission applies to",
  eligibleExtraCategories: "Applicable extras",
  marketplaceCommission: "Marketplace bookings",
  directCommission: "Direct bookings",
  walkInCommission: "Walk-in bookings",
  payoutDelayDays: "Waiting period (days)",
  minimumPayoutPaise: "Minimum payout",
  payoutCycle: "Payout cycle",
  payoutWeekday: "Weekly payout day",
};
const businessLabels: Record<string, string> = {
  businessName: "Business name",
  businessEmail: "Business email",
  businessPhone: "Business phone",
  legalName: "Legal business name",
  address: "Business address",
  contact: "Business contact",
  state: "State",
  stateCode: "State code",
  registration: "Registration",
  gstin: "GSTIN",
  line1: "Address line 1",
  line2: "Address line 2",
  city: "City",
  postalCode: "Postal code",
  countryCode: "Country code",
};
function reviewDate(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value)))
    return "Date not available";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}
function termValue(key: string, value: unknown) {
  if (key === "commissionBasisPoints" && typeof value === "number")
    return `${value / 100}%`;
  if (key === "minimumPayoutPaise" && typeof value === "number")
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
    }).format(value / 100);
  if (key === "commissionBasis")
    return value === "rooms"
      ? "Room charges only, before guest taxes"
      : "Room charges and eligible extras, before guest taxes";
  if (key === "payoutCycle") return value === "daily" ? "Daily" : "Weekly";
  if (key === "payoutWeekday")
    return String(value).replace(/^./, (c) => c.toUpperCase());
  if (typeof value === "boolean")
    return value ? "Applicable" : "Not applicable";
  if (Array.isArray(value))
    return value
      .map(
        (v) =>
          offeringCategoryLabels[String(v)] ?? String(v).replaceAll("_", " "),
      )
      .join(", ");
  return String(value).replaceAll("_", " ");
}
export function ReadinessWorkspace({
  propertyId,
  owner = false,
  embedded = false,
  onDirtyChange,
}: {
  propertyId: string;
  owner?: boolean;
  embedded?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const endpoint = `/api/${owner ? "partner" : "admin"}/properties/${encodeURIComponent(propertyId)}/${owner ? "bank-details" : "payout-readiness"}`;
  const [data, setData] = useState<View | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [bank, setBank] = useState(emptyBank),
    [editingBank, setEditingBank] = useState(false),
    [revealed, setRevealed] = useState("");
  const [note, setNote] = useState({ business: "", bank: "", commercial: "" });
  const [businessDraft, setBusinessDraft] = useState<Record<
    string,
    unknown
  > | null>(null);
  const retry = useRef<{ payload: string; requestId: string } | null>(null);
  const operationLock = useRef(false);
  const revealEpoch = useRef(0);
  const loadEpoch = useRef(0);
  const mounted = useRef(true);
  const [bankErrors, setBankErrors] = useState<Record<string, string>>({});
  const hideAccount = useCallback(() => {
    revealEpoch.current += 1;
    setRevealed("");
  }, []);
  const hasDraft = editingBank || businessDraft !== null || Object.values(note).some(Boolean);
  useEffect(() => { onDirtyChange?.(hasDraft); return () => onDirtyChange?.(false); }, [hasDraft, onDirtyChange]);

  async function refresh() {
    hideAccount();
    const epoch = ++loadEpoch.current;
    try {
      const value = await apiFetch<View>(endpoint, { cache: "no-store" });
      if (mounted.current && epoch === loadEpoch.current) {
        setData(value);
        setError("");
      }
    } catch (e) {
      if (mounted.current && epoch === loadEpoch.current)
        setError(e instanceof Error ? e.message : "Unable to load details.");
    }
  }
  useEffect(() => {
    mounted.current = true;
    const epoch = ++loadEpoch.current;
    const controller = new AbortController();
    apiFetch<View>(endpoint, { cache: "no-store", signal: controller.signal })
      .then((v) => {
        if (mounted.current && epoch === loadEpoch.current) setData(v);
      })
      .catch((e) => {
        if (
          !controller.signal.aborted &&
          mounted.current &&
          epoch === loadEpoch.current
        )
          setError(e.message);
      });
    // Invalidate pending reveals even when the number has not arrived yet.
    window.addEventListener("blur", hideAccount);
    document.addEventListener("visibilitychange", hideAccount);
    return () => {
      mounted.current = false;
      revealEpoch.current += 1;
      loadEpoch.current += 1;
      controller.abort();
      window.removeEventListener("blur", hideAccount);
      document.removeEventListener("visibilitychange", hideAccount);
    };
  }, [endpoint, hideAccount]);
  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(hideAccount, 30_000);
    return () => clearTimeout(timer);
  }, [revealed, hideAccount]);
  async function command(body: Record<string, unknown>) {
    if (!data || operationLock.current) return;
    if (body.action === "bank") {
      const parsed = bankSchema.safeParse(body.bank);
      if (!parsed.success) {
        setBankErrors(
          Object.fromEntries(
            parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
          ),
        );
        setError("Check the highlighted bank details.");
        return;
      }
    }
    operationLock.current = true;
    setBankErrors({});
    const payload = JSON.stringify({ ...body, expectedVersion: data.version });
    if (retry.current?.payload !== payload)
      retry.current = { payload, requestId: crypto.randomUUID() };
    setBusy(true);
    setError("");
    setNotice("");
    hideAccount();
    try {
      await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({
          ...JSON.parse(payload),
          requestId: retry.current.requestId,
        }),
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      retry.current = null;
      setNotice("Saved. Reviews reflect the current information.");
      setNote({ business: "", bank: "", commercial: "" });
      if (body.action === "bank") {
        setBank(emptyBank);
        setEditingBank(false);
      }
      if (body.action === "profile" || body.action === "invoice")
        setBusinessDraft(null);
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Save failed. Your draft is retained.",
      );
    } finally {
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function reveal() {
    if (!data || operationLock.current) return;
    operationLock.current = true;
    const epoch = ++revealEpoch.current;
    setBusy(true);
    setError("");
    try {
      const r = await apiFetch<{ accountNumber: string }>(
        `${endpoint}/reveal`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedBankVersion: data.bankVersion }),
          cache: "no-store",
        },
      );
      if (
        mounted.current &&
        epoch === revealEpoch.current &&
        document.visibilityState === "visible"
      )
        setRevealed(r.accountNumber);
    } catch (e) {
      if (mounted.current && epoch === revealEpoch.current)
        setError(e instanceof Error ? e.message : "Reveal failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function review(section: "business" | "bank" | "commercial") {
    const isReviewed = Boolean(data?.reviewed?.[section]);
    return (
      <div className="space-y-2.5 border-t border-slate-100 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-semibold ${
              isReviewed
                ? "bg-emerald-50 text-emerald-800"
                : "bg-amber-50 text-amber-800"
            }`}
          >
            {isReviewed ? "Reviewed" : "Needs admin review"}
          </span>
          {data?.reviews?.[section] && (
            <span className="text-slate-500">
              Last checked {reviewDate(data.reviews[section]?.at)}
              {data.reviews[section]?.note ? ` · ${data.reviews[section]?.note}` : ""}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-xs font-medium text-slate-600">
            {section === "bank"
              ? "External admin check note"
              : "Review note"}
            <input
              className={inputClass}
              placeholder={
                section === "bank"
                  ? "Describe external verification check…"
                  : "Add review note (min 3 chars)…"
              }
              disabled={busy}
              value={note[section]}
              maxLength={500}
              onChange={(e) => setNote({ ...note, [section]: e.target.value })}
            />
          </label>
          <button
            className={`${button} shrink-0`}
            disabled={
              busy ||
              !data?.complete?.[section] ||
              note[section].trim().length < 3
            }
            onClick={() =>
              void command({ action: "review", section, note: note[section] })
            }
          >
            Mark{" "}
            {section === "commercial" ? "commercial terms" : section}{" "}
            reviewed
          </button>
        </div>
      </div>
    );
  }
  const Wrapper = embedded || owner ? "div" : "main";
  return (
    <Wrapper
      className={
        embedded
          ? "min-w-0 w-full space-y-4 [overflow-wrap:anywhere] text-[#061224]"
          : owner
            ? "min-w-0 w-full space-y-6 pb-10 [overflow-wrap:anywhere] text-[#061224]"
            : "mx-auto min-w-0 w-full max-w-5xl space-y-6 [overflow-wrap:anywhere] p-4 text-slate-900 sm:p-8"
      }
    >
      {!embedded && (
        <header className="space-y-4 border-b border-slate-200/80 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c]"
              href={
                owner
                  ? `/partner/finances?propertyId=${encodeURIComponent(propertyId)}`
                  : `/admin/finances?propertyId=${encodeURIComponent(propertyId)}&tab=payouts`
              }
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {owner ? "Back to Hotel Finances" : "Back to Hotel Payouts"}
            </Link>
            {owner && (
              <Link
                href={`/partner/settings?propertyId=${encodeURIComponent(propertyId)}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#061224] shadow-2xs transition hover:border-slate-300 hover:bg-slate-50"
              >
                Hotel settings
              </Link>
            )}
          </div>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-[-0.02em] text-[#061224] sm:text-[26px]">
                  {owner ? "Bank details" : "Hotel business and payout readiness"}
                </h1>
                {owner && data && (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                      data.bank
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        data.bank ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                      aria-hidden="true"
                    />
                    {data.bank ? "Saved" : "Not configured"}
                  </span>
                )}
              </div>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-500">
                {owner
                  ? `Manage the settlement bank account for ${data?.hotelName ?? "this hotel"}. Only the current owner and active Helpkey admins can access these details.`
                  : `${data?.hotelName ? `${data.hotelName} · ` : ""}Setup and reviews are advisory. Existing hotels and prepared payouts can continue.`}
              </p>
            </div>
            <button
              type="button"
              className={`${button} shrink-0`}
              disabled={busy}
              onClick={() => void refresh()}
            >
              <RefreshCw className={`h-4 w-4 text-[#c89b3c] ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
              Refresh latest information
            </button>
          </div>
        </header>
      )}
      {error && (
        <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          {notice}
        </p>
      )}
      {!data ? (
        error ? (
          <p className="text-sm text-slate-600">
            Unable to load details.{" "}
            {embedded ? (
              <button type="button" className="underline" onClick={() => void refresh()}>
                Retry
              </button>
            ) : (
              "Use Refresh latest information to try again."
            )}
          </p>
        ) : (
          <div role="status" className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-8 text-sm font-medium text-slate-500 shadow-2xs">
            <Loader2 className="h-4 w-4 animate-spin text-[#c89b3c]" aria-hidden="true" />
            Loading bank details…
          </div>
        )
      ) : (
        <>
          {!owner && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">Payout readiness</p>
                <p className="text-sm font-semibold text-slate-900">{data.status}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {data.next && (!embedded || data.next !== "commercial") && (
                  <a
                    className={`${button} !min-h-9 bg-slate-900 px-3 py-1.5 text-xs text-white`}
                    href={`#${data.next}`}
                  >
                    {data.complete?.[data.next] ? "Review" : "Complete"}{" "}
                    {data.next === "commercial"
                      ? "commercial terms"
                      : `${data.next} details`}
                  </a>
                )}
                {!embedded && !data.next && (
                  <Link
                    className={`${button} bg-slate-900 text-white`}
                    href={`/admin/finances?propertyId=${encodeURIComponent(propertyId)}&tab=payouts`}
                  >
                    View hotel payouts
                  </Link>
                )}
                {embedded && (
                  <button
                    type="button"
                    className={`${button} !min-h-9 px-3 py-1.5 text-xs`}
                    disabled={busy}
                    onClick={() => void refresh()}
                  >
                    Refresh readiness
                  </button>
                )}
              </div>
            </section>
          )}
          <div
            className={
              embedded
                ? "grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0"
                : owner
                  ? "grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(280px,1fr)] xl:items-start"
                  : "space-y-6"
            }
          >
          {!owner && data.business && (
            <section id="business" className={`${card} space-y-4 p-5 sm:p-7`}>
              <h2 className="text-base font-semibold">Business details</h2>
              <p className="text-xs text-slate-500">
                {data.business.source === "invoice"
                  ? "Configured invoice legal identity."
                  : "Shared partner business profile across properties owned by this partner."}
              </p>
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-slate-500">Business name</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{data.business.businessName || "Missing"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">Business contact</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{data.business.contact || "Missing"}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-slate-500">Address</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {businessAddressText(data.business.address) || "Missing"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-slate-500">Registration / GSTIN</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {data.business.registration ?? "Not configured"} ·{" "}
                    {data.business.gstin || "Not supplied"}
                  </dd>
                </div>
              </dl>
              <button
                className={button}
                disabled={busy}
                onClick={() =>
                  setBusinessDraft(
                    structuredClone(
                      (data.business?.source === "invoice"
                        ? data.invoiceIdentity
                        : data.profile) ?? {},
                    ),
                  )
                }
              >
                Edit business details
              </button>
              {businessDraft && (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void command(
                      data.business?.source === "invoice"
                        ? { action: "invoice", identity: businessDraft }
                        : { action: "profile", profile: businessDraft },
                    );
                  }}
                >
                  {Object.entries(businessDraft).map(([key, value]) =>
                    key === "businessAddress" ? (
                      <fieldset className="space-y-2" key={key}>
                        <legend>Business address</legend>
                        {[
                          "line1",
                          "line2",
                          "city",
                          "state",
                          "postalCode",
                          "countryCode",
                        ].map((k) => (
                          <label className="block text-sm" key={k}>
                            {businessLabels[k] ?? k}
                            <input
                              className={inputClass}
                              disabled={busy}
                              value={String(
                                (value as Record<string, unknown>)?.[k] ??
                                  (k === "countryCode" ? "IN" : ""),
                              )}
                              onChange={(e) =>
                                setBusinessDraft({
                                  ...businessDraft,
                                  businessAddress: {
                                    ...(value as object),
                                    [k]: e.target.value,
                                  },
                                })
                              }
                            />
                          </label>
                        ))}
                      </fieldset>
                    ) : (
                      <label className="block text-sm" key={key}>
                        {businessLabels[key] ?? key}
                        <input
                          className={inputClass}
                          disabled={
                            busy ||
                            (data.invoiceUsed &&
                              ["gstin", "registration"].includes(key))
                          }
                          value={String(value ?? "")}
                          onChange={(e) =>
                            setBusinessDraft({
                              ...businessDraft,
                              [key]: e.target.value,
                            })
                          }
                        />
                      </label>
                    ),
                  )}
                  <button className={button} disabled={busy}>
                    Save business details
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={busy}
                    onClick={() => setBusinessDraft(null)}
                  >
                    Cancel edit
                  </button>
                </form>
              )}
              {review("business")}
            </section>
          )}
          <section id="bank" className={owner ? card : `${card} space-y-4 p-5 sm:p-7`}>
            {owner ? (
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
                <div className="flex items-start gap-3.5">
                  <span className="rounded-xl border border-[#061224] bg-[#061224] p-2.5 text-[#c89b3c]">
                    <Landmark className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-[#061224]">
                      Payout bank account
                    </h2>
                    <p className="mt-0.5 text-xs leading-5 text-slate-500">
                      Settlement account for hotel payouts
                    </p>
                  </div>
                </div>
                {!editingBank && (
                  <button
                    type="button"
                    className={primaryButton}
                    disabled={busy || !data.storageAvailable}
                    onClick={() => {
                      hideAccount();
                      setBankErrors({});
                      setEditingBank(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5 text-[#c89b3c]" aria-hidden="true" />
                    Update bank details
                  </button>
                )}
              </div>
            ) : (
              <>
                <h2 className="text-lg font-semibold">Bank details</h2>
                <p className="text-sm text-slate-600">
                  Account and IFSC format checks are not bank verification. Only the
                  current owner and active admins can access these details.
                </p>
              </>
            )}
            <div className={owner ? "space-y-5 p-5 sm:p-6" : "space-y-4"}>
              {!data.storageAvailable && (
                <p className="rounded-xl border border-amber-200 bg-[#fbf5e8] px-4 py-3 text-sm text-[#5c4514]">
                  Bank details cannot be saved or revealed right now. Contact
                  Helpkey support. Existing payouts can continue.
                </p>
              )}
              {data.bank ? (
                owner ? (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-slate-50/50">
                    <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm font-semibold text-[#061224]">Account holder</span>
                      <span className="text-sm font-medium text-slate-700">{data.bank.holderName}</span>
                    </div>
                    <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm font-semibold text-[#061224]">Bank name</span>
                      <span className="text-sm font-medium text-slate-700">{data.bank.bankName}</span>
                    </div>
                    <div className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <span className="block text-sm font-semibold text-[#061224]">Account number</span>
                        <span className="mt-0.5 block font-mono text-sm font-medium tracking-wider text-slate-700">
                          {revealed || data.bank.maskedAccount}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`${button} !min-h-9 px-3 py-1.5 text-xs`}
                        disabled={busy || !data.storageAvailable}
                        onClick={() => (revealed ? hideAccount() : void reveal())}
                      >
                        {revealed ? (
                          <EyeOff className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5 text-[#c89b3c]" aria-hidden="true" />
                        )}
                        {revealed
                          ? "Hide account number"
                          : "Reveal account number for 30 seconds"}
                      </button>
                    </div>
                    <div className="flex flex-col gap-1 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm font-semibold text-[#061224]">IFSC code</span>
                      <span className="font-mono text-sm font-semibold uppercase text-[#061224]">
                        {data.bank.ifsc}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm">
                    <p>
                      {data.bank.holderName} · {data.bank.bankName}
                    </p>
                    <p>
                      {revealed || data.bank.maskedAccount} · {data.bank.ifsc}
                    </p>
                    <button
                      className={button}
                      disabled={busy || !data.storageAvailable}
                      onClick={() => (revealed ? hideAccount() : void reveal())}
                    >
                      {revealed
                        ? "Hide account number"
                        : "Reveal account number for 30 seconds"}
                    </button>
                  </div>
                )
              ) : owner ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-8 text-center">
                  <span className="grid h-11 w-11 place-items-center rounded-full border border-[#e9ddc1] bg-[#fbf5e8] text-[#805b18]">
                    <Landmark className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-[#061224]">
                    No bank details saved for the current owner.
                  </p>
                  <p className="mt-1 max-w-md text-xs leading-5 text-slate-500">
                    Add your hotel’s bank account and IFSC code so Helpkey can prepare and release settlement payouts.
                  </p>
                </div>
              ) : (
                <p className="text-sm">
                  No bank details saved for the current owner.
                </p>
              )}
              {!owner && (
                <button
                  className={button}
                  disabled={busy || !data.storageAvailable}
                  onClick={() => {
                    hideAccount();
                    setBankErrors({});
                    setEditingBank(true);
                  }}
                >
                  Update bank details
                </button>
              )}
              {editingBank && (
                <form
                  autoComplete="off"
                  className="space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 sm:p-5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void command({ action: "bank", bank });
                  }}
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    {(Object.keys(emptyBank) as (keyof typeof emptyBank)[]).map(
                      (k) => (
                        <div
                          key={k}
                          className={`text-sm ${k === "holderName" ? "sm:col-span-2" : ""}`}
                        >
                          <label
                            htmlFor={`bank-${k}`}
                            className="block text-sm font-semibold text-[#061224]"
                          >
                            {
                              {
                                holderName: "Account holder name",
                                accountNumber: "Account number",
                                confirmation: "Confirm account number",
                                ifsc: "IFSC",
                                bankName: "Bank name",
                              }[k]
                            }
                          </label>
                          <input
                            id={`bank-${k}`}
                            autoComplete="off"
                            disabled={busy}
                            type={
                              k === "accountNumber" || k === "confirmation"
                                ? "password"
                                : "text"
                            }
                            inputMode={
                              k === "accountNumber" || k === "confirmation"
                                ? "numeric"
                                : "text"
                            }
                            placeholder={
                              {
                                holderName: "Legal account holder or business name",
                                accountNumber: "Enter bank account number",
                                confirmation: "Re-enter bank account number",
                                ifsc: "11-character IFSC (e.g. HDFC0001234)",
                                bankName: "e.g. HDFC Bank",
                              }[k]
                            }
                            required
                            maxLength={
                              k === "accountNumber" || k === "confirmation"
                                ? 24
                                : k === "ifsc"
                                  ? 11
                                  : 160
                            }
                            aria-invalid={!!bankErrors[k]}
                            aria-describedby={
                              bankErrors[k] ? `bank-${k}-error` : undefined
                            }
                            className={`${inputClass} ${k === "ifsc" ? "font-mono uppercase" : ""}`}
                            value={bank[k]}
                            onChange={(e) => {
                              setBank({ ...bank, [k]: e.target.value });
                              setBankErrors((old) => ({ ...old, [k]: "" }));
                            }}
                          />
                          {bankErrors[k] && (
                            <span
                              id={`bank-${k}-error`}
                              className="mt-1.5 block text-xs font-medium text-rose-700"
                            >
                              {bankErrors[k]}
                            </span>
                          )}
                        </div>
                      ),
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button className={primaryButton} disabled={busy}>
                      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                      Save bank details
                    </button>
                    <button
                      type="button"
                      className={button}
                      disabled={busy}
                      onClick={() => {
                        setBank(emptyBank);
                        setEditingBank(false);
                      }}
                    >
                      Cancel edit
                    </button>
                  </div>
                </form>
              )}
              {!owner && review("bank")}
            </div>
          </section>
          {owner && !embedded && (
            <aside className={`${card} space-y-4 p-5 sm:p-6`}>
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#e9ddc1] bg-[#fbf5e8] text-[#805b18]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <h2 className="text-sm font-bold text-[#061224]">
                  Security &amp; verification
                </h2>
              </div>
              <ul className="space-y-2.5 text-xs leading-5 text-slate-600">
                <li>
                  Account and IFSC format checks are not bank verification. Only
                  the current owner and active admins can access these details.
                </li>
                <li>
                  Saved account numbers stay masked and automatically hide 30
                  seconds after being revealed or if you leave this tab.
                </li>
                <li>
                  Need to review your payout cycle or minimum payout?{" "}
                  <Link
                    href={`/partner/settings/finance?propertyId=${encodeURIComponent(propertyId)}`}
                    className="font-semibold text-[#061224] underline decoration-[#c89b3c] underline-offset-2 hover:text-[#805b18]"
                  >
                    View Finance Settings
                  </Link>
                  .
                </li>
              </ul>
            </aside>
          )}
          </div>
          {!owner && !embedded && (
            <section id="commercial" className={card}>
              <h2 className="text-lg font-semibold">Commercial terms</h2>
              <dl className="space-y-3 text-sm">
                {Object.entries(termLabels)
                  .filter(
                    ([k]) =>
                      data.commercial?.[k] ||
                      !["eligibleExtraCategories", "payoutWeekday"].includes(k),
                  )
                  .map(([k, label]) => {
                    const term = data.commercial?.[k];
                    return (
                      <div
                        key={businessLabels[k] ?? k}
                        className="flex flex-wrap justify-between gap-2 border-b border-slate-100 pb-2"
                      >
                        <dt>{label}</dt>
                        <dd>
                          {term ? termValue(k, term.value) : "Not configured"}
                          <span className="ml-3 text-slate-500">
                            {term
                              ? term.source === "overridden"
                                ? "Custom for this hotel"
                                : "Using Helpkey’s default"
                              : ""}
                          </span>
                        </dd>
                      </div>
                    );
                  })}
              </dl>
              <Link
                className={button}
                href={`/admin/finances?propertyId=${encodeURIComponent(propertyId)}&tab=settings`}
              >
                Edit finance settings
              </Link>
              <p className="text-sm text-slate-600">
                Confirm the displayed effective terms. Saved booking and service
                agreements keep their original terms.
              </p>
              {review("commercial")}
            </section>
          )}
          {!owner && embedded && (
            <section id="commercial" className="min-w-0 space-y-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <h3 className="text-sm font-semibold text-slate-900">Commercial terms verification</h3>
              {review("commercial")}
            </section>
          )}
        </>
      )}
    </Wrapper>
  );
}
