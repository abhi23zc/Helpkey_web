"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CancellationPolicyEditor, type CancellationTemplate } from "@/components/booking/cancellation-policy-editor";
import { cancellationPolicyText } from "@/lib/booking/cancellation-policy";

const endpoint = "/api/admin/cancellation-templates";
async function request<T>(body?: unknown): Promise<T> {
  const response = await fetch(endpoint, body === undefined ? { cache: "no-store" } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not manage cancellation templates.");
  return result;
}

export function AdminCancellationTemplates() {
  const query = useQuery({ queryKey: ["admin", "cancellation-templates"], queryFn: () => request<{ templates: CancellationTemplate[] }>() });
  const [selected, setSelected] = useState<CancellationTemplate | "new" | null>(null);
  const [archiving, setArchiving] = useState<string | null>(null);
  const [error, setError] = useState("");
  return (
    <div className="space-y-5 p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">Cancellation Policy</h1>
          <p className="text-sm text-slate-600">Properties can copy these policies and assign them to their rates.</p>
        </div>
        <button type="button" className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white" onClick={() => setSelected("new")}>New template</button>
      </div>
      {(error || query.error) && <p role="alert" className="text-rose-700">{error || query.error?.message}</p>}
      {query.isPending && <p>Loading templates…</p>}
      {query.data?.templates.length === 0 && <p>No active templates.</p>}
      {selected && (
        <section className="space-y-2">
          <h2 className="font-semibold">{selected === "new" ? "New template" : `Edit ${selected.name}`}</h2>
          <CancellationPolicyEditor
            key={selected === "new" ? "new" : selected.id}
            initial={selected === "new" ? undefined : selected}
            onSave={async policy => {
              await request({ action: "save", ...(selected === "new" ? {} : { id: selected.id }), policy });
              setSelected(null);
              await query.refetch();
            }}
          />
          <button type="button" className="text-sm underline" onClick={() => setSelected(null)}>Close editor</button>
        </section>
      )}
      {query.data?.templates.map(template => (
        <article key={template.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">{template.name}</h2>
          <p className="text-sm text-slate-600">{cancellationPolicyText(template)}</p>
          <div className="flex gap-4 text-sm">
            <button type="button" className="underline" onClick={() => setSelected(template)}>Edit</button>
            <button type="button" className="underline" disabled={archiving !== null} onClick={async () => {
              setError("");
              setArchiving(template.id);
              try {
                await request({ action: "archive", id: template.id });
                if (selected !== "new" && selected?.id === template.id) setSelected(null);
                await query.refetch();
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Could not archive the template.");
              } finally {
                setArchiving(null);
              }
            }}>{archiving === template.id ? "Archiving…" : "Archive"}</button>
          </div>
        </article>
      ))}
    </div>
  );
}
