"use client";
/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import { OfferingFields } from "@/components/stay/offering-fields";
import { offeringCategories, offeringCategoryLabels, offeringSchema, type OfferingInput } from "@/lib/stay/contracts";
import type { OfferingTemplate } from "@/lib/stay/templates";
import { TravelerChips } from "@/components/stay/personalization-picker";
import { getOfferingImageUrl } from "@/lib/stay/imagery";
import { noticeLabel } from "@/lib/stay/workspace";
import { offeringPriceLabel } from "@/lib/stay/pricing";
import { Pencil, Trash2, Clock3, Search } from "lucide-react";

const endpoint = "/api/admin/stay-templates";
const initial: OfferingInput = { name: "", description: "", category: "other", kind: "item", formType: "simple", pricingUnit: "item", travelerCategories: [], roomTypeIds: [], bookingModes: ["overnight", "hourly"], unitPricePaise: 0, maxQuantity: 1, advanceNoticeMinutes: 0, confirmation: "approval", variants: [], status: "active" };
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm";

export function AdminStayTemplates() {
  const query = useQuery({ queryKey: ["admin", "stay-templates"], queryFn: () => apiFetch<{ templates: OfferingTemplate[] }>(endpoint) });
  const [selected, setSelected] = useState<OfferingTemplate | "new" | null>(null);
  const [value, setValue] = useState<OfferingInput>(initial);
  const [keywords, setKeywords] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paid, setPaid] = useState(false);
  function edit(template?: OfferingTemplate) {
    const draft = { ...initial, ...template?.draft };
    setValue(draft); setKeywords(template?.keywords ?? ""); setSelected(template ?? "new"); setError("");
    setPaid(draft.unitPricePaise > 0 || draft.variants.some(v => (v.unitPricePaise ?? 0) > 0));
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError("");
    const parsed = offeringSchema.safeParse(value);
    if (!parsed.success) { setError(parsed.error.issues.map(i => i.message).join(" ")); return; }
    setBusy(true);
    try {
      await apiFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(selected && selected !== "new" ? { id: selected.id } : {}), keywords, draft: { ...parsed.data, imageId: null, roomTypeIds: [] } }) });
      setSelected(null); await query.refetch();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save template."); }
    finally { setBusy(false); }
  }
  async function remove(template: OfferingTemplate) {
    if (!window.confirm(`Delete ${template.draft.name}? Hotel extras already created from it will remain unchanged.`)) return;
    setBusy(true); setError("");
    try { await apiFetch(endpoint, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: template.id }) }); if (selected !== "new" && selected?.id === template.id) setSelected(null); await query.refetch(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not delete template."); }
    finally { setBusy(false); }
  }
  const allTemplates = query.data?.templates ?? [];
  const templates = allTemplates.filter(t => `${t.draft.name} ${t.keywords}`.toLowerCase().includes(search.toLowerCase().trim()) && (category === "all" || (t.draft.category ?? "other") === category) && (status === "all" || (t.draft.status ?? "active") === status));
  const categories = Array.from(new Set(allTemplates.map(t => t.draft.category ?? "other")));
  return <div className="space-y-6 p-5 sm:p-8">
    <div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-2xl font-bold text-slate-950">Extra templates</h1><p className="mt-1 text-sm text-slate-500">Create starting points that hotels can customize for their guests.</p></div><button type="button" onClick={() => edit()} className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-semibold text-white">+ Create template</button></div>
    {(error || query.error) && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error || query.error?.message}</p>}
    {selected && <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex justify-between"><h2 className="text-lg font-bold">{selected === "new" ? "New template" : "Edit template"}</h2><button type="button" onClick={() => setSelected(null)} className="text-sm text-slate-500">Close</button></div>
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium">Name<input className={field} value={value.name} onChange={e => setValue(v => ({ ...v, name: e.target.value }))} required /></label>
        <label className="space-y-1 text-sm font-medium">Category<select className={field} value={value.category} onChange={e => setValue(v => ({ ...v, category: e.target.value as OfferingInput["category"] }))}>{offeringCategories.map(c => <option key={c} value={c}>{offeringCategoryLabels[c]}</option>)}</select></label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Description<textarea className={field} value={value.description} onChange={e => setValue(v => ({ ...v, description: e.target.value }))} required /></label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Search keywords<input className={field} value={keywords} onChange={e => setKeywords(e.target.value)} placeholder="e.g. pillow bedding comfort" /></label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">Image URL<input type="url" className={field} value={value.imageUrl ?? ""} onChange={e => setValue(v => ({ ...v, imageUrl: e.target.value || null }))} placeholder="https://…" /></label>
        <label className="space-y-1 text-sm font-medium">Offering kind<select className={field} value={value.kind} onChange={e => setValue(v => ({ ...v, kind: e.target.value as OfferingInput["kind"] }))}><option value="item">Item</option><option value="service">Service</option><option value="preference">Preference</option></select></label>
        <label className="space-y-1 text-sm font-medium">Default status<select className={field} value={value.status} onChange={e => setValue(v => ({ ...v, status: e.target.value as OfferingInput["status"] }))}><option value="active">Active</option><option value="paused">Paused</option></select></label>
        <div className="space-y-2 text-sm font-medium sm:col-span-2"><span>Available for</span><div className="flex flex-wrap gap-5">{(["overnight", "hourly"] as const).map(mode => <label key={mode} className="flex items-center gap-2"><input type="checkbox" checked={value.bookingModes.includes(mode)} onChange={e => setValue(v => ({ ...v, bookingModes: e.target.checked ? [...v.bookingModes, mode] : v.bookingModes.filter(m => m !== mode) }))} />{mode === "overnight" ? "Overnight stays" : "Hourly stays"}</label>)}</div></div>
        <div className="sm:col-span-2"><TravelerChips value={value.travelerCategories} onChange={travelerCategories => setValue(v => ({ ...v, travelerCategories }))} disabled={busy} /></div>
        <div className="sm:col-span-2"><OfferingFields value={value} patch={patch => setValue(v => ({ ...v, ...patch }))} propertyId="" disabled={busy} onUploading={() => {}} paid={paid} onPaidChange={setPaid} hideImage /></div>
        <label className="space-y-1 text-sm font-medium">Advance notice (minutes)<input className={field} type="number" min={0} value={value.advanceNoticeMinutes} onChange={e => setValue(v => ({ ...v, advanceNoticeMinutes: Number(e.target.value) }))} /></label>
        <label className="space-y-1 text-sm font-medium">Confirmation<select className={field} value={value.confirmation} onChange={e => setValue(v => ({ ...v, confirmation: e.target.value as OfferingInput["confirmation"] }))}><option value="approval">Hotel approval</option><option value="immediate">Immediate</option></select></label>
      </fieldset><button disabled={busy} className="rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save template"}</button>
    </form>}
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="relative"><Search className="absolute left-4 top-3 h-5 w-5 text-slate-400" /><input className={`${field} pl-12`} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search bathrobes, chargers, cake, pillows…" aria-label="Search templates" /></div><div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">{["all", "active", "paused"].map(s => <button type="button" key={s} onClick={() => setStatus(s)} className={`rounded-lg px-3 py-2 text-sm font-medium ${status === s ? "bg-slate-950 text-white" : "bg-slate-100 text-slate-600"}`}>{s === "all" ? "All" : s === "active" ? "Active" : "Paused"} {s === "all" ? allTemplates.length : allTemplates.filter(t => (t.draft.status ?? "active") === s).length}</button>)}<span className="mx-1 border-l border-slate-200" />{["all", ...categories].map(c => <button type="button" key={c} onClick={() => setCategory(c)} className={`rounded-lg border px-3 py-2 text-sm ${category === c ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-600"}`}>{c === "all" ? "All categories" : `${offeringCategoryLabels[c] ?? c} (${allTemplates.filter(t => (t.draft.category ?? "other") === c).length})`}</button>)}</div></div>
    {query.isPending && <p>Loading templates…</p>}
    {!query.isPending && templates.length === 0 && <p className="text-sm text-slate-500">No templates found.</p>}
    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{templates.map(t => { const item = { ...initial, ...t.draft }; return <article key={t.id} className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="relative h-48 overflow-hidden bg-slate-100"><img src={getOfferingImageUrl(item)} alt="" className="h-full w-full object-cover" /><span className="absolute left-3 top-3 rounded-full bg-slate-950/85 px-3 py-1.5 text-xs font-medium text-white">{offeringCategoryLabels[item.category ?? "other"] ?? item.category}</span><span className="absolute right-3 top-3 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">{item.status === "active" ? "Active" : "Paused"}</span></div><div className="flex flex-1 flex-col gap-4 p-4"><div className="flex items-start justify-between gap-3"><h2 className="font-bold text-slate-950">{item.name}</h2><span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">{offeringPriceLabel(item)}</span></div><p className="flex-1 text-sm leading-6 text-slate-500">{item.description}</p><div className="flex flex-wrap gap-2 text-xs"><span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-slate-600"><Clock3 className="h-3 w-3" />{noticeLabel(item.advanceNoticeMinutes)}</span><span className="rounded-md bg-amber-50 px-2 py-1 text-amber-800">{item.confirmation === "approval" ? "Approval" : "Instant"}</span><span className="rounded-md bg-slate-100 px-2 py-1 text-slate-500">Max {item.maxQuantity}</span></div></div><div className="flex gap-2 border-t border-slate-100 bg-slate-50 p-3"><button type="button" onClick={() => edit(t)} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-950 px-3 py-2 text-sm font-semibold text-white"><Pencil className="h-4 w-4" /> Edit</button><button type="button" disabled={busy} onClick={() => void remove(t)} aria-label={`Delete ${item.name}`} className="rounded-lg border border-rose-200 bg-white p-2 text-rose-600"><Trash2 className="h-4 w-4" /></button></div></article>; })}</div>
  </div>;
}
