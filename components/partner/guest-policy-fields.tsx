"use client";

import { useState } from "react";
import {
  Baby,
  ChevronDown,
  ChevronUp,
  Cigarette,
  PawPrint,
  ScrollText,
  ShieldCheck,
  UserCheck,
  Zap,
} from "lucide-react";
import type { GuestPolicies } from "@/lib/partner/guest-policies";

type PolicyKey =
  | "childrenPolicy"
  | "petPolicy"
  | "smokingPolicy"
  | "identityRequirements";

type PolicyItemConfig = {
  key: PolicyKey;
  field: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  yesLabel: string;
  noLabel: string;
};

const POLICY_ITEMS: PolicyItemConfig[] = [
  {
    key: "childrenPolicy",
    field: "allowed",
    title: "Children welcome",
    description: "Families with children can stay at the property",
    icon: <Baby className="h-5 w-5" />,
    yesLabel: "Allowed",
    noLabel: "Not allowed",
  },
  {
    key: "petPolicy",
    field: "allowed",
    title: "Pets welcome",
    description: "Guests may bring pets during their stay",
    icon: <PawPrint className="h-5 w-5" />,
    yesLabel: "Allowed",
    noLabel: "Not allowed",
  },
  {
    key: "smokingPolicy",
    field: "allowed",
    title: "Smoking permitted",
    description: "Allowed in rooms or designated smoking areas",
    icon: <Cigarette className="h-5 w-5" />,
    yesLabel: "Allowed",
    noLabel: "Not allowed",
  },
  {
    key: "identityRequirements",
    field: "governmentIdRequired",
    title: "Government ID at check-in",
    description: "Guests must show a valid photo ID on arrival",
    icon: <ShieldCheck className="h-5 w-5" />,
    yesLabel: "Required",
    noLabel: "Optional",
  },
];

const COMMON_RULES = [
  "Quiet hours are observed from 10:00 PM to 7:00 AM.",
  "Parties, events, and loud gatherings are strictly prohibited.",
  "Unregistered visitors are not allowed in guest rooms.",
  "Early check-in and late check-out are subject to availability and additional charges.",
  "Extra guests beyond room capacity are subject to additional charges.",
  "Guests are responsible for any damage to hotel property during their stay.",
];

