"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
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
import type { previewFinance } from "@/lib/finance-settings/service";
import { calculateSettlementCharges, roundedRatio } from "@/lib/finance-settings/calculations";
import { BookingGstEditor, BookingGstSummary, sellerLabels } from "./booking-gst";
import { PricePreview } from "./tax-rule-editor";
import {
  applicabilityMode,
  canonical,
  fieldNames,
  fields,
  isBooleanField,
  policyErrors,
  resolvePolicy,
  type Field,
  type Policy,
  type Workspace,
} from "@/lib/finance-settings/domain";
import {
  activeField,
  displayValue,
  choices,
  FieldEditor,
  initialValue,
  labels,
} from "./fields";
import { SummaryApplicability } from "./applicability";

const button =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} !border-[#0b2038] !bg-[#0b2038] !text-white hover:!bg-[#173550]`;
const disclosure =
  "flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-600 [&::-webkit-details-marker]:hidden";
const sectionIconBox = "border-[#061224] bg-[#061224] text-[#c89b3c]";
const ownerSectionIconBox = "border-[#eee4ce] bg-[#f8f1e1] text-[#795819]";
const sections = [
  {
    id: "commission",
    title: "Commission",
    description: "What Helpkey earns and which bookings it applies to.",
    icon: Percent,
    fields: [
      "commissionEnabled",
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
  { id: "taxes", title: "Taxes", description: "Set up GST for rooms and paid add-ons.", icon: ShieldCheck, fields: ["globalGstEnabled", "globalGstRules", "taxTemplate", "hotelGstEnabled", "sellerTaxIdentity"] },
  { id: "settlement", title: "Settlement charges", description: "Set up deductions from hotel settlements, including TCS and TDS.", icon: Percent, fields: ["settlementCharges", "settlementChargesEnabled", "statutoryRules"] },
] satisfies {
  id: string;
  title: string;
  description: string;
  icon: typeof Wallet;
  fields: Field[];
}[];
function fieldInScope(key: Field, propertyId: string | null, owner: boolean) {
  if (key === "globalGstRules" || key === "globalGstEnabled") return !propertyId;
  if (key === "sellerTaxIdentity") return Boolean(propertyId) && !owner;
  if (
    owner &&
    [
      "commissionEnabled",
      "paymentPolicyEnabled",
      "duesEnforcementEnabled",
      "settlementChargesEnabled",
    ].includes(key)
  ) {
    return false;
  }
  return Boolean(propertyId) || !["hotelGstEnabled", "duesEnforcementEnabled", "paymentPolicyEnabled"].includes(key);
}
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
const fieldExamples: Partial<Record<Field, string>> = {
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
    "Example: Turn off if guests who walk into reception without booking online owe 0% commission.",
  guestPaymentOptions:
    "Example: Select 'Full online payment' and 'Partial advance' to stop offering pay-at-hotel on Helpkey.",
  advance:
    "Example: Set 25% so a ₹4,000 booking collects ₹1,000 online at booking and ₹3,000 at check-in.",
  paymentPolicyEnabled:
    "Example: Turn on to enforce this hotel's allowed payment options on new Helpkey bookings.",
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
    "Example: Turn on to actively pause pay-at-hotel bookings when this hotel exceeds its dues limit.",
  statutoryRules:
    "Choose which TCS and TDS deductions need manual review. Unconfigured treatments go to manual review.",
  taxTemplate:
    "Enter your accountant-approved room and add-on tax rates. Check an example before saving. Version history is automatic.",
  hotelGstEnabled:
    "Example: Turn on once GST details and template are verified so new bookings apply hotel GST.",
  settlementCharges:
    "Example: Configure gateway fee (e.g. 2% of online collections) or commission GST deducted during settlement.",
  settlementChargesEnabled:
    "Example: Turn on so settlement charge deductions are calculated on new bookings for this hotel.",
};
const ownerFieldExamples: Partial<Record<Field, string>> = {
  commissionEnabled:
    "Shows whether Helpkey commission is active for new bookings at your hotel.",
  commissionBasisPoints:
    "Example: At 10%, a ₹2,000 eligible room charge results in ₹200 commission.",
  commissionBasis:
    "Example: Room ₹2,000 + Breakfast ₹400 + Tax ₹288. With 'Room charges only', commission applies only to ₹2,000.",
  eligibleExtraCategories:
    "Only these selected add-on categories are included alongside room charges when calculating commission.",
  marketplaceCommission:
    "Applies to guests who book your property through the Helpkey marketplace.",
  directCommission:
    "Applies only to reservations your team creates manually in the Helpkey console.",
  walkInCommission:
    "Applies to guests who walk into reception without booking online.",
  guestPaymentOptions:
    "Payment methods guests can choose from when booking your hotel on Helpkey.",
  advance:
    "Example: With a 25% advance, a ₹4,000 booking collects ₹1,000 online at booking and ₹3,000 at check-in.",
  paymentPolicyEnabled:
    "When active, new Helpkey marketplace bookings must follow the permitted payment options and advance above.",
  payoutDelayDays:
    "Example: With 2 days, a guest checking out on 10 Nov becomes eligible for payout on 12 Nov.",
  payoutCycle:
    "How often Helpkey groups your eligible bookings into payout batches.",
  payoutWeekday:
    "The day of the week when weekly payout batches are prepared.",
  minimumPayoutPaise:
    "Example: With ₹500, a ₹300 balance waits and combines with future bookings until it reaches ₹500.",
  duesLimit:
    "Maximum unpaid commission dues allowed from pay-at-hotel bookings before restrictions apply.",
  duesWarningPaise:
    "The unpaid dues threshold at which Helpkey alerts your hotel before restrictions take effect.",
  duesGraceDays:
    "Days allowed after crossing the dues limit to settle dues before pay-at-hotel restrictions apply.",
  duesEnforcementEnabled:
    "When active, pay-at-hotel bookings are paused if unpaid dues exceed the limit beyond the grace period.",
  statutoryRules:
    "Indicates how TCS and TDS statutory deductions are handled during settlement.",
  settlementCharges:
    "Deductions applied during hotel settlement, such as commission GST, payment gateway fees, or adjustments.",
  settlementChargesEnabled:
    "Shows whether configured settlement charge deductions are calculated on new bookings.",
};

function FieldHeadingWithInfo({
  fieldKey,
  label,
  headingClassName,
  owner = false,
}: {
  fieldKey: Field;
  label: string;
  headingClassName: string;
  owner?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const example = (owner ? ownerFieldExamples[fieldKey] : undefined) ?? fieldExamples[fieldKey];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <h4 className={headingClassName}>{label}</h4>
        {example && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Example for ${label}`}
            onClick={() => setOpen((v) => !v)}
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] ${
              open
                ? "border-[#c89b3c] bg-[#fbf5e8] text-[#805b18]"
                : "border-slate-200 bg-white text-slate-400 hover:border-[#c89b3c] hover:text-[#061224]"
            }`}
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {open && example && (
        <p className="max-w-xl rounded-lg border border-[#e9ddc1] bg-[#fbf5e8] px-3 py-2 text-xs leading-5 text-[#061224]">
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
  const [reasonError, setReasonError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<History>();
  const [editing, setEditing] = useState<string | null>(null);
  const [sellerTreatment, setSellerTreatment] = useState<keyof NonNullable<Policy["globalGstRules"]> | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [checkingExample, setCheckingExample] = useState(false);
  const [exampleAmount, setExampleAmount] = useState("2000");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewFinance>>>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const modalBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing !== "taxes" || !modalBody.current) return;
    modalBody.current.scrollTo({ top: 0, behavior: "instant" });
    if (reviewing || checkingExample)
      modalBody.current.querySelector<HTMLElement>("[data-gst-step]")?.focus({ preventScroll: true });
  }, [editing, reviewing, checkingExample]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const historyLock = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<Field, string>>
  >({});
  const errorRef = useRef<HTMLDivElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const pending = useRef<{ body: string; id: string } | null>(null);
  const saveLock = useRef(false);
  const quickLock = useRef(false);
  const [quickSaving, setQuickSaving] = useState<Field | null>(null);
  const dirty = !owner && !!data && canonical(draft) !== canonical(data.stored);
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
  const dirtyRef = useRef(false);
  const modalReturnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const load = useCallback(
    async (afterSave = false, silent = false) => {
      if (!silent) setLoading(true);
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
        if (!silent) setLoading(false);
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
  function validateTaxDraft() {
    const errors: Partial<Record<Field, string>> = {};
    for (const key of ["globalGstRules", "taxTemplate", "sellerTaxIdentity"] as const) {
      if (!(key in draft)) continue;
      const parsed = fields[key].safeParse(draft[key]);
      if (parsed.success) continue;
      const issue = parsed.error.issues[0];
      const categoryIndex = issue.path.indexOf("categories");
      const rangeIndex = issue.path.indexOf("bands");
      const category = issue.path[categoryIndex + 1];
      const range = issue.path[rangeIndex + 1];
      const location = [
        categoryIndex >= 0 && typeof category === "number" ? `Tax category ${category + 1}` : null,
        rangeIndex >= 0 && typeof range === "number" ? `price range ${range + 1}` : null,
      ].filter(Boolean).join(", ");
      errors[key] = location ? `${location} · ${issue.message}` : issue.message;
    }
    if (draft.globalGstEnabled === true && !Object.keys((draft as Policy).globalGstRules ?? {}).length)
      errors.globalGstEnabled = "Add a seller rule before turning on global GST.";
    if (draft.hotelGstEnabled === true && !draft.taxTemplate)
      errors.hotelGstEnabled = "Add a room GST rate and its approval reference before using a hotel-specific rule.";
    setFieldErrors(errors);
    const first = Object.values(errors)[0];
    if (first) setError(first);
    return !first;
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
      setReviewing(false);
      setCheckingExample(false);
      setEditing(
        sections.find((section) => section.fields.some((key) => errors[key]))
          ?.id ?? null,
      );
      setError("Review the highlighted settings.");
      return;
    }
    const combined = propertyId ? resolvePolicy(data.global, draft as Policy).effective : draft as Policy;
    const invalid = policyErrors(combined);
    if (invalid.length) {
      const dependent: Partial<Record<Field, string>> = {};
      if (combined.hotelGstEnabled && !combined.taxTemplate) dependent.hotelGstEnabled = "Add and approve a room GST rate before using a hotel-specific rule.";
      if (combined.globalGstEnabled && !Object.keys(combined.globalGstRules ?? {}).length) dependent.globalGstEnabled = "Add at least one seller rule before turning on global GST.";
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
      if (editing === "taxes") {
        setReasonError(true);
        reasonRef.current?.focus();
      }
      else setError("Enter a reason between 3 and 500 characters.");
      return;
    }
    const body = JSON.stringify({
      changes: draft,
      remove: fieldNames.filter((k) => k in data.stored && !(k in draft)),
      expectedRevision: data.revision,
      expectedGlobalRevision: data.globalRevision,
      publishImmediately: editing === "taxes",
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
          timeoutMs: 20000,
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
    ? owner || !dirty
      ? data.values
      : propertyId ? { ...data.values, ...draft } : draft
    : {};
  function update(key: Field, value: unknown) {
    setDraft((previous) => {
      const next = { ...previous };
      if (value === undefined) delete next[key];
      else next[key] = value;
      return next;
    });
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
  async function quickToggle(key: Field, next: boolean | undefined) {
    if (!data || owner || quickLock.current || saveLock.current) return;
    if (dirty) {
      setNotice("");
      setError(
        "Save or discard your current changes before using the quick switch.",
      );
      return;
    }
    const nextStored: Policy = { ...data.stored };
    if (next === undefined) {
      if (!(key in nextStored)) return;
      delete nextStored[key];
    } else {
      if (nextStored[key] === next) return;
      Object.assign(nextStored, { [key]: next });
    }
    const combined = propertyId
      ? resolvePolicy(data.global, nextStored).effective
      : nextStored;
    const invalid = policyErrors(combined);
    if (invalid.length) {
      setNotice("");
      setError(invalid.join(" "));
      return;
    }
    const action =
      next === undefined
        ? "returned to the global default"
        : next
          ? "turned on"
          : "turned off";
    const body = {
      changes: nextStored,
      remove: fieldNames.filter((k) => k in data.stored && !(k in nextStored)),
      expectedRevision: data.revision,
      expectedGlobalRevision: data.globalRevision,
      reason: `Finance overview quick update: ${labels[key]} ${action}.`,
    };
    quickLock.current = true;
    setQuickSaving(key);
    setError("");
    setNotice("");
    try {
      const result = await apiFetch<{ revision: number; changed: boolean }>(
        url,
        {
          method: "PATCH",
          timeoutMs: 20000,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, requestId: crypto.randomUUID() }),
        },
      );
      const stored = nextStored;
      const global = propertyId ? data.global : stored;
      setData({
        ...data,
        ...resolvePolicy(global, propertyId ? stored : {}),
        stored,
        global,
        revision: result.revision,
        globalRevision: propertyId ? data.globalRevision : result.revision,
      });
      setDraft(stored);
      setNotice(
        result.changed
          ? `${labels[key]} updated.`
          : "No changes were needed.",
      );
      await load(true, true);
      if (history) await readHistory();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The quick update failed. Refresh and try again.",
      );
    } finally {
      quickLock.current = false;
      setQuickSaving(null);
    }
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
    setReasonError(false);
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
  const guided = editing === "commission" || editing === "taxes" || editing === "settlement";
  const parsedExample = /^\d{1,7}(\.\d{1,2})?$/.test(exampleAmount) ? Math.round(Number(exampleAmount) * 100) : null;
  const examplePolicy = values as Policy;
  const taxExample = propertyId
    ? draft.hotelGstEnabled === true ? (draft as Policy).taxTemplate : undefined
    : sellerTreatment ? (draft as Policy).globalGstRules?.[sellerTreatment] : undefined;
  const hasExample = editing !== "taxes" || Boolean(taxExample);
  const exampleCommission = parsedExample === null || !Number.isInteger(examplePolicy.commissionBasisPoints)
    ? null : examplePolicy.commissionEnabled === false || examplePolicy.marketplaceCommission === false
      ? 0 : roundedRatio(parsedExample, examplePolicy.commissionBasisPoints!);
  const exampleCharges = fields.settlementCharges.safeParse(examplePolicy.settlementCharges);
  const chargeExample = editing === "settlement" && checkingExample && exampleCharges.success && parsedExample !== null
    ? calculateSettlementCharges(exampleCharges.data, {
        source: "marketplace", commission: exampleCommission, eligible_pre_tax: parsedExample,
        online_collections: parsedExample, refundedOnlinePaise: 0,
      }) : null;
  async function checkPreview(afterHotelId?: string) {
    if (!guided || previewLoading) return;
    setPreviewLoading(true);
    setPreviewError("");
    try {
      const result = await apiFetch<Awaited<ReturnType<typeof previewFinance>>>(url, {
        method: "POST",
        timeoutMs: 10000,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: draft, section: editing, afterHotelId }),
      });
      setPreview(previous => afterHotelId && previous
        ? { ...result, hotels: [...previous.hotels, ...result.hotels] } : result);
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "The hotel preview could not load.");
    } finally {
      setPreviewLoading(false);
    }
  }

  const saveReasonField = dirty && (
    <div className="rounded-xl border border-amber-200 bg-white p-4">
      <label className="block text-sm font-semibold text-slate-900">
        Reason for this save
        <textarea
          ref={reasonRef}
          required
          minLength={3}
          className="mt-2 block min-h-20 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-100"
          maxLength={500}
          aria-invalid={reasonError || undefined}
          aria-describedby={reasonError ? "gst-publish-reason-error" : undefined}
          value={reason}
          disabled={saving || loading}
          onChange={(e) => { setReason(e.target.value); setReasonError(false); }}
          placeholder="Briefly explain the agreement or change (3–500 characters)"
        />
      </label>
      {reasonError && <p id="gst-publish-reason-error" role="alert" className="mt-2 text-sm text-rose-800">Enter a reason between 3 and 500 characters.</p>}
    </div>
  );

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
      className={
        propertyId
          ? "min-w-0 space-y-5 text-[#061224]"
          : "mx-auto min-w-0 max-w-7xl space-y-6 p-4 text-slate-900 sm:p-6 lg:p-8"
      }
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
      ) : owner ? null : (
        <>
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">
                Commercial terms
              </p>
              <h2 className="text-3xl font-semibold tracking-tight">
                Finance Settings
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                {propertyId
                  ? "Set this hotel’s terms. Settings without an override follow the global defaults."
                  : "Set the default terms hotels inherit, unless they have their own agreement."}
              </p>
            </div>
            {data && (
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
              Review and publish commercial changes when ready. Published terms apply to new bookings.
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <span className="flex items-start gap-2">
            <Info className="mt-0.5 size-4 shrink-0" />
            {error}
          </span>
          {!loading && !data && (
            <button className={button} onClick={() => void load()}>
              Retry
            </button>
          )}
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
      {!loading && !data && !error && (
        <button className={button} onClick={() => void load()}>
          Retry
        </button>
      )}
      {data && (
        <>
          <div inert={Boolean(editingSection)} aria-hidden={editingSection ? true : undefined} className="space-y-4">
          {propertyId && !owner && (
            <p className="text-xs leading-5 text-slate-500">
              Inherited values follow future global updates. Hotel overrides
              stay fixed until removed. Existing bookings keep their saved
              agreements.
            </p>
          )}
          <div className="space-y-4">
            {(owner ? [sections[0], sections[1], sections[3], sections[2], sections[4]] : sections).map((section) => {
              if (section.id === "taxes") return <BookingGstSummary key={section.id} data={data} owner={owner} busy={saving || loading} onEdit={treatment => {
                setError("");
                setNotice("");
                setReviewing(false);
                setCheckingExample(false);
                setPreview(undefined);
                setPreviewError("");
                setSellerTreatment(treatment);
                setEditing("taxes");
              }} />;
              const Icon = section.icon;
              const terms = section.id === "commission" || section.id === "settlement"
                ? data.commercialTerms?.[section.id] : undefined;
              const commissionDisabledForOwner =
                owner && section.id === "commission" && data.effective.commissionEnabled === false;
              const visible = commissionDisabledForOwner
                ? ([] as Field[])
                : section.fields.filter((key) => {
                    if (!fieldInScope(key, propertyId, owner)) return false;
                    if (!activeField(key, values as Policy) && !fieldErrors[key]) return false;
                    if (!owner) return true;
                    if (
                      key === "marketplaceCommission" ||
                      key === "directCommission" ||
                      key === "walkInCommission"
                    ) {
                      return data.effective[key] === true;
                    }
                    if (key === "duesLimit" || key === "duesGraceDays") {
                      return data.effective.duesEnforcementEnabled === true;
                    }
                    if (key === "duesWarningPaise") return false;
                    if (key === "statutoryRules") {
                      return data.effective.statutoryRules !== undefined;
                    }
                    return true;
                  });
              const firstOwnerChannelField = owner && section.id === "commission"
                ? visible.find((k) => k === "marketplaceCommission" || k === "directCommission" || k === "walkInCommission")
                : undefined;
              return (
                <article
                  className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs"
                  key={section.id}
                  aria-labelledby={`finance-section-${section.id}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
                    <div className="flex items-start gap-3.5">
                      <span className={`rounded-xl border p-2.5 ${owner ? ownerSectionIconBox : sectionIconBox}`}>
                        <Icon className="size-5" aria-hidden="true" />
                      </span>
                      <div>
                        <h3
                          id={`finance-section-${section.id}`}
                          className="scroll-mt-24 text-lg font-bold tracking-[-0.015em] text-[#061224]"
                          tabIndex={owner ? -1 : undefined}
                        >
                          {section.title}
                        </h3>
                        <p className="mt-0.5 max-w-lg text-[13px] leading-5 text-slate-500">
                          {section.description}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {owner && propertyId && terms?.source === "hotel" && (
                        <p className="rounded-lg border border-[#e9ddc1] bg-[#fbf5e8] px-2.5 py-1 text-xs font-semibold text-[#805b18]">
                          Hotel-specific terms
                        </p>
                      )}
                      {!owner && (
                        <button
                          type="button"
                          className={`${button} !min-h-9 !px-3.5 !text-xs`}
                          aria-label={`Edit ${section.title.toLowerCase()}`}
                          aria-expanded={editing === section.id}
                          aria-controls={editing === section.id ? "finance-edit-modal" : undefined}
                          disabled={saving || loading}
                          onClick={() => {
                            setError("");
                            setNotice("");
                            setReviewing(false);
                            setCheckingExample(false);
                            setPreview(undefined);
                            setPreviewError("");
                            setEditing(section.id);
                          }}
                        >
                          <Pencil className="size-3.5" />
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                  <div
                    id={`finance-fields-${section.id}`}
                    className="divide-y divide-slate-100"
                  >
                    {visible.map((key) => {
                      const source = propertyId
                        ? data.provenance[key]
                        : key in data.stored
                          ? "global"
                          : "unconfigured";
                      const rawValue = owner
                        ? data.effective[key] ?? values[key]
                        : values[key];
                      const settlementRules =
                        owner && key === "settlementCharges" && rawValue && typeof rawValue === "object"
                          ? (rawValue as NonNullable<Policy["settlementCharges"]>)
                          : null;
                      return (
                        <Fragment key={key}>
                          {((section.id === "payouts" && (key === "payoutDelayDays" || key === "duesLimit")) ||
                            (owner && section.id === "commission" && key === firstOwnerChannelField)) && (
                              <div className="bg-slate-50/80 px-5 py-2 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 sm:px-6">
                                {key === firstOwnerChannelField ? "By booking channel"
                                  : key === "duesLimit" ? "Hotel dues" : "Payout rules"}
                              </div>
                            )}
                          <div
                            data-finance-field={key}
                            className={owner
                              ? `grid min-w-0 gap-2 px-5 py-3 sm:px-6 ${settlementRules ? "" : "sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:items-start sm:gap-5"}`
                              : `flex min-w-0 flex-col gap-2 px-5 py-4 sm:px-6 ${settlementRules ? "" : "sm:flex-row sm:items-center sm:justify-between sm:gap-6"}`}
                          >
                            <div className="min-w-0 space-y-1">
                              <FieldHeadingWithInfo
                                fieldKey={key}
                                label={labels[key]}
                                headingClassName={owner ? "text-sm font-medium text-slate-700" : "text-sm font-semibold text-[#061224]"}
                                owner={owner}
                              />
                              {propertyId && (!owner ? (
                                <div>
                                  {source === "overridden" ? (
                                    <span className="inline-flex items-center rounded-md border border-[#e9ddc1] bg-[#fbf5e8] px-2 py-0.5 text-[11px] font-semibold text-[#805b18]">
                                      Hotel override
                                    </span>
                                  ) : (
                                    <p className="text-xs text-slate-500">
                                      {source === "inherited" ? "Using global settings" : "Not configured"}
                                    </p>
                                  )}
                                </div>
                              ) : source === "overridden" ? (
                                <div>
                                  <span className="inline-flex items-center rounded-md border border-[#e9ddc1] bg-[#fbf5e8] px-2 py-0.5 text-[11px] font-semibold text-[#805b18]">
                                    Hotel-specific term
                                  </span>
                                </div>
                              ) : null)}
                              {!activeField(key, values as Policy) && (
                                <p className="text-xs text-amber-800">
                                  Inactive — complete or remove this draft setting
                                  before saving.
                                </p>
                              )}
                            </div>

                            <div className={settlementRules ? "pt-1" : owner ? "min-w-0" : "shrink-0 sm:text-right"}>
                              {isBooleanField(key) ? (
                                <SummaryApplicability
                                  label={labels[key]}
                                  value={rawValue}
                                  editable={!owner}
                                  saving={quickSaving === key}
                                  busy={quickSaving !== null}
                                  overridden={
                                    Boolean(propertyId) &&
                                    source === "overridden" &&
                                    applicabilityMode(key, propertyId) ===
                                      "inherit"
                                  }
                                  onToggle={(next) => void quickToggle(key, next)}
                                  onUseGlobal={() =>
                                    void quickToggle(key, undefined)
                                  }
                                />
                              ) : owner && key === "guestPaymentOptions" && Array.isArray(rawValue) && rawValue.length ? (
                                <ul className="flex flex-wrap gap-2">
                                  {rawValue.map((option: string) => (
                                    <li key={option} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                                      {choices.guestPaymentOptions?.[option] ?? option}
                                    </li>
                                  ))}
                                </ul>
                              ) : settlementRules ? (
                                (() => {
                                  const activeRules = Object.entries(settlementRules).filter(
                                    ([, rule]) => rule.calculation.type !== "not_applicable",
                                  );
                                  if (activeRules.length === 0) {
                                    return (
                                      <p className="text-sm text-slate-500">
                                        No settlement deductions apply.
                                      </p>
                                    );
                                  }
                                  return (
                                    <ul className="grid gap-2.5 sm:grid-cols-2">
                                      {activeRules.map(([ruleKey, rule]) => {
                                        const ruleLabel =
                                          ruleKey === "commissionTax"
                                            ? "Commission tax"
                                            : ruleKey === "gatewayFees"
                                              ? "Gateway fees"
                                              : "Other adjustments";
                                        const c = rule.calculation;
                                        const baseLabels = {
                                          commission: "calculated commission",
                                          eligible_pre_tax: "eligible hotel charges before tax",
                                          online_collections: "verified online collections",
                                        };
                                        const summary =
                                          c.type === "not_applicable"
                                            ? "Does not apply"
                                            : c.type === "manual_review"
                                              ? "Needs Helpkey review"
                                              : c.type === "fixed"
                                                ? `₹${c.amountPaise / 100} per booking`
                                                : `${c.basisPoints / 100}% of ${baseLabels[c.base]}`;
                                        return (
                                          <li
                                            key={ruleKey}
                                            className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5"
                                          >
                                            <p className="text-xs font-semibold text-[#061224]">{ruleLabel}</p>
                                            <p className="mt-0.5 text-xs text-slate-600">{summary}</p>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  );
                                })()
                              ) : (
                                <p
                                  className={`break-words text-sm tabular-nums ${
                                    rawValue === undefined
                                      ? "font-normal text-slate-400"
                                      : owner ? "font-medium text-slate-700" : "font-semibold text-[#061224]"
                                  }`}
                                >
                                  {displayValue(key, rawValue)}
                                </p>
                              )}
                            </div>
                          </div>
                        </Fragment>
                      );
                    })}
                    {commissionDisabledForOwner && (
                      <p className="px-5 py-3.5 text-xs leading-5 text-slate-500 sm:px-6">
                        Commission is turned off for this hotel, so marketplace, direct reservation, and walk-in commission rates do not apply.
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          </div>
          {editingSection && (
            <div
              className={`fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4 ${editingSection.id === "taxes" ? "lg:px-8 xl:px-12" : ""}`}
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
                className={`flex max-h-[92vh] w-full min-w-0 flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl ${editingSection.id === "taxes" ? "" : "max-w-3xl"}`}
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
                        {editing === "taxes" && !propertyId ? sellerTreatment ? sellerLabels[sellerTreatment] : "Global GST rollout" : `Edit ${editingSection.title}`}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {editing === "taxes"
                          ? propertyId ? "Choose which rule this hotel uses for new bookings." : sellerTreatment ? "Set the approved GST for this registration group." : "Choose whether approved hotels can use global GST rules."
                          : editingSection.description}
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

                <div ref={modalBody}
                  className={`min-h-0 flex-1 space-y-5 scroll-pb-6 overflow-y-auto bg-slate-50/70 p-4 sm:p-6 ${editing === "taxes" ? "lg:p-8" : ""}`}
>
                  {guided && <p data-gst-step tabIndex={editing === "taxes" ? -1 : undefined} className="text-xs font-semibold text-slate-600" aria-live="polite">
                    {reviewing ? `${hasExample ? "3 of 3" : "2 of 2"} · Review and publish`
                      : checkingExample ? "2 of 3 · Check an example"
                        : `1 of ${hasExample ? 3 : 2} · ${editing === "taxes" ? "Edit settings" : "Set the rule"}`}
                  </p>}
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

                  {editing === "taxes" && reviewing && saveReasonField}
                  {reviewing && (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                      <h3 className="text-sm font-semibold text-slate-900">Review your changes</h3>
                      <p className="text-xs text-slate-600">{propertyId ? "These settings apply to this hotel." : "Enabled finance rules apply to all approved partner hotels."}</p>
                      {changedFields.filter((key) => (editingSection.fields as readonly Field[]).includes(key)).map((key) => (
                        <div key={key} className="border-t border-slate-100 pt-3 text-sm">
                          <p className="font-medium text-slate-900">{labels[key]}</p>
                          <p className="mt-1 text-slate-500">Before: {displayValue(key, data.stored[key])}</p>
                          <p className="mt-1 text-slate-700">After: {displayValue(key, draft[key])}</p>
                        </div>
                      ))}
                      <div className="border-t border-slate-100 pt-3">
                        <h4 className="text-sm font-medium">Check a hotel rate</h4>
                        <p className="mb-2 text-xs text-slate-500">Compare one active room rate per hotel using the proposed settings.</p>
                        {preview?.hotels.map(item => {
                          const money = (amount: number | null) => amount === null ? "Needs review" : `₹${(amount / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
                          return <div key={item.hotelId} className="border-b border-slate-100 py-2 text-sm">
                            <strong>{item.hotel}</strong>{item.rate ? ` · ${item.rate}` : ""}
                            {item.gstImpact && <p className="mt-1 text-xs font-medium text-slate-600">
                              {item.gstImpact.source === "global"
                                ? item.gstImpact.changed ? "Global GST rule changes" : "Uses global GST rule"
                                : item.gstImpact.source === "hotel" ? "Hotel override"
                                  : item.gstImpact.changed ? "Returns to current booking taxes" : "Keeps current booking taxes"}
                            </p>}
                            {item.blocker ? <p className="text-amber-800">{item.blocker}</p>
                              : item.before !== null || item.after !== null
                                ? <p className="text-slate-600">{money(item.before)} → {money(item.after)}</p>
                                : <p className="text-slate-500">No active room price to compare</p>}
                            {item.gstImpact?.review && <p className="mt-1 text-amber-800">Needs review · {item.gstImpact.review}</p>}
                          </div>;
                        })}
                        {preview && !preview.hotels.length && <p className="py-2 text-sm text-slate-600">No matching hotels on this page.</p>}
                        {previewError && <p role="status" className="py-2 text-sm text-rose-700">{previewError}</p>}
                        {(!preview || preview.next) && <button type="button" className={button} disabled={previewLoading || saving}
                          onClick={() => void checkPreview(preview?.next ?? undefined)}>
                          {previewLoading ? "Checking…" : preview ? "Check more hotels" : "Check hotel rates"}
                        </button>}
                      </div>
                    </div>
                  )}
                  {guided && checkingExample && !reviewing && (
                    <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                      {editing === "taxes" ? (
                        taxExample && <PricePreview rule={taxExample} />
                      ) : <>
                        <label className="block text-sm font-medium">Example marketplace room price before tax (₹)
                          <input className="mt-2 block w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2"
                            inputMode="decimal" value={exampleAmount} onChange={event => setExampleAmount(event.target.value)} />
                        </label>
                        {editing === "commission" && <p aria-live="polite" className="text-sm">
                          {exampleCommission === null ? "Enter a room price and a commission percentage." : `Commission on this room is ₹${(exampleCommission / 100).toLocaleString("en-IN")}.`}
                        </p>}
                        {editing === "settlement" && <div className="space-y-2 text-sm" aria-live="polite">
                          <p>Assumes the guest pays the full amount online.</p>
                          {chargeExample ? Object.entries(chargeExample).map(([key, result]) => (
                            <p key={key}>{key === "commissionTax" ? "Commission tax" : key === "gatewayFees" ? "Gateway fees" : "Other adjustments"} · {
                              result.amountPaise === undefined ? result.status === "unknown" ? "Needs review" : "Does not apply"
                                : `₹${(result.amountPaise / 100).toLocaleString("en-IN")}`
                            }</p>
                          )) : <p>Enter a room price and configure settlement charges to see the amounts.</p>}
                        </div>}
                      </>}
                    </div>
                  )}
                  <fieldset
                    hidden={reviewing || checkingExample}
                    style={reviewing || checkingExample ? { display: "none" } : undefined}
                    disabled={saving || loading}
                    className={`grid min-w-0 gap-4 ${editingSection.id === "taxes" ? "grid-cols-1" : "lg:grid-cols-2"}`}
                  >
                    {editing === "taxes" ? <BookingGstEditor data={data} draft={draft as Policy} treatment={sellerTreatment} fieldErrors={fieldErrors} update={update} /> : editingSection.fields
                      .filter(
                        (key) =>
                          fieldInScope(key, propertyId, owner) &&
                          (activeField(key, values as Policy) || !!fieldErrors[key]),
                      )
                      .map((key) => {
                        const independent = ["taxTemplate", "sellerTaxIdentity", "duesEnforcementEnabled", "paymentPolicyEnabled"].includes(key);
                        const inheritMode = applicabilityMode(key, propertyId) === "inherit";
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
                              {inheritMode || configured ? (
                                <FieldEditor
                                  name={key}
                                  value={draft[key]}
                                  propertyId={propertyId}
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
                              {!inheritMode && (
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
                              )}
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
                            ? "Published GST rules apply to new bookings. Existing bookings keep their saved taxes."
                          : editingSection.id === "settlement"
                            ? "Review the calculation base, booking sources and refund treatment for every charge. Save the settings after reviewing the examples."
                            : "Payouts remain manually prepared and confirmed. Dues enforcement activates independently per hotel and excludes older bookings."}{" "}
                    Changes remain a draft until saved.
                  </p>


                  {editing !== "taxes" && (reviewing || !guided) && saveReasonField}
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
                      className={`${button} ${editing === "taxes" && (checkingExample || reviewing) ? "max-sm:!hidden" : ""}`}
                      disabled={saving || loading}
                      onClick={closeModal}
                    >
                      {dirty ? "Discard & close" : "Cancel"}
                    </button>
                    {(reviewing || checkingExample) && <button type="button" className={button} disabled={saving || previewLoading} onClick={() => {
                      if (reviewing) setReviewing(false);
                      else setCheckingExample(false);
                    }}>Back</button>}
                    <button
                      type="button"
                      className={primary}
                      disabled={!dirty || saving || loading}
                      onClick={() => {
                        if (editing === "taxes" && !reviewing) {
                          setError("");
                          if (!validateTaxDraft()) return;
                        }
                        if (reviewing || !guided) void save();
                        else if (hasExample && !checkingExample) setCheckingExample(true);
                        else {
                          setPreview(undefined);
                          setPreviewError("");
                          setReviewing(true);
                          if (editing === "taxes") void checkPreview();
                        }
                      }}
                    >
                      {saving ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-4" />
                      )}
                      {saving ? "Saving…" : reviewing ? "Publish changes" : guided && (checkingExample || !hasExample) ? "Review changes" : guided ? "Check an example" : "Save finance settings"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {owner ? (
            <p className="px-1 text-xs text-slate-500">
              If any term in your commercial agreement looks incorrect,{" "}
              <Link
                href="/help"
                className="font-semibold text-[#061224] underline decoration-[#c89b3c] underline-offset-2 hover:text-[#805b18]"
              >
                contact Helpkey support
              </Link>
              .
            </p>
          ) : (
            <details className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-2xs">
              <summary className={disclosure}>
                <span className="flex items-center gap-2 text-[#061224]">
                  <Info className="size-4 text-[#c89b3c]" aria-hidden="true" />
                  How these settings work
                </span>
                <ChevronDown className="size-4 text-slate-400" aria-hidden="true" />
              </summary>
              <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
                <p>
                  Commission applies to eligible charges before guest taxes.
                  Commission tax, statutory deductions, and payment fees are
                  reviewed in the payout workflow.
                </p>
                <p>
                  Guest payment enforcement applies to new marketplace bookings
                  and uses the configured hotel advance; existing bookings retain
                  their saved terms.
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
          )}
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
