"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BedDouble, Check, CheckCircle2, ChevronDown, Circle, Compass, CreditCard, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import type { PmsStatus } from "./pms-settings-page";

type ReviewKind = "gst" | "terms" | "payout" | "reports";
type Review = { fingerprint: string; reviewed: boolean; reviewedAt: string | null; available: boolean };
type Reviews = Record<"gst" | "terms", Review> & Partial<Record<"payout" | "reports", Review>>;
type Item = { title: string; description: string; complete: boolean; href?: string; action: string; review?: ReviewKind; activate?: boolean; waiting?: boolean; optional?: boolean; unavailable?: boolean; unavailableMessage?: string; extraHref?: string; extraAction?: string };

export function OwnerSetupChecklist({ propertyId, propertyName, status, reviews }: { propertyId: string; propertyName: string; status: PmsStatus; reviews: Reviews }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<ReviewKind | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!confirm) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const controls = () => [...(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? [])];
    controls()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) { event.preventDefault(); setConfirm(null); }
      if (event.key !== "Tab") return;
      const focusable = controls();
      if (!focusable.length) return;
      if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) { event.preventDefault(); focusable[0].focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("keydown", keydown); previous?.focus(); };
  }, [confirm, busy]);
  const query = new URLSearchParams({ propertyId }).toString();
  const path = (value: string) => `${value}${value.includes("?") ? "&" : "?"}${query}`;
  const checks = status.marketplace.checks ?? [];
  const done = (id: string) => checks.find(check => check.id === id)?.complete === true;
  const photoChecks = checks.filter(check => check.id.startsWith("photo:"));
  const approved = status.marketplace.approvalStatus === "approved";
  const groups: { title: string; description: string; icon: typeof BedDouble; items: Item[] }[] = [
    { title: "Bookings", description: "Get your rooms ready for guests.", icon: BedDouble, items: [
      { title: "Listing approval", description: "Helpkey reviews your hotel before it can go live.", complete: approved, href: path("/partner/listing"), action: "View listing", waiting: status.marketplace.approvalStatus === "pending" },
      { title: "Rooms and availability", description: "Check your active rooms and sellable capacity.", complete: done("capacity"), href: path("/partner/rooms"), action: "Review rooms" },
      { title: "Prices and cancellation", description: "Check prices and cancellation terms for every booking option.", complete: done("rates"), href: path("/partner/rooms"), action: "Review prices" },
      { title: "Approved photos", description: "Check your cover, exterior, bedroom and bathroom photos.", complete: photoChecks.length > 0 && photoChecks.every(check => check.complete), href: path("/partner/listing?section=photos"), action: "Review photos", waiting: photoChecks.some(check => check.reviewStatus === "pending") },
      { title: "Public bookings", description: "Once your hotel is approved and the required checks and finance reviews are complete, activate bookings.", complete: status.marketplace.bookable, action: "Activate bookings", activate: true },
    ] },
    { title: "Finance and payouts", description: "Understand the terms that apply to your hotel.", icon: CreditCard, items: [
      { title: "Booking GST", description: "Review the current booking tax setup with Helpkey.", complete: reviews.gst.reviewed, href: path("/partner/settings/finance"), action: "View GST", review: "gst" },
      { title: "Commission and payment terms", description: "Review commission, guest payments, payouts and dues.", complete: reviews.terms.reviewed, href: path("/partner/settings/finance"), action: "View terms", review: "terms" },
      { title: "Payout and bank details", description: "Check your bank account and payout schedule. Optional for booking activation.", complete: reviews.payout?.reviewed === true, href: path("/partner/settings/bank"), action: "Review bank details", review: "payout", optional: true, unavailable: !reviews.payout || !reviews.payout.available, unavailableMessage: reviews.payout ? "Bank details needed" : "Review temporarily unavailable" },
      { title: "Finances and reports", description: "Explore your collections, commissions and financial reports. Optional for booking activation.", complete: reviews.reports?.reviewed === true, href: path("/partner/finances"), action: "View finances", review: "reports", optional: true, unavailable: !reviews.reports, unavailableMessage: "Review temporarily unavailable" },
    ] },
    { title: "Hotel information", description: "Help guests know what to expect.", icon: ShieldCheck, items: [
      { title: "Guest contact", description: "Provide a phone number or email for guests.", complete: done("contact"), href: path("/partner/listing"), action: "Review contact" },
      { title: "Hotel details and check-in", description: "Check your address, timezone and arrival and departure times.", complete: done("details"), href: path("/partner/listing"), action: "Review details" },
    ] },
  ];
  const items = groups.flatMap(group => group.items).filter(item => !item.optional);
  const completed = items.filter(item => item.complete).length;
  async function perform(kind: ReviewKind | "activate") {
    setBusy(kind); setError("");
    try {
      if (kind === "activate") await apiFetch(`/api/partner/properties/${encodeURIComponent(propertyId)}/pms`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "marketplace", paused: false }) });
      else {
        const review = reviews[kind];
        if (!review?.fingerprint) throw new Error("This review is temporarily unavailable. Refresh the page and try again.");
        await apiFetch(`/api/partner/properties/${encodeURIComponent(propertyId)}/setup-reviews`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, fingerprint: review.fingerprint }) });
      }
      setConfirm(null);
      await client.invalidateQueries({ queryKey: ["partner", propertyId] });
      await client.invalidateQueries({ queryKey: ["partner", "shell"] });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
      await client.invalidateQueries({ queryKey: ["partner", propertyId, "setup-reviews"] });
    } finally { setBusy(null); }
  }
  return <div className="mx-auto max-w-6xl space-y-5 pb-10 text-[#061224]">
    <header className="rounded-3xl bg-[#0b1b35] px-6 py-7 text-white sm:px-8">
      <div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-[#e7c777]">{propertyName}</p><h1 className="mt-2 text-3xl font-bold tracking-tight">Your hotel setup</h1><p className="mt-2 max-w-xl text-sm text-slate-300">Review the essentials, then explore the tools that help you run your hotel.</p></div><span className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold">{completed} of {items.length} complete</span></div>
      <div className="mt-6 h-2 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-label="Hotel setup progress" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={completed}><div className="h-full rounded-full bg-[#d7b45e] transition-all" style={{ width: `${completed / items.length * 100}%` }} /></div>
      {completed === items.length && <Link href={path("/partner/dashboard")} className="mt-4 inline-flex text-sm font-semibold text-[#f0d48f] underline">Back to dashboard</Link>}
    </header>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
    {groups.map(group => { const count = group.items.filter(item => item.complete).length; const Icon = group.icon; return <details key={group.title} open className="group rounded-2xl border border-slate-200 bg-white shadow-sm"><summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-5 focus-visible:outline-2 focus-visible:outline-[#c89b3c]"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#faf4e6] text-[#a77a25]"><Icon className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block font-bold">{group.title}</span><span className="block text-sm text-slate-500">{group.description}</span></span><span className="hidden rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 sm:block">{count} of {group.items.length}</span><ChevronDown className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180" /></summary><div className="px-5 pb-2">{group.items.map(item => <div key={item.title} className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-4"><span className={item.complete ? "text-emerald-600" : "text-slate-400"}>{item.complete ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}</span><div className="min-w-0 flex-1 basis-[180px]"><p className="text-sm font-semibold">{item.title}</p><p className="mt-0.5 text-xs leading-5 text-slate-500">{item.description}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.complete ? "bg-emerald-50 text-emerald-700" : item.waiting ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800"}`}>{item.complete ? "Complete" : item.unavailable ? item.unavailableMessage : item.waiting ? "Waiting for Helpkey" : item.optional ? "Optional review" : item.review ? "Needs your review" : "Needs attention"}</span><div className="flex flex-wrap gap-2">{item.href && <Link href={item.href} target="_blank" rel="noopener noreferrer" aria-label={`${item.action} (opens in a new tab)`} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50">{item.action}<ArrowRight className="h-3 w-3" /></Link>}{item.extraHref && <Link href={item.extraHref} target="_blank" rel="noopener noreferrer" aria-label={`${item.extraAction} (opens in a new tab)`} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50">{item.extraAction}<ArrowRight className="h-3 w-3" /></Link>}{item.review && !item.complete && !item.unavailable && <button type="button" onClick={() => setConfirm(item.review!)} className="min-h-9 rounded-lg bg-[#102344] px-3 text-xs font-semibold text-white">Mark reviewed</button>}{item.activate && !item.complete && <button type="button" disabled={!!busy || !status.marketplace.canActivate || !reviews.gst.reviewed || !reviews.terms.reviewed} onClick={() => void perform("activate")} className="min-h-9 rounded-lg bg-[#102344] px-3 text-xs font-semibold text-white disabled:opacity-50">{busy === "activate" ? "Activating…" : item.action}</button>}</div></div>)}</div></details>; })}
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-start gap-3"><Compass className="mt-1 h-5 w-5 text-[#a77a25]" /><div><h2 className="font-bold">Learn your dashboard</h2><p className="mt-1 text-sm text-slate-500">Explore these optional tools whenever you need them. They don’t hold up booking setup.</p><div className="mt-4 flex flex-wrap items-center gap-2">{[["Hotel operations / PMS", "/partner/settings/pms"], ["Invoices and GST details", "/partner/settings/invoices"], ["Reservations", "/partner/reservations"], ["Guest booking changes", "/partner/settings/booking-changes"], ["Team access", "/partner/settings/team"], ["Reviews", "/partner/reviews"], ["Stay customizations", "/partner/stay-customizations"]].map(([label, href]) => <Link key={href} href={path(href)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold hover:bg-slate-50">{label}<ExternalLink className="h-3 w-3" /><span className="sr-only"> (opens in a new tab)</span></Link>)}</div></div></div></section>
    {confirm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#061224]/60 p-4" role="presentation"><section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="setup-review-title" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"><h2 id="setup-review-title" className="text-lg font-bold">Confirm your review</h2><p className="mt-2 text-sm leading-6 text-slate-600">Have you reviewed the current {({ gst: "booking GST setup", terms: "commission and payment terms", payout: "bank details and payout terms", reports: "finances and reports" })[confirm]}? If anything is unclear, contact Helpkey before confirming.</p><div className="mt-5 flex flex-wrap gap-2"><button type="button" disabled={!!busy} onClick={() => void perform(confirm)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#102344] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Yes, I reviewed it</button><button type="button" onClick={() => setConfirm(null)} disabled={!!busy} className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold">Cancel</button><Link href={path(confirm === "payout" ? "/partner/settings/bank" : confirm === "reports" ? "/partner/finances" : "/partner/settings/finance")} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center px-2 text-sm font-semibold underline">View details <span className="sr-only">(opens in a new tab)</span></Link></div></section></div>}
  </div>;
}

export function useOwnerSetupReviews(propertyId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ["partner", propertyId, "setup-reviews", "v2"], enabled: !!propertyId && enabled, queryFn: ({ signal }) => apiFetch<Reviews>(`/api/partner/properties/${encodeURIComponent(propertyId!)}/setup-reviews`, { signal }) });
}