export function GuestPolicyFields({
  value,
  onChange,
  disabled = false,
}: {
  value: GuestPolicies;
  onChange: (value: GuestPolicies) => void;
  disabled?: boolean;
}) {
  const [showHouseRules, setShowHouseRules] = useState(false);
  const hasRules = Boolean(value.additionalHouseRules?.trim());

  const handleToggle = (
    key: PolicyKey,
    field: string,
    nextVal: boolean | null,
  ) => {
    onChange({
      ...value,
      [key]: { [field]: nextVal },
    });
  };

  return (
    <div className="space-y-3.5">
      {/* 4 Boolean Policies */}
      <div className="space-y-3">
        {POLICY_ITEMS.map((item) => {
          const currentObj = value[item.key] as
            | Record<string, boolean | null | undefined>
            | undefined;
          const currentVal =
            typeof currentObj?.[item.field] === "boolean"
              ? currentObj[item.field]
              : null;

          return (
            <div
              key={item.key}
              className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 transition-colors hover:border-slate-300 md:flex-row md:items-center md:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200/70 bg-slate-50 text-[#092442]">
                  {item.icon}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-snug text-[#092442]">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                    {item.description}
                  </p>
                </div>
              </div>

              {/* Segmented Buttons */}
              <div
                role="group"
                aria-label={item.title}
                className="grid w-full shrink-0 grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-slate-100 p-1 md:w-auto"
              >
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={currentVal === true}
                  onClick={() => handleToggle(item.key, item.field, true)}
                  className={`min-h-10 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap transition-all sm:px-3.5 ${
                    currentVal === true
                      ? "bg-[#092442] text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.yesLabel}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={currentVal === false}
                  onClick={() => handleToggle(item.key, item.field, false)}
                  className={`min-h-10 rounded-lg px-2.5 text-xs font-bold whitespace-nowrap transition-all sm:px-3.5 ${
                    currentVal === false
                      ? "bg-[#092442] text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.noLabel}
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={currentVal === null}
                  onClick={() => handleToggle(item.key, item.field, null)}
                  className={`min-h-10 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition-all sm:px-3.5 ${
                    currentVal === null
                      ? "bg-white text-slate-800 shadow-xs"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  Unspecified
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Minimum Check-in Age Card */}
      <div className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200/70 bg-slate-50 text-[#092442]">
            <UserCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-snug text-[#092442]">
              Minimum check-in age{" "}
              <span className="font-medium text-slate-400">(optional)</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Set the minimum age required for primary guests checking in.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {[
            { label: "18 years (Standard)", value: 18 },
            { label: "21 years", value: 21 },
            { label: "No minimum", value: null },
          ].map((preset) => {
            const active = (value.minimumCheckInAge ?? null) === preset.value;
            return (
              <button
                key={preset.label}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() =>
                  onChange({ ...value, minimumCheckInAge: preset.value })
                }
                className={`min-h-10 rounded-xl border px-3.5 text-xs font-bold transition-all sm:text-sm ${
                  active
                    ? "border-[#092442] bg-[#092442] text-white shadow-xs"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                {preset.label}
              </button>
            );
          })}

          <div className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs sm:text-sm">
            <span className="font-semibold text-slate-600">Custom:</span>
            <input
              type="number"
              min={18}
              max={100}
              disabled={disabled}
              placeholder="25"
              aria-label="Custom minimum check-in age in years"
              value={value.minimumCheckInAge ?? ""}
              onChange={(e) => {
                const val = e.target.value ? Number(e.target.value) : null;
                onChange({ ...value, minimumCheckInAge: val });
              }}
              className="w-14 text-center font-bold text-slate-900 outline-none"
            />
            <span className="font-medium text-slate-400">yrs</span>
          </div>
        </div>
      </div>

      {/* Additional House Rules */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white transition-all">
        <button
          type="button"
          onClick={() => setShowHouseRules((prev) => !prev)}
          aria-expanded={showHouseRules}
          className="flex min-h-14 w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-slate-50/60"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3.5">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200/70 bg-slate-50 text-[#092442]">
              <ScrollText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold leading-snug text-[#092442]">
                Additional house rules{" "}
                <span className="font-medium text-slate-400">(optional)</span>
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                Quiet hours, visitor rules, or check-in terms
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {hasRules ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                Added
              </span>
            ) : (
              <span className="hidden text-xs font-medium text-slate-400 sm:inline">
                None added
              </span>
            )}
            <span className="grid h-8 w-8 place-items-center rounded-lg text-slate-400">
              {showHouseRules ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </div>
        </button>

        {showHouseRules && (
          <div className="space-y-3.5 border-t border-slate-100 p-4 pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Zap className="h-3.5 w-3.5 text-[#c89b3c]" /> Quick-add common rules
              </p>
              <span className="text-xs font-semibold text-slate-400">
                {value.additionalHouseRules?.length ?? 0} / 2,000
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {COMMON_RULES.map((rule) => (
                <button
                  key={rule}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const current = value.additionalHouseRules
                      ? value.additionalHouseRules.trim()
                      : "";
                    if (current.includes(rule)) return;
                    const next = current ? `${current}\n• ${rule}` : `• ${rule}`;
                    onChange({
                      ...value,
                      additionalHouseRules: next.slice(0, 2000),
                    });
                  }}
                  className="min-h-9 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#092442] hover:bg-slate-100"
                >
                  + {rule.split(".")[0]}
                </button>
              ))}
            </div>

            <textarea
              disabled={disabled}
              rows={4}
              maxLength={2000}
              value={value.additionalHouseRules ?? ""}
              placeholder="Enter quiet hours, visitor policy, early check-in terms, or any special house rules..."
              onChange={(e) =>
                onChange({ ...value, additionalHouseRules: e.target.value })
              }
              className="w-full resize-y rounded-xl border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-[#092442] focus:ring-2 focus:ring-[#092442]/15"
            />
          </div>
        )}
      </div>
    </div>
  );
}
