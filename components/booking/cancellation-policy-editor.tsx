"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import {
  cancellationPolicyText,
  tieredCancellationPolicySchema,
  type TieredCancellationPolicy,
} from "@/lib/booking/cancellation-policy";

export type CancellationTemplate = TieredCancellationPolicy & { id: string };
type PolicyInput = TieredCancellationPolicy | { templateId: string };
type DraftTier = { hours: string; type: "percent" | "fixed"; amount: string };

const presets: {
  id: string;
  label: string;
  sublabel: string;
  defaultName: string;
  rows: DraftTier[];
}[] = [
  {
    id: "flexible",
    label: "Flexible 24h",
    sublabel: "Free until 24h before check-in",
    defaultName: "Flexible 24h",
    rows: [
      { hours: "", type: "percent", amount: "0" },
      { hours: "24", type: "percent", amount: "100" },
    ],
  },
  {
    id: "moderate",
    label: "Moderate 48h",
    sublabel: "Free 48h+, 50% 48h–24h",
    defaultName: "Moderate 48h",
    rows: [
      { hours: "", type: "percent", amount: "0" },
      { hours: "48", type: "percent", amount: "50" },
      { hours: "24", type: "percent", amount: "100" },
    ],
  },
  {
    id: "non_refundable",
    label: "Non-refundable",
    sublabel: "100% charge at any time",
    defaultName: "Non-refundable",
    rows: [{ hours: "", type: "percent", amount: "100" }],
  },
];

const inputBase =
  "block min-h-10 w-full rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-sm font-medium text-[#061224] placeholder:text-slate-400 outline-none transition focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/20 disabled:bg-slate-50 disabled:text-slate-500";

function formatTierRange(rows: DraftTier[], index: number): string {
  const prevHours = rows[index]?.hours.trim();
  const nextHours = rows[index + 1]?.hours.trim();
  if (rows.length === 1) return "Any time after booking";
  if (index === 0) {
    return nextHours
      ? `More than ${nextHours}h before check-in`
      : "Before the first deadline";
  }
  if (index === rows.length - 1) {
    return prevHours
      ? `Within ${prevHours}h of check-in & no-shows`
      : "After final deadline & no-shows";
  }
  if (prevHours && nextHours) {
    return `${prevHours}h to ${nextHours}h before check-in`;
  }
  return prevHours ? `From ${prevHours}h before check-in` : "Middle window";
}

