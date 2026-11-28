"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  History as HistoryIcon,
  Info,
  Loader2,
  Pencil,
  Percent,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import {
  canonical,
  fieldNames,
  fields,
  policyErrors,
  resolvePolicy,
  type Field,
  type Policy,
  type Workspace,
} from "@/lib/finance-settings/domain";
import {
  activeField,
  displayValue,
  FieldEditor,
  initialValue,
  labels,
} from "./fields";

const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} !border-[#0b2038] !bg-[#0b2038] !text-white hover:!bg-[#173550]`;
const disclosure =
  "flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-600 [&::-webkit-details-marker]:hidden";
const sections = [
  {
    id: "commission",
    title: "Commission",
    description: "What Helpkey earns and which bookings it applies to.",
    icon: Percent,
    fields: [
      "commissionBasisPoints",
      "commissionBasis",
      "eligibleExtraCategories",
      "marketplaceCommission",
      "directCommission",
      "walkInCommission",
    ],
  },
  {
    id: "payments",
    title: "Guest payments",
    description: "Payment options and the advance required from guests.",
    icon: CreditCard,
    fields: ["guestPaymentOptions", "advance", "paymentPolicyEnabled"],
  },
  {
    id: "payouts",
    title: "Payouts & hotel dues",
    description:
      "When hotel payments become eligible and how dues are tracked.",
    icon: Wallet,
    fields: [
      "payoutDelayDays",
      "payoutCycle",
      "payoutWeekday",
      "minimumPayoutPaise",
      "duesLimit",
      "duesWarningPaise",
      "duesGraceDays",
      "duesEnforcementEnabled",
    ],
  },
  { id: "taxes", title: "Taxes", description: "Set up guest GST, then review settlement taxes separately.", icon: ShieldCheck, fields: ["taxTemplate", "hotelGstEnabled", "statutoryRules"] },
  { id: "settlement", title: "Settlement charges", description: "Hotel settlement deductions, separate from guest-facing fees.", icon: Percent, fields: ["settlementCharges", "settlementChargesEnabled"] },
] satisfies {
  id: string;
  title: string;
  description: string;
  icon: typeof Wallet;
  fields: Field[];
}[];
const hints: Partial<Record<Field, string>> = {
  settlementChargesEnabled: "Applies the saved charge rules to new bookings for this hotel.",
  commissionBasisPoints:
    "A percentage of eligible charges before guest taxes. Zero is allowed.",
  commissionBasis: "Guest taxes are excluded from the commission calculation.",
  eligibleExtraCategories:
    "Only these extra categories are included alongside room charges.",
  directCommission:
    "Reservations created by the hotel, separate from Helpkey marketplace bookings.",
  walkInCommission: "Guests who book directly at the property.",
  guestPaymentOptions:
    "Choose permitted options. Activate enforcement for this hotel to apply them to new marketplace bookings.",
  advance:
    "Required when partial advance is allowed. A fixed advance is capped at the amount owed.",
  payoutDelayDays:
    "Whole days after actual checkout, using the booking’s saved agreement.",
  payoutCycle:
    "A suggested schedule for admin-managed payouts; no automatic transfer.",
  minimumPayoutPaise:
    "The combined final payout must reach this amount. Smaller balances can wait for the next payout.",
  duesLimit:
    "Only bookings confirmed after hotel enforcement activation count. Older dues remain payable.",
  duesWarningPaise: "Cannot exceed a configured rupee dues limit.",
  duesGraceDays:
    "Whole days allowed by the dues policy. No automatic collection is triggered.",
};
const fieldExamples: Record<Field, string> = {
  commissionBasisPoints:
    "Example: At 10%, a ₹2,000 eligible room charge gives Helpkey ₹200 commission.",
  commissionBasis:
    "Example: Room ₹2,000 + Breakfast ₹400 + Tax ₹288. With 'Room charges only', commission applies only to ₹2,000.",
  eligibleExtraCategories:
    "Example: Select 'Meals' so ₹400 breakfast is included in commission, while spa or parking extras are excluded.",
  marketplaceCommission:
    "Example: Applies to guests who book through Helpkey. Turn on if marketplace bookings pay commission.",
  directCommission:
    "Example: Applies only if the hotel manually enters a reservation in the Helpkey console.",
  walkInCommission:
    "Example: Set to 'Does not apply' if guests who walk into reception without booking online owe 0% commission.",
  guestPaymentOptions:
    "Example: Select 'Full online payment' and 'Partial advance' to stop offering pay-at-hotel on Helpkey.",
  advance:
    "Example: Set 25% so a ₹4,000 booking collects ₹1,000 online at booking and ₹3,000 at check-in.",
  paymentPolicyEnabled:
    "Example: Set to 'Applies' to enforce this hotel's allowed payment options on new Helpkey bookings.",
  payoutDelayDays:
    "Example: Set to 2 days so a guest checking out on 10 Nov becomes eligible for payout on 12 Nov.",
  payoutCycle:
    "Example: Choose 'Weekly' to group eligible payouts once a week, or 'Daily' for daily payout batches.",
  payoutWeekday:
    "Example: Choose 'Friday' so weekly payout batches are prepared every Friday.",
  minimumPayoutPaise:
    "Example: Set to ₹500 so a ₹300 balance waits and combines with future bookings until it reaches ₹500.",
  duesLimit:
    "Example: Set ₹5,000 limit so new pay-at-hotel bookings are blocked once unpaid commission dues cross ₹5,000.",
  duesWarningPaise:
    "Example: With a ₹5,000 limit, set warning to ₹3,500 to alert the hotel before bookings are restricted.",
  duesGraceDays:
    "Example: Set 7 days so the hotel gets 7 days after crossing the dues limit before restrictions take effect.",
  duesEnforcementEnabled:
    "Example: Set to 'Applies' to actively pause pay-at-hotel bookings when this hotel exceeds its dues limit.",
  statutoryRules:
    "Example: Stores your accountant's sign-off reference (e.g. 'ACC-2026-04') for TCS/TDS deductions.",
  taxTemplate:
    "Enter your accountant-approved room and add-on tax rates. Check an example before saving. Version history is automatic.",
  hotelGstEnabled:
    "Example: Turn on once GST details and template are verified so new bookings apply hotel GST.",
  settlementCharges:
    "Example: Configure gateway fee (e.g. 2% of online collections) or commission GST deducted during settlement.",
  settlementChargesEnabled:
    "Example: Set to 'Applies' so settlement charge deductions are calculated on new bookings for this hotel.",
};

function FieldHeadingWithInfo({
  fieldKey,
  label,
  headingClassName,
}: {
  fieldKey: Field;
  label: string;
  headingClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const example = fieldExamples[fieldKey];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <h3 className={headingClassName}>{label}</h3>
        {example && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Example for ${label}`}
            onClick={() => setOpen((v) => !v)}
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
              open
                ? "border-[#9a6b18] bg-[#fbf5e8] text-[#755a1a]"
                : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300 hover:text-slate-800"
            }`}
          >
            <Info className="h-3 w-3" />
          </button>
        )}
      </div>
      {open && example && (
        <p className="rounded-lg border border-[#e6c277]/60 bg-[#fbf5e8]/70 px-2.5 py-1.5 text-xs leading-5 text-[#5c4514]">
          {example}
        </p>
      )}
    </div>
  );
}
type HistoryEvent = {
  revision: number;
  actorId: string;
  actorName: string;
  createdAt: string;
  reason: string;
  scope: string;
  propertyId: string | null;
  before: Policy;
  after: Policy;
  globalRevision: number;
};
type History = { events: HistoryEvent[]; nextCursor: string | null };
export function FinanceWorkspace({
  propertyId = null,
  owner = false,
  embedded = false,
  onDirtyChange,
}: {
  propertyId?: string | null;
  owner?: boolean;
  embedded?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  return (
    <FinanceWorkspaceContent
      key={`${owner}:${propertyId}`}
      propertyId={propertyId}
      owner={owner}
      embedded={embedded}
      onDirtyChange={onDirtyChange}
    />
  );
}
function FinanceWorkspaceContent({
  propertyId,
  owner,
  embedded,
  onDirtyChange,
}: {
  propertyId: string | null;
  owner: boolean;
  embedded: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const url = owner
    ? `/api/partner/properties/${propertyId}/finance-settings`
    : propertyId
      ? `/api/admin/properties/${propertyId}/finance-settings`
      : "/api/admin/finance-settings";
  const [data, setData] = useState<Workspace>();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<History>();
  const [editing, setEditing] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const historyLock = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<Field, string>>
  >({});
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const pending = useRef<{ body: string; id: string } | null>(null);
  const saveLock = useRef(false);
  const dirty = !owner && !!data && canonical(draft) !== canonical(data.stored);
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
  const dirtyRef = useRef(false);
  const modalReturnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const load = useCallback(
    async (afterSave = false) => {
      setLoading(true);
      setError("");
      try {
        const result = await apiFetch<Workspace>(url, { cache: "no-store" });
        setData(result);
        setDraft(result.stored);
        setReason("");
        setFieldErrors({});
        pending.current = null;
      } catch (e) {
        setError(
          afterSave
            ? "Your settings were saved, but the latest settings could not be refreshed. The last confirmed saved values are shown. Use Refresh saved settings to try again."
            : e instanceof Error
              ? e.message
              : "Unable to load finance settings.",
        );
      } finally {
        setLoading(false);
      }
    },
    [url],
  );
  useEffect(() => {
    let active = true;
    void apiFetch<Workspace>(url, { cache: "no-store" })
      .then((result) => {
        if (active) {
          setData(result);
          setDraft(result.stored);
          setLoading(false);
        }
      })
      .catch((e) => {
        if (active) {
          setError(
            e instanceof Error ? e.message : "Unable to load finance settings.",
          );
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [url]);
  useEffect(() => {
    const message = "Discard unsaved finance settings?";
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (
        !a ||
        !dirtyRef.current ||
        a.href === window.location.href ||
        a.target === "_blank" ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      )
        return;
      // Stop before Next's link handler can replace its route tree. Cancelling
      // a later Navigation API event only cancels history, not that React update.
      e.preventDefault();
      e.stopPropagation();
      if (window.confirm(message)) {
        dirtyRef.current = false;
        window.location.assign(a.href);
      }
    };
    const savedUrl = window.location.href,
      savedState: unknown = window.history.state;
    const popstate = (e: PopStateEvent) => {
      if (!dirtyRef.current) return;
      if (window.confirm(message)) {
        dirtyRef.current = false;
        return;
      }
      e.stopImmediatePropagation();
      window.history.pushState(savedState, "", savedUrl);
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", popstate, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
      window.removeEventListener("popstate", popstate, true);
    };
  }, []);
  async function readHistory(cursor?: string) {
    if (historyLock.current) return;
    historyLock.current = true;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const next = await apiFetch<History>(
        `${url}/history${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        { cache: "no-store" },
      );
      setHistory((previous) =>
        cursor && previous
          ? { ...next, events: [...previous.events, ...next.events] }
          : next,
      );
    } catch (e) {
      setHistoryError(
        e instanceof Error ? e.message : "Unable to load history.",
      );
    } finally {
      historyLock.current = false;
      setHistoryLoading(false);
    }
  }
  async function save() {
    if (!data || saveLock.current) return;
    setError("");
    setNotice("");
    const errors: Partial<Record<Field, string>> = {};
    for (const key of fieldNames)
      if (key in draft) {
        const parsed = fields[key].safeParse(draft[key]);
        if (!parsed.success)
          errors[key] =
            `${labels[key]}: ${parsed.error.issues.map((i) => i.message).join(" ")}`;
      }
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setEditing(
        sections.find((section) => section.fields.some((key) => errors[key]))
          ?.id ?? null,
      );
      setError("Review the highlighted settings.");
      return;
    }
    const combined = { ...(propertyId ? data.global : {}), ...draft } as Policy;
    const invalid = policyErrors(combined);
    if (invalid.length) {
      const dependent: Partial<Record<Field, string>> = {};
      if (
        combined.guestPaymentOptions?.includes("partial_advance") &&
        !combined.advance
      )
        dependent.advance =
          "Set a percentage or fixed amount for partial advance.";
      if (combined.payoutCycle === "weekly" && !combined.payoutWeekday)
        dependent.payoutWeekday = "Choose a day for weekly payouts.";
      if (
        combined.commissionBasis === "rooms_and_extras" &&
        !combined.eligibleExtraCategories?.length
      )
        dependent.eligibleExtraCategories =
          "Choose at least one extra category.";
      if (
        combined.duesLimit?.type === "limited" &&
        combined.duesWarningPaise !== undefined &&
        combined.duesWarningPaise > combined.duesLimit.amountPaise
      )
        dependent.duesWarningPaise =
          "The warning threshold cannot exceed the dues limit.";
      setFieldErrors(dependent);
      setEditing(
        sections.find((section) => section.fields.some((key) => dependent[key]))
          ?.id ?? null,
      );
      setError(invalid.join(" "));
      return;
    }
    if (reason.trim().length < 3 || reason.trim().length > 500) {
      setError("Enter a reason between 3 and 500 characters.");
      return;
    }
    const body = JSON.stringify({
      changes: draft,
      remove: fieldNames.filter((k) => k in data.stored && !(k in draft)),
      expectedRevision: data.revision,
      expectedGlobalRevision: data.globalRevision,
      reason: reason.trim(),
    });
    if (pending.current?.body !== body)
      pending.current = { body, id: crypto.randomUUID() };
    saveLock.current = true;
    setSaving(true);
    try {
      const result = await apiFetch<{ revision: number; changed: boolean }>(
        url,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...JSON.parse(body),
            requestId: pending.current.id,
          }),
        },
      );
      // Preserve the exact acknowledged policy even if the subsequent refresh fails.
      const stored = draft as Policy;
      const global = propertyId ? data.global : stored;
      setData({
        ...data,
        ...resolvePolicy(global, propertyId ? stored : {}),
        stored,
        global,
        revision: result.revision,
        globalRevision: propertyId ? data.globalRevision : result.revision,
      });
      dirtyRef.current = false;
      setNotice(
        result.changed
          ? "Finance settings saved. Existing booking agreements remain unchanged."
          : "No policy changes were needed.",
      );
      setReason("");
      setEditing(null);
      pending.current = null;
      await load(true);
      if (history) await readHistory();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Save failed. Your draft is retained; retry safely.",
      );
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }
  const values = data
    ? owner
      ? data.values
      : resolvePolicy(propertyId ? data.global : {}, draft as Policy).values
    : {};
  function update(key: Field, value: unknown) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setNotice("");
    setFieldErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }
  function toggle(key: Field) {
    setDraft((previous) => {
      const next = { ...previous };
      if (key in next) delete next[key];
      else next[key] = key in values ? values[key] : initialValue(key);
      return next;
    });
    setNotice("");
    setFieldErrors((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }
  const changedFields = data
    ? fieldNames.filter(
        (key) =>
          key in draft !== key in data.stored ||
          canonical(draft[key]) !== canonical(data.stored[key]),
      )
    : [];
  const closeModal = useCallback(() => {
    if (saving) return;
    if (
      dirtyRef.current &&
      !window.confirm("Discard all unsaved finance settings?")
    ) {
      return;
    }
    if (dirtyRef.current && data) {
      setDraft(data.stored);
      setReason("");
      setError("");
      setFieldErrors({});
      pending.current = null;
    }
    setEditing(null);
  }, [data, saving]);

  useEffect(() => {
    if (!editing) {
      if (!saving && !loading) {
        if (modalReturnFocus.current?.isConnected) modalReturnFocus.current.focus();
        modalReturnFocus.current = null;
      }
      return;
    }
    const prevOverflow = document.body.style.overflow;
    modalReturnFocus.current ??= document.activeElement as HTMLElement | null;
    const dialog = document.getElementById("finance-edit-modal");
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex='0']") ?? [])
      .filter(el => el.getClientRects().length > 0 && !el.closest("fieldset[disabled]"));
    document.body.style.overflow = "hidden";
    (focusable()[0] ?? dialog)?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      }
      if (e.key === "Tab") {
        const items = focusable();
        const first = items[0], last = items.at(-1);
        if (!first) { e.preventDefault(); dialog?.focus(); }
        else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [closeModal, editing, saving, loading]);

  const editingSection =
    !owner && editing ? sections.find((s) => s.id === editing) ?? null : null;

  const inactiveStored = data
    ? fieldNames.filter(
        (key) =>
          key in
            (owner
              ? data.values
              : { ...(propertyId ? data.global : {}), ...draft }) &&
          !activeField(key, values as Policy),
      )
    : [];
  return (
    <section
      aria-label="Finance Settings"
      className={`mx-auto min-w-0 max-w-7xl space-y-6 text-slate-900 ${propertyId ? "" : "p-4 sm:p-6 lg:p-8"}`}
    >
      {embedded ? (
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Commercial terms & overrides
            </h2>
            <p className="text-xs text-slate-500">
              Unset fields inherit global defaults. Existing bookings keep their saved agreements.
            </p>
          </div>
          {!owner && data && (
            <button
              className={`${button} !min-h-9 px-3 py-1.5 text-xs`}
              disabled={saving || loading}
              onClick={() => {
                if (
                  !dirty ||
                  window.confirm(
                    "Discard your draft and load the latest saved finance settings?",
                  )
                )
                  void load();
              }}
            >
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh settings
            </button>
          )}
        </header>
      ) : (
        <>
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">
                Commercial terms
              </p>
              <h2 className="text-3xl font-semibold tracking-tight">
                {owner ? "Effective agreement" : "Finance Settings"}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                {owner
                  ? "Your hotel’s effective commercial agreement. Only HelpKey administrators can change these terms."
                  : propertyId
                    ? "Set this hotel’s terms. Settings without an override follow the global defaults."
                    : "Set the default terms hotels inherit, unless they have their own agreement."}
              </p>
            </div>
            {!owner && data && (
              <button
                className={button}
                disabled={saving || loading}
                onClick={() => {
                  if (
                    !dirty ||
                    window.confirm(
                      "Discard your draft and load the latest saved finance settings?",
                    )
                  )
                    void load();
                }}
              >
                <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
                Refresh saved settings
              </button>
            )}
          </header>
          <div className="flex items-start gap-3 rounded-xl border border-amber-100 bg-amber-50/70 p-4 text-sm leading-6 text-amber-900">
            <ShieldCheck className="mt-1 size-4 shrink-0" />
            <p>
              {owner
                ? "These terms describe your agreement. Payout availability is shown in Payouts."
                : "Changes are saved only when you choose Save finance settings. Saving does not transfer money or automatically restrict bookings."}
            </p>
          </div>
        </>
      )}
      {loading && (
        <p
          role="status"
          className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-12 text-sm text-slate-500"
        >
          <Loader2 className="size-5 animate-spin" />
          Loading finance settings…
        </p>
      )}
      {error && !editingSection && (
        <div
          role="alert"
          ref={errorRef}
          tabIndex={-1}
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <Info className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          {notice}
        </div>
      )}
      {!loading && !data && (
        <button className={button} onClick={() => void load()}>
          Retry
        </button>
      )}
      {data && (
        <>
          {propertyId && (
            <p className="text-xs leading-5 text-slate-500">
              Inherited values follow future global updates. Hotel overrides
              stay fixed until removed. Existing bookings keep their saved
              agreements.
            </p>
          )}
          <div className="space-y-5">
            {sections.map((section) => {
              const Icon = section.icon;
              const visible = section.fields.filter(
                (key) =>
                  (propertyId || !["hotelGstEnabled", "duesEnforcementEnabled", "paymentPolicyEnabled", "settlementChargesEnabled", "statutoryRules"].includes(key)) && (activeField(key, values as Policy) || !!fieldErrors[key]),
              );
              return (
                <article
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                  key={section.id}
                  aria-labelledby={`finance-section-${section.id}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
                    <div className="flex items-start gap-3">
                      <span className="rounded-xl bg-amber-50 p-2.5 text-amber-700">
                        <Icon className="size-5" />
                      </span>
                      <div>
                        <h3
                          id={`finance-section-${section.id}`}
                          className="font-semibold"
                        >
                          {section.title}
                        </h3>
                        <p className="mt-0.5 max-w-md text-xs leading-5 text-slate-500">
                          {section.description}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {!owner && (
                        <button
                          type="button"
                          className={`${button} !min-h-9 !px-3.5 !text-xs`}
                          aria-label={`Edit ${section.title.toLowerCase()}`}
                          disabled={saving || loading}
                          onClick={() => {
                            setError("");
                            setNotice("");
                            setEditing(section.id);
                          }}
                        >
                          <Pencil className="size-3.5" />
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                  {section.id === "taxes" && data.taxIdentity && (
                    <div className="border-b border-slate-100 px-5 py-3 text-xs text-slate-600 sm:px-6">
                      <p>Invoice business details: {data.taxIdentity.legalName ?? "Business name missing — complete Invoice settings"}</p>
                      <p>Registration: {data.taxIdentity.registration ?? "Missing — complete Invoice settings"} · GSTIN: {data.taxIdentity.gstin ?? (data.taxIdentity.registration === "unregistered" ? "Does not apply" : "Missing — complete Invoice settings")}</p>
                    </div>
                  )}
                  <div
                    id={`finance-fields-${section.id}`}
                    className="grid min-w-0 gap-x-8 px-5 sm:grid-cols-2 sm:px-6"
                  >
                    {visible.map((key) => {
                      const source = propertyId
                        ? data.provenance[key]
                        : key in data.stored
                          ? "global"
                          : "unconfigured";
                      return (
                        <Fragment key={key}>
                          {section.id === "payouts" &&
                            (key === "payoutDelayDays" ||
                              key === "duesLimit") && (
                              <p className="col-span-full mt-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                                {key === "duesLimit"
                                  ? "Hotel dues"
                                  : "Payout rules"}
                              </p>
                            )}
                          <div
                            data-finance-field={key}
                            className="min-w-0 space-y-1 border-b border-slate-100 py-3.5 last:border-0"
                          >
                            <FieldHeadingWithInfo
                              fieldKey={key}
                              label={labels[key]}
                              headingClassName="text-sm font-normal text-slate-500"
                            />
                            {propertyId && (
                              <p
                                className={`text-xs ${source === "overridden" ? "text-amber-800" : "text-slate-500"}`}
                              >
                                {source === "overridden"
                                  ? "Hotel override"
                                  : source === "inherited"
                                    ? "Using global settings"
                                    : "Not configured"}
                              </p>
                            )}
                            <p className="break-words text-sm font-medium text-slate-900">
                              {displayValue(key, values[key])}
                            </p>
                            {!activeField(key, values as Policy) && (
                              <p className="text-xs text-amber-800">
                                Inactive — complete or remove this draft setting
                                before saving.
                              </p>
                            )}
                          </div>
                        </Fragment>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
          {editingSection && (
            <div
              className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
              onClick={(e) => {
                if (e.target === e.currentTarget) closeModal();
              }}
            >
              <div
                id="finance-edit-modal"
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-labelledby="finance-edit-modal-title"
                className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
                  <div className="flex items-start gap-3">
                    <span className="rounded-xl bg-[#0b2038] p-2.5 text-amber-300">
                      <editingSection.icon className="size-5" />
                    </span>
                    <div>
                      <h2
                        id="finance-edit-modal-title"
                        className="text-base font-semibold text-slate-900 sm:text-lg"
                      >
                        Edit {editingSection.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {editingSection.description}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Close ${editingSection.title.toLowerCase()}`}
                    disabled={saving}
                    onClick={closeModal}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/50 p-4 sm:p-6">
                  {error && (
                    <div
                      role="alert"
                      ref={errorRef}
                      tabIndex={-1}
                      className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"
                    >
                      <Info className="mt-0.5 size-4 shrink-0" />
                      {error}
                    </div>
                  )}

                  <fieldset
                    disabled={saving || loading}
                    className={`grid min-w-0 gap-4 ${editingSection.id === "taxes" ? "grid-cols-1" : "lg:grid-cols-2"}`}
                  >
                    {editingSection.fields
                      .filter(
                        (key) =>
                          (propertyId || !["hotelGstEnabled", "duesEnforcementEnabled", "paymentPolicyEnabled", "settlementChargesEnabled", "statutoryRules"].includes(key)) &&
                          (activeField(key, values as Policy) || !!fieldErrors[key]),
                      )
                      .map((key) => {
                        const independent = ["hotelGstEnabled", "taxTemplate", "statutoryRules", "duesEnforcementEnabled", "paymentPolicyEnabled", "settlementChargesEnabled"].includes(key);
                        const configured = key in draft;
                        const source = propertyId
                          ? data.provenance[key]
                          : key in data.stored
                            ? "global"
                            : "unconfigured";
                        const edited = changedFields.includes(key);
                        return (
                          <Fragment key={key}>
                            {editingSection.id === "payouts" &&
                              (key === "payoutDelayDays" ||
                                key === "duesLimit") && (
                                <p className="col-span-full mt-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                                  {key === "duesLimit"
                                    ? "Hotel dues"
                                    : "Payout rules"}
                                </p>
                              )}
                            <div
                              data-finance-modal-field={key}
                              className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4"
                            >
                              <div>
                                <FieldHeadingWithInfo
                                  fieldKey={key}
                                  label={labels[key]}
                                  headingClassName="text-sm font-semibold text-slate-900"
                                />
                                {propertyId && key !== "taxTemplate" && (
                                  <p
                                    className={`mt-1 text-xs ${source === "overridden" ? "text-amber-800" : "text-slate-500"}`}
                                  >
                                    {source === "overridden"
                                      ? "Hotel override"
                                      : source === "inherited"
                                        ? "Using global settings"
                                        : "Not configured"}
                                  </p>
                                )}
                              </div>
                              {key !== "taxTemplate" && <p className="break-words text-sm text-slate-500">
                                {editingSection.id === "taxes" ? "Current setup" : "Saved effective"}: {displayValue(key, data.values[key])}
                              </p>}
                              {!activeField(key, values as Policy) && (
                                <p className="text-xs text-amber-800">
                                  Inactive — complete or remove this draft setting
                                  before saving.
                                </p>
                              )}
                              {edited && key !== "taxTemplate" && (
                                <p className="text-xs leading-5 text-amber-800">
                                  Unsaved:{" "}
                                  {configured
                                    ? displayValue(key, draft[key])
                                    : propertyId
                                      ? independent ? "Remove hotel configuration" : `Use global default · ${displayValue(key, data.global[key])}`
                                      : "Remove configuration"}
                                </p>
                              )}
                              {hints[key] && (
                                <p className="text-xs leading-5 text-slate-500">
                                  {hints[key]}
                                </p>
                              )}
                              {configured ? (
                                <FieldEditor
                                  taxTemplate={propertyId ? data.global.taxTemplate : undefined}
                                  savedTaxVersion={data.stored.taxTemplate?.version}
                                  taxIdentity={data.taxIdentity}
                                  timezone={data.timezone}
                                  name={key}
                                  value={draft[key]}
                                  onChange={(v) => update(key, v)}
                                />
                              ) : (
                                <p className="text-xs leading-5 text-slate-500">
                                  {propertyId
                                    ? independent ? "Configure independently for this hotel." : `Global default: ${displayValue(key, data.global[key])}`
                                    : "Not configured yet. Choose Configure to enter a value."}
                                </p>
                              )}
                              {fieldErrors[key] && (
                                <p
                                  role="alert"
                                  className="text-xs leading-5 text-rose-800"
                                >
                                  {fieldErrors[key]}
                                </p>
                              )}
                              <button
                                type="button"
                                className={
                                  configured
                                    ? "min-h-9 text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-4 hover:text-slate-900 disabled:opacity-50"
                                    : `${button} !min-h-9 !px-3 !text-xs`
                                }
                                onClick={() => toggle(key)}
                              >
                                {configured
                                  ? propertyId
                                    ? independent ? "Remove hotel configuration" : "Return to global default"
                                    : "Remove configuration"
                                  : propertyId
                                    ? independent ? "Configure this hotel" : "Override this setting"
                                    : "Configure"}
                              </button>
                            </div>
                          </Fragment>
                        );
                      })}
                  </fieldset>

                  <p className="text-xs leading-5 text-slate-500">
                    {editingSection.id === "commission"
                      ? "Guest taxes are excluded. Direct reservations and walk-ins can use separate applicability settings."
                      : editingSection.id === "payments"
                        ? "When hotel enforcement is active, rate plans must use permitted hotel options and the configured hotel advance. Saved bookings retain their terms."
                        : editingSection.id === "taxes"
                          ? "Save your setup first. Turn on hotel GST after checking the tax categories on active room rates and paid add-ons. Existing bookings keep their saved taxes."
                          : editingSection.id === "settlement"
                            ? "Review the calculation base, booking sources and refund treatment for every charge. Save the settings after reviewing the examples."
                            : "Payouts remain manually prepared and confirmed. Dues enforcement activates independently per hotel and excludes older bookings."}{" "}
                    Changes remain a draft until saved.
                  </p>

                  {dirty && (
                    <div className="rounded-xl border border-amber-200 bg-white p-4">
                      <label className="block text-sm font-semibold text-slate-900">
                        Reason for this save
                        <textarea
                          className="mt-2 block min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
                          maxLength={500}
                          value={reason}
                          disabled={saving || loading}
                          onChange={(e) => setReason(e.target.value)}
                          placeholder="Briefly explain the agreement or change (3–500 characters)"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5 sm:px-6">
                  <p className="text-xs font-medium text-slate-600">
                    {dirty ? (
                      <span className="font-semibold text-amber-900">
                        {changedFields.length} {changedFields.length === 1 ? "setting" : "settings"} changed
                      </span>
                    ) : (
                      "No unsaved changes"
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={button}
                      disabled={saving || loading}
                      onClick={closeModal}
                    >
                      {dirty ? "Discard & close" : "Cancel"}
                    </button>
                    <button
                      type="button"
                      className={primary}
                      disabled={!dirty || saving || loading}
                      onClick={() => void save()}
                    >
                      {saving ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      {saving ? "Saving…" : "Save finance settings"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          <details className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <summary className={disclosure}>
              <span className="flex items-center gap-2">
                <Info className="size-4" />
                How these settings work
              </span>
              <ChevronDown className="size-4" />
            </summary>
            <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
              <p>
                Commission applies to eligible charges before guest taxes.
                Commission tax, statutory deductions and payment fees are
                reviewed separately in the payout workflow.
              </p>
              <p>
                Guest payment enforcement activates explicitly per hotel. Active
                rules restrict new marketplace bookings and use the configured hotel
                advance; saved bookings retain their terms.
              </p>
              <p>
                Settings stay unconfigured unless explicitly saved. Inactive
                dependent values are retained and have no effect until their
                controlling option is enabled.
              </p>
              {inactiveStored.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-xs font-semibold">
                    Stored inactive settings · {inactiveStored.length}
                  </summary>
                  <div className="mt-2 space-y-2 text-xs">
                    {inactiveStored.map((key) => (
                      <p key={key}>
                        {labels[key]}: {displayValue(key, values[key])} ·
                        Inactive
                      </p>
                    ))}
                  </div>
                </details>
              )}
              <p className="text-xs">
                Limits: money ₹0–₹1 crore; whole days 0–365; commission 0–100%;
                percentage advance 1–100%; fixed advance at least ₹0.01. Money
                and percentages support two decimal places.
              </p>
              <p className="text-xs text-slate-500">
                Saved revision {data.revision} · Global revision{" "}
                {data.globalRevision}
              </p>
            </div>
          </details>
          {!owner && (
            <details
              className="rounded-xl border border-slate-200 bg-white px-5 py-4"
              onToggle={(e) => {
                if (e.currentTarget.open && !history && !historyLoading)
                  void readHistory();
              }}
            >
              <summary className={disclosure}>
                <span className="flex items-center gap-2">
                  <HistoryIcon className="size-4" />
                  Change history
                </span>
                <ChevronDown className="size-4" />
              </summary>
              <div className="mt-4 space-y-3">
                {historyLoading && (
                  <p className="text-sm text-slate-500">
                    Loading change history…
                  </p>
                )}
                {historyError && (
                  <p role="alert" className="text-sm text-rose-800">
                    {historyError}
                  </p>
                )}
                {historyError && (
                  <button
                    className={button}
                    disabled={historyLoading}
                    onClick={() => void readHistory()}
                  >
                    Retry history
                  </button>
                )}
                {history && !history.events.length && (
                  <p className="text-sm text-slate-500">
                    No saved changes yet.
                  </p>
                )}
                {history?.events.map((event) => (
                  <details
                    className="rounded-xl border border-slate-200 p-4"
                    key={event.revision}
                  >
                    <summary className={disclosure}>
                      <span className="min-w-0 break-words">
                        Revision {event.revision} · {event.actorName}
                        <span className="mt-1 block text-xs font-normal text-slate-500">
                          {event.createdAt
                            ? new Date(event.createdAt).toLocaleString(
                                "en-IN",
                                { timeZone: "Asia/Kolkata" },
                              )
                            : "Time pending"}
                        </span>
                      </span>
                      <ChevronDown className="size-4 shrink-0" />
                    </summary>
                    <p className="my-3 break-words text-sm text-slate-700">
                      {event.reason}
                    </p>
                    <ul className="space-y-2 text-sm text-slate-600">
                      {fieldNames
                        .filter(
                          (k) =>
                            canonical(event.before[k] ?? null) !==
                            canonical(event.after[k] ?? null),
                        )
                        .map((k) => (
                          <li key={k}>
                            <strong className="font-medium">
                              {labels[k]}:
                            </strong>{" "}
                            {displayValue(k, event.before[k])}{" "}
                            <ArrowRight className="mx-1 inline size-3" />{" "}
                            {displayValue(k, event.after[k])}
                            {propertyId && !(k in event.after)
                              ? " (override removed; inherits global)"
                              : ""}
                          </li>
                        ))}
                    </ul>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-xs text-slate-500">
                        Audit details
                      </summary>
                      <p className="mt-2 break-all text-xs text-slate-500">
                        {event.scope === "global"
                          ? "Global defaults"
                          : `Hotel ${event.propertyId}`}{" "}
                        · Actor {event.actorId} · Global revision{" "}
                        {event.globalRevision}
                      </p>
                    </details>
                  </details>
                ))}
                {history?.nextCursor && (
                  <button
                    className={button}
                    disabled={historyLoading}
                    onClick={() => void readHistory(history.nextCursor!)}
                  >
                    Load older changes
                  </button>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
