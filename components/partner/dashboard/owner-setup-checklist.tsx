"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BedDouble, CheckCircle2, ChevronDown, Circle, ClipboardList, CreditCard, Loader2, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import type { PmsStatus } from "./pms-settings-page";
import { usePropertyListing } from "./use-property-listing";
import { BankDetailsModal } from "@/components/payouts/bank-details-modal";

type ReviewKind = "gst" | "terms" | "payout" | "reports" | "extras";
type Review = { fingerprint: string; reviewed: boolean; reviewedAt: string | null; available: boolean };
type Reviews = Record<"gst" | "terms", Review> & Partial<Record<"payout" | "reports" | "extras", Review>>;
type PmsVisitKey = "register" | "team" | "pms";
type Item = { title: string; description: string; complete: boolean; href?: string; action: string; bank?: boolean; review?: ReviewKind; pmsVisitKey?: PmsVisitKey; activate?: boolean; waiting?: boolean; optional?: boolean; unavailable?: boolean; unavailableMessage?: string; extraHref?: string; extraAction?: string };
type PmsChoice = "pending" | "enabled" | "dismissed";

const PMS_CHOICE_EVENT = "helpkey-pms-choice";
const PMS_VISIT_EVENT = "helpkey-pms-visit";
function readPmsChoice(key: string): PmsChoice {
  if (typeof window === "undefined") return "pending";
  try {
    const val = window.localStorage.getItem(key);
    return val === "enabled" || val === "dismissed" ? val : "pending";
  } catch {
    return "pending";
  }
}
function readPmsVisited(key: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}
function subscribePmsChoice(callback: () => void) {
  window.addEventListener(PMS_CHOICE_EVENT, callback);
  window.addEventListener(PMS_VISIT_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(PMS_CHOICE_EVENT, callback);
    window.removeEventListener(PMS_VISIT_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function OwnerSetupChecklist({ propertyId, propertyName, coverImageUrl, status, reviews }: { propertyId: string; propertyName: string; coverImageUrl?: string | null; status: PmsStatus; reviews: Reviews }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [bankOpen, setBankOpen] = useState(false);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const listing = usePropertyListing(propertyId);
  const hotelImage =
    coverImageUrl ||
    listing.data?.media.find((item) => item.kind === "property_image" && item.isCover && item.imageUrl)?.imageUrl ||
    listing.data?.media.find((item) => item.kind === "property_image" && item.imageUrl)?.imageUrl ||
    null;
  const pmsStorageKey = `helpkey:pms-setup-choice:${propertyId}`;
  const pmsChoice = useSyncExternalStore(subscribePmsChoice, () => readPmsChoice(pmsStorageKey), (): PmsChoice => "pending");
  function choosePms(next: Exclude<PmsChoice, "pending">) {
    try { window.localStorage.setItem(pmsStorageKey, next); } catch { /* ignore storage errors */ }
    window.dispatchEvent(new Event(PMS_CHOICE_EVENT));
  }
  const pmsVisitStorageKey = `helpkey:pms-visited:${propertyId}`;
  const pmsVisitedRaw = useSyncExternalStore(subscribePmsChoice, () => readPmsVisited(pmsVisitStorageKey), () => "");
  const pmsVisited = new Set(pmsVisitedRaw.split(",").filter(Boolean));
  function markPmsVisited(key: PmsVisitKey) {
    if (pmsVisited.has(key)) return;
    const next = [...pmsVisited, key].join(",");
    try { window.localStorage.setItem(pmsVisitStorageKey, next); } catch { /* ignore storage errors */ }
    window.dispatchEvent(new Event(PMS_VISIT_EVENT));
  }
  const query = new URLSearchParams({ propertyId }).toString();
  const path = (value: string) => `${value}${value.includes("?") ? "&" : "?"}${query}`;
  const checks = status.marketplace.checks ?? [];
  const done = (id: string) => checks.find(check => check.id === id)?.complete === true;
  const pmsItems = status.items ?? [];
  const pmsDone = (id: string) => pmsItems.find(item => item.id === id)?.complete === true;
  const pmsStarted = status.activated || status.state === "ready" || pmsDone("register") || pmsDone("team");
  const approved = status.marketplace.approvalStatus === "approved";
  const preliminary = status.marketplace.approvalStatus === "pending" && status.marketplace.reviewStage === "preliminary";
  const canSubmit = preliminary || ["not_submitted", "changes_requested", "rejected"].includes(status.marketplace.approvalStatus ?? "");
  const resubmitting = ["changes_requested", "rejected"].includes(status.marketplace.approvalStatus ?? "");
  const reviewSubmitted = !preliminary && ["pending", "approved", "changes_requested", "rejected"].includes(status.marketplace.approvalStatus ?? "");
  const showPmsChecklist = reviewSubmitted && (pmsStarted || pmsChoice === "enabled");
  const showPmsPrompt = reviewSubmitted && !pmsStarted && pmsChoice === "pending";
  const extras = useQuery({
    queryKey: ["partner", propertyId, "stay-customizations"],
    enabled: reviewSubmitted,
    queryFn: ({ signal }) => apiFetch<{ offerings: { id: string }[] }>(`/api/partner/properties/${encodeURIComponent(propertyId)}/stay-customizations`, { signal }),
  });
  const incompleteListing = listing.checklist.filter(item => !item.complete);
  const readyToSubmit = !!listing.data && listing.checklist.length > 0 && incompleteListing.length === 0;
  const groups: { title: string; description: string; icon: typeof BedDouble; items: Item[] }[] = [
    { title: "Bookings", description: "Get your rooms ready for guests.", icon: BedDouble, items: [
      { title: "Listing approval", description: canSubmit ? "Complete your listing, then submit it for Helpkey review." : "Helpkey reviews your hotel before it can go live.", complete: approved, href: path("/partner/listing"), action: canSubmit ? "Review listing" : "View listing", waiting: status.marketplace.approvalStatus === "pending" && !preliminary },
      { title: "Rooms and availability", description: "Check your active rooms and sellable capacity.", complete: done("capacity"), href: path("/partner/rooms"), action: "Review rooms" },
      ...(approved ? [{ title: "Prices and cancellation", description: "Add prices and cancellation terms for every booking option.", complete: done("rates"), href: path("/partner/rooms"), action: done("rates") ? "Review prices" : "Add prices" }] : []),
      { title: "Public bookings", description: "Once your hotel is approved and the required checks and finance reviews are complete, activate bookings.", complete: status.marketplace.bookable, action: "Activate bookings", activate: true },
    ] },
    ...(reviewSubmitted ? [{ title: "Additional setup", description: status.marketplace.approvalStatus === "pending" ? "Set these up while Helpkey reviews your listing." : "Manage your payout details and guest extras.", icon: CreditCard, items: [
      { title: "Bank details", description: "Add the bank account for your hotel payouts. Optional for booking activation.", complete: reviews.payout?.available === true, bank: true, action: reviews.payout?.available ? "View bank details" : "Add bank details", optional: true, unavailable: !reviews.payout, unavailableMessage: "Bank details temporarily unavailable" },
      { title: "Stay customizations", description: "Add optional extras and services for your guests, such as special comforts or bookable add-ons.", complete: reviews.extras?.reviewed === true || (extras.data?.offerings.length ?? 0) > 0, href: path("/partner/stay-customizations"), action: "Manage extras", review: "extras", optional: true, unavailable: !reviews.extras && (extras.isPending || extras.isError), unavailableMessage: extras.isPending ? "Checking extras…" : "Review temporarily unavailable" },
    ] satisfies Item[] }] : []),
    ...(showPmsChecklist ? [{ title: "Property Management System (PMS)", description: "Manage your hotel's daily operations: front-desk check-ins, room numbers, walk-in bookings, staff roles, and cashier shifts.", icon: ClipboardList, items: [
      { title: "Physical room numbers", description: "Assign real room numbers (e.g., 101, 102) for front-desk check-ins and housekeeping status.", complete: pmsDone("register") || pmsVisited.has("register"), href: path("/partner/settings/rooms"), action: pmsDone("register") ? "Review rooms" : "Manage rooms", pmsVisitKey: "register", optional: true },
      { title: "Staff & team access", description: "Invite front-desk or housekeeping staff with role permissions, or confirm you run the hotel alone.", complete: pmsDone("team") || pmsVisited.has("team"), href: path("/partner/settings/team"), action: pmsDone("team") ? "Review team" : "Manage team", pmsVisitKey: "team", optional: true },
      { title: "PMS setup & activation", description: "Activate Helpkey's built-in PMS to unlock walk-in bookings, front-desk operations, and cashier shifts.", complete: status.state === "ready" || pmsVisited.has("pms"), href: path("/partner/settings/pms"), action: status.state === "ready" ? "Review PMS" : "Open PMS setup", pmsVisitKey: "pms", optional: true },
    ] satisfies Item[] }] : []),
    ...(approved ? [{ title: "Finance and payouts", description: "Understand the terms that apply to your hotel.", icon: CreditCard, items: [
      { title: "Commission and payment terms", description: "Review commission, guest payments, payouts and dues.", complete: reviews.terms.reviewed, href: path("/partner/settings/finance"), action: "View terms", review: "terms" },
      { title: "Finances and reports", description: "Explore your collections, commissions and financial reports. Optional for booking activation.", complete: reviews.reports?.reviewed === true, href: path("/partner/finances"), action: "View finances", review: "reports", optional: true, unavailable: !reviews.reports, unavailableMessage: "Review temporarily unavailable" },
    ] satisfies Item[] }] : []),
    { title: "Hotel information", description: "Help guests know what to expect.", icon: ShieldCheck, items: [
      { title: "Guest contact", description: "Provide a phone number or email for guests.", complete: done("contact"), href: path("/partner/listing"), action: "Review contact" },
      { title: "Hotel details and check-in", description: "Check your address, timezone and arrival and departure times.", complete: done("details"), href: path("/partner/listing"), action: "Review details" },
    ] },
  ];
  const items = groups.flatMap(group => group.items).filter(item => !item.optional);
  const completed = items.filter(item => item.complete).length;
  async function submitForReview() {
    if (!canSubmit || !readyToSubmit || busy) return;
    setBusy("submit"); setError(""); setSubmissionMessage("");
    try {
      await apiFetch(`/api/partner/properties/${encodeURIComponent(propertyId)}/submit`, { method: "POST" });
      setSubmissionMessage("Submitted for review. Helpkey will check your listing before it goes live.");
      listing.reload();
      await Promise.all([
        client.invalidateQueries({ queryKey: ["partner", propertyId] }),
        client.invalidateQueries({ queryKey: ["partner", "shell"] }),
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to submit your listing. Please try again.");
      listing.reload();
    } finally { setBusy(null); }
  }
  async function perform(kind: ReviewKind | "activate") {
    setBusy(kind); setError("");
    try {
      if (kind === "activate") await apiFetch(`/api/partner/properties/${encodeURIComponent(propertyId)}/pms`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "marketplace", paused: false }) });
      else {
        let fingerprint = reviews[kind]?.fingerprint;
        if (!fingerprint) {
          const latest = await apiFetch<Reviews>(`/api/partner/properties/${encodeURIComponent(propertyId)}/setup-reviews`, { cache: "no-store" });
          fingerprint = latest[kind]?.fingerprint;
        }
        if (!fingerprint) throw new Error("This review is temporarily unavailable. Refresh the page and try again.");
        await apiFetch(`/api/partner/properties/${encodeURIComponent(propertyId)}/setup-reviews`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, fingerprint }) });
      }
      await client.invalidateQueries({ queryKey: ["partner", propertyId] });
      await client.invalidateQueries({ queryKey: ["partner", "shell"] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      await client.invalidateQueries({ queryKey: ["partner", propertyId, "setup-reviews"] });
    } finally { setBusy(null); }
  }
  return <div className="mx-auto max-w-6xl space-y-5 pb-10 text-[#061224]">
    <header className="rounded-3xl bg-[#0b1b35] px-6 py-7 text-white sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="flex items-center gap-4 sm:gap-5 min-w-0">
          {hotelImage && failedImageUrl !== hotelImage && (
            <div className="h-16 w-16 sm:h-20 sm:w-24 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-white/10 shadow-md">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={hotelImage}
                alt={propertyName}
                onError={() => setFailedImageUrl(hotelImage)}
                className="h-full w-full object-cover"
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[.18em] text-[#e7c777] truncate">{propertyName}</p>
            <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight">Your hotel setup</h1>
            <p className="mt-1.5 max-w-xl text-sm text-slate-300">Review the essentials, then explore the tools that help you run your hotel.</p>
          </div>
        </div>
        <span className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold shrink-0">{completed} of {items.length} complete</span>
      </div>
      <div className="mt-6 h-2 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-label="Hotel setup progress" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={completed}><div className="h-full rounded-full bg-[#d7b45e] transition-all" style={{ width: `${completed / items.length * 100}%` }} /></div>
      {completed === items.length && <Link href={path("/partner/dashboard")} className="mt-4 inline-flex text-sm font-semibold text-[#f0d48f] underline">Back to dashboard</Link>}
    </header>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
    {submissionMessage && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{submissionMessage}</div>}
    {canSubmit && <section aria-labelledby="submit-review-heading" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e8d8ad] bg-[#fffaf0] p-5 shadow-sm">
      <div className="min-w-0 flex-1 basis-64"><h2 id="submit-review-heading" className="font-bold">{resubmitting ? "Resubmit your listing" : "Submit your listing for review"}</h2><p className="mt-1 text-sm leading-6 text-slate-600">{listing.loading ? "Checking your listing…" : listing.error ? "We couldn’t check your listing. Open it to review your details." : readyToSubmit ? "Your listing is ready. Send it to Helpkey for review." : "Complete the remaining listing details before submitting for review."}</p>{!listing.loading && !listing.error && incompleteListing.length > 0 && <p className="mt-1 text-xs text-slate-600">Still needed: {incompleteListing.map(item => item.label).join(", ")}.</p>}</div>
      {readyToSubmit ? <button type="button" onClick={() => void submitForReview()} disabled={!!busy} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#102344] px-5 text-sm font-semibold text-white hover:bg-[#1b365f] disabled:opacity-50 sm:w-auto">{busy === "submit" && <Loader2 className="h-4 w-4 animate-spin" />}{busy === "submit" ? "Submitting…" : resubmitting ? "Resubmit for review" : "Submit for review"}</button> : <Link href={path("/partner/listing")} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#102344] px-5 text-sm font-semibold text-white hover:bg-[#1b365f] sm:w-auto">Review listing <ArrowRight className="h-4 w-4" /></Link>}
    </section>}
    {groups.map(group => { const count = group.items.filter(item => item.complete).length; const Icon = group.icon; return <details key={group.title} open className="group rounded-2xl border border-slate-200 bg-white shadow-sm"><summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-5 focus-visible:outline-2 focus-visible:outline-[#c89b3c]"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#faf4e6] text-[#a77a25]"><Icon className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block font-bold">{group.title}</span><span className="block text-sm text-slate-500">{group.description}</span></span><span className="hidden rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 sm:block">{count} of {group.items.length}</span><ChevronDown className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180" /></summary><div className="px-5 pb-2">{group.items.map(item => <div key={item.title} className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-4"><span className={item.complete ? "text-emerald-600" : "text-slate-400"}>{item.complete ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}</span><div className="min-w-0 flex-1 basis-[180px]"><p className="text-sm font-semibold">{item.title}</p><p className="mt-0.5 text-xs leading-5 text-slate-500">{item.description}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.complete ? "bg-emerald-50 text-emerald-700" : item.waiting ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800"}`}>{item.complete ? "Complete" : item.unavailable ? item.unavailableMessage : item.waiting ? "Waiting for Helpkey" : item.optional ? "Optional review" : item.review ? "Needs your review" : "Needs attention"}</span><div className="flex flex-wrap gap-2">{item.bank && <button type="button" onClick={() => setBankOpen(true)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50">{item.action}</button>}{item.href && <Link href={item.href} target="_blank" rel="noopener noreferrer" aria-label={`${item.action} (opens in a new tab)`} onClick={() => { if (item.pmsVisitKey) markPmsVisited(item.pmsVisitKey); if (item.review && !item.complete && !item.unavailable) void perform(item.review); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50">{item.action}<ArrowRight className="h-3 w-3" /></Link>}{item.extraHref && <Link href={item.extraHref} target="_blank" rel="noopener noreferrer" aria-label={`${item.extraAction} (opens in a new tab)`} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50">{item.extraAction}<ArrowRight className="h-3 w-3" /></Link>}{item.activate && !item.complete && <button type="button" disabled={!!busy || !status.marketplace.canActivate || !reviews.terms.reviewed} onClick={() => void perform("activate")} className="min-h-9 rounded-lg bg-[#102344] px-3 text-xs font-semibold text-white disabled:opacity-50">{busy === "activate" ? "Activating…" : item.action}</button>}</div></div>)}</div></details>; })}
    {showPmsPrompt && <section aria-labelledby="pms-optin-heading" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-5 shadow-sm">
      <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#faf4e6] text-[#a77a25]"><ClipboardList className="h-5 w-5" /></span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h2 id="pms-optin-heading" className="font-bold">Want to use Helpkey’s built-in PMS?</h2><span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Optional</span></div>
          <p className="mt-1 text-sm leading-5 text-slate-500">Manage front-desk check-ins, room numbers, walk-in bookings, staff roles, and cashier shifts in one place. Skip this if you only want online bookings.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => choosePms("dismissed")} className="min-h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Not now</button>
        <button type="button" onClick={() => choosePms("enabled")} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#102344] px-4 text-xs font-semibold text-white hover:bg-[#1b365f]">Yes, set up PMS<ArrowRight className="h-3.5 w-3.5" /></button>
      </div>
    </section>}
    <BankDetailsModal open={bankOpen} propertyId={propertyId} onClose={() => setBankOpen(false)} onSaved={() => { void client.invalidateQueries({ queryKey: ["partner", propertyId, "setup-reviews"] }); }} />
  </div>;
}

export function useOwnerSetupReviews(propertyId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ["partner", propertyId, "setup-reviews", "v3"], enabled: !!propertyId && enabled, queryFn: ({ signal }) => apiFetch<Reviews>(`/api/partner/properties/${encodeURIComponent(propertyId!)}/setup-reviews`, { signal, cache: "no-store" }) });
}