function tierBadge(row: DraftTier): { text: string; tone: string } {
  const raw = Number(row.amount);
  if (row.amount.trim() === "" || Number.isNaN(raw) || raw < 0) {
    return {
      text: "Enter charge",
      tone: "border-slate-200 bg-slate-100 text-slate-600",
    };
  }
  if (row.type === "fixed") {
    if (raw === 0) {
      return {
        text: "Free cancellation",
        tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
      };
    }
    return {
      text: `₹${raw.toLocaleString("en-IN")} fee`,
      tone: "border-amber-200 bg-[#fbf5e8] text-[#795819]",
    };
  }
  if (raw === 0) {
    return {
      text: "100% refundable",
      tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  if (raw >= 100) {
    return {
      text: "Non-refundable",
      tone: "border-rose-200 bg-rose-50 text-rose-800",
    };
  }
  return {
    text: `${100 - raw}% refundable`,
    tone: "border-amber-200 bg-[#fbf5e8] text-[#795819]",
  };
}

function buildGuestBullets(rows: DraftTier[]): string[] {
  return rows.map((row, index) => {
    const window = formatTierRange(rows, index);
    const val = Number(row.amount);
    if (row.amount.trim() === "" || Number.isNaN(val)) {
      return `${window}: Pending charge`;
    }
    if (val === 0) return `${window}: Full refund (no cancellation fee)`;
    if (row.type === "fixed") {
      return `${window}: ₹${val.toLocaleString("en-IN")} cancellation fee`;
    }
    if (val >= 100) return `${window}: Non-refundable (100% charge)`;
    return `${window}: ${val}% fee (${100 - val}% refunded)`;
  });
}

export function CancellationPolicyEditor({
  templateUrl,
  initial,
  disabled,
  framed = true,
  onSave,
  onCancel,
}: {
  templateUrl?: string;
  initial?: TieredCancellationPolicy;
  disabled?: boolean;
  framed?: boolean;
  onSave: (input: PolicyInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [rows, setRows] = useState<DraftTier[]>(() =>
    initial
      ? initial.charges.map((charge, index) => ({
          hours: index ? String(initial.boundariesHours[index - 1]) : "",
          type: charge.type,
          amount: String(
            charge.type === "fixed" ? charge.value / 100 : charge.value,
          ),
        }))
      : [
          { hours: "", type: "percent", amount: "0" },
          { hours: "48", type: "percent", amount: "50" },
          { hours: "24", type: "percent", amount: "100" },
        ],
  );
  const [templates, setTemplates] = useState<CancellationTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [mode, setMode] = useState<"custom" | "template">("custom");
  const [templateError, setTemplateError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!templateUrl) return;
    const controller = new AbortController();
    fetch(templateUrl, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Could not load Helpkey templates.");
        return response.json();
      })
      .then((result) => {
        const list = Array.isArray(result?.templates) ? result.templates : [];
        setTemplates(list);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setTemplateError("Could not load Helpkey templates.");
      });
    return () => controller.abort();
  }, [templateUrl]);

  const selected =
    mode === "template"
      ? templates.find((template) => template.id === templateId)
      : undefined;

  const update = (index: number, patch: Partial<DraftTier>) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );

  const guestBullets = useMemo(() => buildGuestBullets(rows), [rows]);

  const activePresetId = useMemo(() => {
    const sig = JSON.stringify(rows);
    return presets.find((p) => JSON.stringify(p.rows) === sig)?.id ?? null;
  }, [rows]);

  async function save() {
    setError("");
    setBusy(true);
    try {
      if (selected) {
        await onSave({ templateId: selected.id });
        return;
      }
      if (mode === "template") {
        throw new Error("Choose a Helpkey template to continue.");
      }
      if (
        rows.some(
          (row, index) =>
            !row.amount.trim() || (index > 0 && !row.hours.trim()),
        )
      ) {
        throw new Error("Enter a deadline and charge for every window.");
      }
      if (
        rows.some(
          (row) =>
            row.type === "fixed" && !/^\d+(\.\d{1,2})?$/.test(row.amount),
        )
      ) {
        throw new Error(
          "Enter fixed charges in rupees with up to two decimal places.",
        );
      }
      const result = tieredCancellationPolicySchema.safeParse({
        version: 2,
        name,
        description: initial?.description,
        boundariesHours: rows.slice(1).map((row) => Number(row.hours)),
        charges: rows.map((row) => ({
          type: row.type,
          value:
            row.type === "fixed"
              ? Math.round(Number(row.amount) * 100)
              : Number(row.amount),
        })),
      });
      if (!result.success) throw new Error(result.error.issues[0].message);
      await onSave(result.data);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the policy.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset
      disabled={busy || disabled}
      className={
        framed
          ? "min-w-0 space-y-5 rounded-2xl border border-slate-200/90 bg-white p-4 text-sm text-[#061224] shadow-2xs sm:p-6"
          : "min-w-0 space-y-5 text-sm text-[#061224]"
      }
    >
      {/* Policy source switcher when Helpkey templates are available */}
      {templates.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-[0.12em] text-slate-500">
              Policy source
            </span>
            <div
              role="tablist"
              aria-label="Policy source"
              className="inline-flex w-full rounded-xl border border-slate-200/90 bg-slate-100/80 p-1 sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "custom"}
                onClick={() => {
                  setMode("custom");
                  setTemplateId("");
                  setError("");
                }}
                className={`flex-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:flex-none ${
                  mode === "custom"
                    ? "bg-[#061224] text-white shadow-xs"
                    : "text-slate-600 hover:text-[#061224]"
                }`}
              >
                Create custom
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "template"}
                onClick={() => {
                  setMode("template");
                  if (!templateId && templates[0])
                    setTemplateId(templates[0].id);
                  setError("");
                }}
                className={`flex-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:flex-none ${
                  mode === "template"
                    ? "bg-[#061224] text-white shadow-xs"
                    : "text-slate-600 hover:text-[#061224]"
                }`}
              >
                Helpkey templates ({templates.length})
              </button>
            </div>
          </div>

          {mode === "template" && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {templates.map((template) => {
                const isSelected = template.id === templateId;
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => {
                      setTemplateId(template.id);
                      setError("");
                    }}
                    className={`group flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? "border-[#c89b3c] bg-[#fbf8f1] ring-2 ring-[#c89b3c]/25"
                        : "border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-bold text-[#061224]">
                        {template.name}
                      </span>
                      <span
                        className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                          isSelected
                            ? "border-[#061224] bg-[#061224] text-[#c89b3c]"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">
                      {cancellationPolicyText(template)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {templateError && (
        <p role="status" className="text-xs font-medium text-amber-800">
          {templateError}
        </p>
      )}

      {mode === "custom" && (
        <>
          {/* Quick starter presets for new policies */}
          {!initial && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <Zap className="h-3.5 w-3.5 text-[#c89b3c]" />
                <span>Quick templates</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {presets.map((preset) => {
                  const active = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setRows(preset.rows.map((r) => ({ ...r })));
                        if (
                          !name.trim() ||
                          presets.some((p) => p.defaultName === name.trim())
                        ) {
                          setName(preset.defaultName);
                        }
                        setError("");
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? "border-[#c89b3c] bg-[#fbf8f1] ring-1 ring-[#c89b3c]/30"
                          : "border-slate-200/80 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-xs font-bold text-[#061224]">
                        {preset.label}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-4 text-slate-500">
                        {preset.sublabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Policy Name */}
          <div>
            <label
              htmlFor="cancellation-policy-name"
              className="block text-xs font-bold text-[#061224] sm:text-sm"
            >
              Policy name
            </label>
            <input
              id="cancellation-policy-name"
              className={`${inputBase} mt-1.5`}
              value={name}
              maxLength={100}
              placeholder="e.g. Flexible 48h, Standard Non-Refundable"
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError("");
              }}
            />
          </div>

          {/* Cancellation Windows Timeline */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-[#061224] sm:text-sm">
                  Cancellation windows
                </h4>
                <p className="mt-0.5 text-xs text-slate-500">
                  Order deadlines from furthest to closest to check-in. The
                  final charge also covers no-shows.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {rows.map((row, index) => {
                const badge = tierBadge(row);
                const rangeText = formatTierRange(rows, index);
                return (
                  <div
                    key={index}
                    className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-3.5 transition hover:border-slate-300/90 sm:p-4"
                  >
                    {/* Card Header */}
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[#061224] text-[11px] font-bold text-[#c89b3c]">
                          {index + 1}
                        </span>
                        <span className="flex items-center gap-1.5 truncate text-xs font-bold text-[#061224] sm:text-sm">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{rangeText}</span>
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.tone}`}
                        >
                          {badge.text}
                        </span>
                        {index > 0 && (
                          <button
                            type="button"
                            aria-label="Remove window"
                            onClick={() =>
                              setRows((current) =>
                                current.filter((_, i) => i !== index),
                              )
                            }
                            className="grid h-7 w-7 place-items-center rounded-lg border border-slate-200/80 bg-white text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Controls Grid */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {index === 0 ? (
                        <div className="flex flex-col justify-end">
                          <span className="mb-1.5 text-xs font-semibold text-slate-500">
                            Timing
                          </span>
                          <div className="flex min-h-10 items-center rounded-xl border border-slate-200/70 bg-white/80 px-3 text-xs font-semibold text-slate-600">
                            {rows.length > 1
                              ? rows[1]?.hours.trim()
                                ? `More than ${rows[1].hours.trim()}h before check-in`
                                : "Before first deadline"
                              : "Any time"}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label
                            htmlFor={`policy-hours-${index}`}
                            className="mb-1.5 block text-xs font-semibold text-slate-700"
                          >
                            Starts (hrs before check-in)
                          </label>
                          <div className="relative">
                            <input
                              id={`policy-hours-${index}`}
                              className={`${inputBase} pr-11 tabular-nums`}
                              type="number"
                              min="0"
                              max="8760"
                              step="1"
                              placeholder="24"
                              value={row.hours}
                              onChange={(event) =>
                                update(index, { hours: event.target.value })
                              }
                            />
                            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-slate-400">
                              hrs
                            </span>
                          </div>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor={`policy-type-${index}`}
                          className="mb-1.5 block text-xs font-semibold text-slate-700"
                        >
                          Charge type
                        </label>
                        <select
                          id={`policy-type-${index}`}
                          className={inputBase}
                          value={row.type}
                          onChange={(event) =>
                            update(index, {
                              type:
                                event.target.value === "fixed"
                                  ? "fixed"
                                  : "percent",
                            })
                          }
                        >
                          <option value="percent">Percent of room total</option>
                          <option value="fixed">Fixed amount (₹)</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor={`policy-amount-${index}`}
                          className="mb-1.5 block text-xs font-semibold text-slate-700"
                        >
                          {row.type === "fixed" ? "Cancellation fee (₹)" : "Cancellation fee (%)"}
                        </label>
                        <div className="relative">
                          {row.type === "fixed" && (
                            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-semibold text-slate-400">
                              ₹
                            </span>
                          )}
                          <input
                            id={`policy-amount-${index}`}
                            className={`${inputBase} tabular-nums ${
                              row.type === "fixed" ? "pl-7" : "pr-8"
                            }`}
                            type="number"
                            min="0"
                            max={row.type === "percent" ? "100" : undefined}
                            step={row.type === "fixed" ? "0.01" : "1"}
                            placeholder={row.type === "fixed" ? "500" : "0"}
                            value={row.amount}
                            onChange={(event) =>
                              update(index, { amount: event.target.value })
                            }
                          />
                          {row.type === "percent" && (
                            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-slate-400">
                              %
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={rows.length >= 21}
              onClick={() =>
                setRows((current) => [
                  ...current,
                  { hours: "", type: "percent", amount: "100" },
                ])
              }
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-4 py-2 text-xs font-bold text-[#061224] transition hover:border-[#c89b3c] hover:bg-[#fbf8f1] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              <Plus className="h-4 w-4 text-[#c89b3c]" />
              <span>Add deadline</span>
            </button>
          </div>

          {/* Live Guest Preview */}
          <div className="rounded-xl border border-[#e9ddc1] bg-[#fbf8f1] p-3.5 sm:p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.1em] text-[#795819]">
              <FileText className="h-3.5 w-3.5" />
              <span>What guests will see</span>
            </div>
            <ul className="mt-2 space-y-1.5">
              {guestBullets.map((line, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-xs leading-5 text-[#061224]"
                >
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9a6b18]" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end">
        {onCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:w-auto"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={() => void save()}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0d2240] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {busy ? "Saving…" : selected ? "Use this template" : "Save policy"}
        </button>
      </div>
    </fieldset>
  );
}
