"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api/client";
import { offeringCategoryLabels } from "@/lib/stay/contracts";
import { bankSchema, businessAddressText } from "@/lib/payout-readiness/domain";
import type { readReadiness } from "@/lib/payout-readiness/service";
type View = Awaited<ReturnType<typeof readReadiness>>;
const inputClass =
  "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";
const button =
  "inline-flex max-w-full min-h-11 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50";
const card =
  "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7";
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
  const Wrapper = embedded ? "div" : "main";
  return (
    <Wrapper
      className={
        embedded
          ? "min-w-0 w-full space-y-4 [overflow-wrap:anywhere] text-slate-900"
          : "mx-auto min-w-0 w-full max-w-5xl space-y-6 [overflow-wrap:anywhere] p-4 text-slate-900 sm:p-8"
      }
    >
      {!embedded && (
        <>
          <Link
            className="text-sm underline"
            href={
              owner
                ? `/partner/finances?propertyId=${encodeURIComponent(propertyId)}`
                : `/admin/finances?propertyId=${encodeURIComponent(propertyId)}&tab=payouts`
            }
          >
            {owner ? "Back to Hotel Finances" : "Back to Hotel Payouts"}
          </Link>
          <header className="space-y-2">
            <h1 className="text-2xl font-semibold">
              {owner ? "Bank details" : "Hotel business and payout readiness"}
            </h1>
            <p>{data?.hotelName}</p>
            <p className="text-sm text-slate-600">
              Setup and reviews are advisory. Existing hotels and prepared payouts
              can continue.
            </p>
          </header>
        </>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-900">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-emerald-50 p-4">
          {notice}
        </p>
      )}
      {!embedded && (
        <button className={button} disabled={busy} onClick={() => void refresh()}>
          Refresh latest information
        </button>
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
          <p role="status" className="text-sm text-slate-500">Loading readiness details…</p>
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
          <div className={embedded ? "grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0" : "space-y-6"}>
          {!owner && data.business && (
            <section id="business" className={card}>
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
          <section id="bank" className={card}>
            <h2 className="text-lg font-semibold">Bank details</h2>
            <p className="text-sm text-slate-600">
              Account and IFSC format checks are not bank verification. Only the
              current owner and active admins can access these details.
            </p>
            {!data.storageAvailable && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm">
                Bank details cannot be saved or revealed right now. Contact
                Helpkey support. Existing payouts can continue.
              </p>
            )}
            {data.bank ? (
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
            ) : (
              <p className="text-sm">
                No bank details saved for the current owner.
              </p>
            )}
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
            {editingBank && (
              <form
                autoComplete="off"
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void command({ action: "bank", bank });
                }}
              >
                {(Object.keys(emptyBank) as (keyof typeof emptyBank)[]).map(
                  (k) => (
                    <div key={k} className="text-sm">
                      <label htmlFor={`bank-${k}`}>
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
                        className={inputClass}
                        value={bank[k]}
                        onChange={(e) => {
                          setBank({ ...bank, [k]: e.target.value });
                          setBankErrors((old) => ({ ...old, [k]: "" }));
                        }}
                      />
                      {bankErrors[k] && (
                        <span
                          id={`bank-${k}-error`}
                          className="mt-1 block text-xs text-rose-700"
                        >
                          {bankErrors[k]}
                        </span>
                      )}
                    </div>
                  ),
                )}
                <button className={button} disabled={busy}>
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
              </form>
            )}
            {!owner && review("bank")}
          </section>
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
