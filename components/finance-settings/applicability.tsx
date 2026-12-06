"use client";
import { useId } from "react";

/**
 * A native checkbox styled as a switch. Keeping the input native means
 * keyboard users and Playwright both get real `role="switch"` semantics.
 */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`relative inline-flex shrink-0 items-center ${
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
      }`}
    >
      <input
        type="checkbox"
        role="switch"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-amber-600"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5"
      />
    </label>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
  error,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">{label}</p>
        {description && (
          <p className="mt-1 text-xs leading-5 text-slate-600">{description}</p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-xs leading-5 text-rose-800">
            {error}
          </p>
        )}
      </div>
      <ToggleSwitch
        checked={checked}
        onChange={onChange}
        label={label}
        disabled={disabled}
      />
    </div>
  );
}

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  description?: string;
};

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-2 sm:grid-cols-3"
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <label
            key={option.value}
            className={`relative flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl border px-3 py-2 text-center text-sm transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-amber-600 ${
              selected
                ? "border-[#0b2038] bg-[#0b2038] font-semibold text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            } ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
            <span>{option.label}</span>
            {option.description && (
              <span
                className={`mt-0.5 text-xs font-normal leading-4 ${
                  selected ? "text-slate-200" : "text-slate-500"
                }`}
              >
                {option.description}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}

/**
 * Three-state control for hotel terms that may inherit a global value.
 * `undefined` means "use global"; `true` / `false` are explicit hotel choices.
 */
export function ApplicabilityControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value: unknown;
  onChange: (value: boolean | undefined) => void;
}) {
  return (
    <SegmentedControl
      label={label}
      value={value === true ? "applies" : value === false ? "off" : "inherit"}
      options={[
        { value: "inherit", label: "Use global" },
        { value: "applies", label: "Applies" },
        { value: "off", label: "Does not apply" },
      ]}
      onChange={(next) =>
        onChange(next === "inherit" ? undefined : next === "applies")
      }
    />
  );
}

export function BooleanStatus({ value }: { value: unknown }) {
  if (value === true)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
        Applies
      </span>
    );
  if (value === false)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-400" />
        Does not apply
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
      Not configured
    </span>
  );
}

/**
 * Quick-toggle used by the read-only summary cards. The switch is enough for
 * binary terms; inherited hotel terms also get a small “Use global” reset so
 * the quick action never permanently hides the inheritance choice.
 */
export function SummaryApplicability({
  label,
  value,
  editable,
  saving = false,
  busy = false,
  overridden = false,
  onToggle,
  onUseGlobal,
}: {
  label: string;
  value: unknown;
  editable: boolean;
  saving?: boolean;
  busy?: boolean;
  overridden?: boolean;
  onToggle?: (next: boolean) => void;
  onUseGlobal?: () => void;
}) {
  if (!editable) return <BooleanStatus value={value} />;
  const state =
    value === true
      ? "Applies"
      : value === false
        ? "Does not apply"
        : "Not configured";
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleSwitch
          checked={value === true}
          onChange={(next) => onToggle?.(next)}
          label={label}
          disabled={saving || busy}
        />
        <span
          className={`text-xs font-medium ${
            value === true
              ? "text-emerald-800"
              : value === false
                ? "text-slate-600"
                : "text-amber-900"
          }`}
        >
          {saving ? "Saving…" : state}
        </span>
      </div>
      {overridden && onUseGlobal && (
        <button
          type="button"
          onClick={onUseGlobal}
          disabled={saving || busy}
          className="text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-4 hover:text-slate-900 disabled:opacity-50"
        >
          Use global
        </button>
      )}
    </div>
  );
}
