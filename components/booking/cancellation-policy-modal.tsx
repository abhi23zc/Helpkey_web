"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import { CancellationPolicyEditor } from "./cancellation-policy-editor";
import type { TieredCancellationPolicy } from "@/lib/booking/cancellation-policy";

type PolicyInput = TieredCancellationPolicy | { templateId: string };

export function CancellationPolicyModal({
  open,
  onClose,
  templateUrl,
  initial,
  disabled,
  title = "Create cancellation policy",
  subtitle = "Set refund windows and charges guests see before booking.",
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  templateUrl?: string;
  initial?: TieredCancellationPolicy;
  disabled?: boolean;
  title?: string;
  subtitle?: string;
  onSave: (input: PolicyInput) => Promise<void>;
}) {
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <CancellationPolicyDialog
      onClose={onClose}
      templateUrl={templateUrl}
      initial={initial}
      disabled={disabled}
      title={title}
      subtitle={subtitle}
      onSave={onSave}
    />,
    document.body,
  );
}

function CancellationPolicyDialog({
  onClose,
  templateUrl,
  initial,
  disabled,
  title,
  subtitle,
  onSave,
}: {
  onClose: () => void;
  templateUrl?: string;
  initial?: TieredCancellationPolicy;
  disabled?: boolean;
  title: string;
  subtitle: string;
  onSave: (input: PolicyInput) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose, saving]);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-[#061224]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancellation-modal-title"
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200/90 bg-white text-[#061224] shadow-2xl sm:max-h-[90dvh] sm:max-w-2xl sm:rounded-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-b from-[#fbf8f1] to-white px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#e9ddc1] bg-[#f8f1e1] text-[#795819]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="cancellation-modal-title"
                className="text-base font-bold tracking-[-0.01em] text-[#061224] sm:text-lg"
              >
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close cancellation policy modal"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200/80 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-[#061224] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <CancellationPolicyEditor
            templateUrl={templateUrl}
            initial={initial}
            disabled={disabled}
            framed={false}
            onCancel={onClose}
            onSave={async (input) => {
              setSaving(true);
              try {
                await onSave(input);
              } finally {
                setSaving(false);
              }
            }}
          />
        </div>
      </section>
    </div>
  );
}
