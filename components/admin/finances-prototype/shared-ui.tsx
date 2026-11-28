"use client";

import { useEffect, useRef, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";

export type BadgeTone = "emerald" | "gold" | "sky" | "amber" | "slate" | "rose" | "navy";

const BADGE_CLASSES: Record<BadgeTone, string> = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  gold: "border-[#e5c983] bg-[#fbf5e8] text-[#755a1a]",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  slate: "border-slate-200 bg-slate-100 text-slate-700",
  rose: "border-rose-200 bg-rose-50 text-rose-800",
  navy: "border-[#0b2038]/20 bg-[#0b2038] text-white",
};

export function StatusBadge({
  tone = "slate",
  icon,
  children,
}: {
  tone?: BadgeTone;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${BADGE_CLASSES[tone]}`}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
}

export function ToneIcon({ tone }: { tone: BadgeTone }) {
  switch (tone) {
    case "emerald":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />;
    case "gold":
    case "sky":
      return <Clock3 className="h-3.5 w-3.5 shrink-0" />;
    case "amber":
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" />;
    case "rose":
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" />;
    default:
      return <Info className="h-3.5 w-3.5 shrink-0" />;
  }
}

export const BTN_BASE =
  "inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-[#e6e2da] bg-white px-4 py-2 text-sm font-semibold text-[#111827] transition hover:bg-[#f7f4ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c6973e] disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_PRIMARY =
  "inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-[#0a1f3c] bg-[#0a1f3c] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#102b52] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c6973e] disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_GOLD =
  "inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-[#c6973e]/40 bg-[#fbf3df] px-4 py-2 text-sm font-semibold text-[#755a1a] transition hover:bg-[#f6e8c3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c6973e] disabled:cursor-not-allowed disabled:opacity-50";

export const INPUT_CLS =
  "min-h-11 sm:min-h-10 w-full rounded-xl border border-[#e6e2da] bg-white px-3 py-2 text-sm text-[#111827] outline-none placeholder:text-[#6b7280] focus:border-[#c6973e] focus:ring-2 focus:ring-[#fbf3df] disabled:bg-slate-50";

export function MetricCard({
  title,
  value,
  subtext,
  badge,
  highlight = "white",
  onClick,
  actionLabel,
}: {
  title: string;
  value: string;
  subtext: string;
  badge?: ReactNode;
  highlight?: "navy" | "gold" | "white";
  onClick?: () => void;
  actionLabel?: string;
}) {
  const cardCls =
    highlight === "navy"
      ? "border-[#0a1f3c] bg-[#0a1f3c] text-white"
      : highlight === "gold"
        ? "border-[#e5c983] bg-[#fdfaf2] text-[#111827]"
        : "border-[#e6e2da] bg-white text-[#111827]";

  const subCls = highlight === "navy" ? "text-[#b5c7ea]" : "text-[#5b6472]";

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)] ${cardCls}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <p className={`text-xs font-semibold uppercase tracking-wide ${subCls}`}>
            {title}
          </p>
          {badge}
        </div>
        <p className="mt-2.5 text-2xl font-bold tracking-tight tabular-nums sm:text-[26px]">
          {value}
        </p>
        <p className={`mt-1.5 text-xs leading-5 ${subCls}`}>{subtext}</p>
      </div>
      {onClick && actionLabel && (
        <button
          type="button"
          onClick={onClick}
          className={`mt-3 inline-flex w-fit items-center gap-1 text-xs font-semibold underline-offset-4 hover:underline ${
            highlight === "navy" ? "text-[#fed88b]" : "text-[#0a1f3c]"
          }`}
        >
          {actionLabel} →
        </button>
      )}
    </div>
  );
}

export function AdvancedSection({
  title,
  summary,
  children,
}: {
  title: string;
  summary: string;
  children: ReactNode;
}) {
  return (
    <details className="rounded-xl border border-dashed border-[#c4c6ce] bg-[#f9f8f5] p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-[#5b6472] [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="ml-auto font-normal normal-case text-[#5b6472]">
          {summary}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0" />
      </summary>
      <div className="mt-3 border-t border-[#e6e2da] pt-3">{children}</div>
    </details>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
        <div>
          <p className="font-semibold">Unable to complete request</p>
          <p className="text-xs text-rose-800">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className={BTN_BASE}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-[#e6e2da] bg-white px-6 py-12 text-center">
      <h3 className="text-sm font-bold text-[#111827]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-5 text-[#5b6472]">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/**
 * Accessible side panel on desktop, full-screen sheet on mobile.
 * Supports Escape, Tab focus trap, and restoring focus to the opener on close.
 */
export function PrototypeDrawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => {
      panelRef.current
        ?.querySelector<HTMLElement>(
          "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']",
        )
        ?.focus({ preventScroll: true });
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab") {
        const els = [
          ...(panelRef.current?.querySelectorAll<HTMLElement>(
            "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex='0']",
          ) ?? []),
        ].filter((el) => el.getClientRects().length > 0);
        if (!els.length) return;
        const first = els[0];
        const last = els[els.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      if (opener && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[#06142b]/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex h-full w-full flex-col bg-white shadow-2xl ${
          wide ? "sm:max-w-[680px]" : "sm:max-w-[560px]"
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e6e2da] bg-[#fbfaf7] px-5 py-4">
          <div className="min-w-0">
            {badge && <div className="mb-1.5">{badge}</div>}
            <h2 className="text-base font-bold text-[#111827]">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#5b6472]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e6e2da] bg-white text-[#5b6472] hover:bg-[#f7f4ee] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>

        {footer && (
          <div className="border-t border-[#e6e2da] bg-[#fbfaf7] px-5 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function UnsavedChangesModal({
  open,
  contextLabel,
  onStay,
  onDiscard,
}: {
  open: boolean;
  contextLabel: string;
  onStay: () => void;
  onDiscard: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#06142b]/55 backdrop-blur-[2px]"
        onClick={onStay}
        aria-hidden="true"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-title"
        className="relative z-10 w-full max-w-md rounded-2xl border border-[#e6e2da] bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-amber-50 p-2.5 text-amber-800">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h3 id="unsaved-title" className="text-base font-bold text-[#111827]">
              Discard unsaved finance changes?
            </h3>
            <p className="mt-1.5 text-xs leading-5 text-[#5b6472]">
              You have unsubmitted edits in <strong>{contextLabel}</strong>. Leaving now will discard your draft entries.
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onStay} className={BTN_BASE}>
            Keep editing
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-rose-700 bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800"
          >
            Discard changes
          </button>
        </div>
      </div>
    </div>
  );
}
