"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import type { BadgeTone } from "./format";

export const FinanceNavigationContext = createContext<(navigate: () => void) => void>((navigate) => navigate());

const BADGE_CLASSES: Record<BadgeTone, string> = {
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
  gold: "border-[#e5c983] bg-[#fbf5e8] text-[#755a1a]",
  sky: "border-sky-200 bg-sky-50 text-sky-800",
  amber: "border-amber-300 bg-amber-50 text-amber-900",
  slate: "border-slate-200 bg-slate-100 text-slate-700",
  rose: "border-rose-200 bg-rose-50 text-rose-800",
  navy: "border-[#0a1f3c]/20 bg-[#0a1f3c] text-white",
};

export const BTN_BASE =
  "inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:bg-ivory-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600 disabled:cursor-not-allowed disabled:opacity-50";

export const BTN_PRIMARY =
  "inline-flex min-h-11 sm:min-h-10 items-center justify-center gap-2 rounded-xl border border-navy-900 bg-navy-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-600 disabled:cursor-not-allowed disabled:opacity-50";

export const INPUT_CLS =
  "min-h-11 sm:min-h-10 w-full min-w-0 max-w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none placeholder:text-muted focus:border-gold-600 focus:ring-2 focus:ring-gold-100 disabled:bg-slate-50";

export function StatusBadge({
  tone = "slate",
  icon = true,
  children,
}: {
  tone?: BadgeTone;
  icon?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${BADGE_CLASSES[tone]}`}
    >
      {icon && <ToneIcon tone={tone} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

function ToneIcon({ tone }: { tone: BadgeTone }) {
  switch (tone) {
    case "emerald":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />;
    case "gold":
    case "sky":
      return <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden />;
    case "amber":
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />;
    case "rose":
      return <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />;
    default:
      return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />;
  }
}

export function MetricCard({
  title,
  value,
  subtext,
  emphasis = "white",
  badge,
  action,
}: {
  title: string;
  value: string;
  subtext: string;
  emphasis?: "navy" | "gold" | "white";
  badge?: ReactNode;
  action?: ReactNode;
}) {
  const cls =
    emphasis === "navy"
      ? "border-navy-900 bg-navy-900 text-white"
      : emphasis === "gold"
        ? "border-[#e5c983] bg-[#fdfaf2] text-ink"
        : "border-line bg-white text-ink";
  const subCls = emphasis === "navy" ? "text-navy-300" : "text-muted";

  return (
    <div className={`flex min-w-0 flex-col justify-between rounded-2xl border p-4 sm:p-5 shadow-[0_4px_20px_rgba(11,31,58,0.04)] ${cls}`}>
      <div className="min-w-0">
        <p className={`text-xs font-semibold ${subCls}`}>{title}</p>
        <p className="mt-2 break-words text-2xl font-bold tracking-tight tabular-nums">{value}</p>
        {badge && <div className="mt-1.5 flex flex-wrap gap-1.5">{badge}</div>}
        <p className={`mt-1.5 text-xs leading-5 ${subCls}`}>{subtext}</p>
      </div>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorNotice({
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
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden />
        <div>
          <p className="font-semibold">Unable to load finance data</p>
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

export function EmptyNotice({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-white px-6 py-12 text-center">
      <h3 className="text-sm font-bold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-5 text-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Side panel on desktop, full-screen sheet on mobile. */
export function FinanceDrawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  const guarded = useContext(FinanceNavigationContext);
  const requestClose = () => guarded(onClose);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(requestClose);
  useEffect(() => {
    onCloseRef.current = requestClose;
  });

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
      if (document.querySelector("dialog:modal")) return;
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
        className="fixed inset-0 bg-navy-950/45 backdrop-blur-[2px]"
        onClick={requestClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex h-full w-full flex-col bg-white shadow-2xl ${
          wide ? "sm:max-w-[680px]" : "sm:max-w-[540px]"
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line bg-[#fbfaf7] px-5 py-4">
          <div className="min-w-0">
            {badge && <div className="mb-1.5">{badge}</div>}
            <h2 className="text-base font-bold text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close panel"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-muted hover:bg-ivory-50 hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

export function UnsavedChangesDialog({
  open,
  onStay,
  onDiscard,
}: {
  open: boolean;
  onStay: () => void;
  onDiscard: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [open]);
  return (
    <dialog ref={dialogRef} onCancel={(e) => { e.preventDefault(); onStay(); }} className="m-auto w-full max-w-md border-0 bg-transparent p-0 backdrop:bg-navy-950/50">
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-navy-950/50 backdrop-blur-[2px]"
        onClick={onStay}
        aria-hidden="true"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-fin-title"
        className="relative z-10 w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-amber-50 p-2.5 text-amber-800">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div>
            <h3 id="unsaved-fin-title" className="text-base font-bold text-ink">
              Discard unsaved edits?
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted">
              You have an edited form open. Leaving or switching hotels now will discard your unsubmitted changes.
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
    </dialog>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Loading admin finances">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-32 rounded-2xl border border-line bg-white p-5">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-4 h-7 w-28 rounded bg-slate-200" />
          </div>
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-line bg-white" />
    </div>
  );
}
