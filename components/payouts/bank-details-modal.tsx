"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Landmark,
  Loader2,
  Lock,
  Pencil,
  ShieldCheck,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api/client";
import { bankSchema } from "@/lib/payout-readiness/domain";
import type { readReadiness } from "@/lib/payout-readiness/service";

type BankView = Awaited<ReturnType<typeof readReadiness>>;

const emptyBank = {
  holderName: "",
  accountNumber: "",
  confirmation: "",
  ifsc: "",
  bankName: "",
};

const inputClass =
  "mt-1.5 min-h-11 w-full rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-sm font-medium text-[#061224] placeholder:text-slate-400 outline-none transition focus:border-[#c89b3c] focus:ring-2 focus:ring-[#c89b3c]/20 disabled:bg-slate-50 disabled:text-slate-500";

export function BankDetailsModal({
  open,
  onClose,
  propertyId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  propertyId: string;
  onSaved?: () => void;
}) {
  if (!open) return null;
  return (
    <BankDetailsDialog
      key={propertyId}
      propertyId={propertyId}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function BankDetailsDialog({
  onClose,
  propertyId,
  onSaved,
}: {
  onClose: () => void;
  propertyId: string;
  onSaved?: () => void;
}) {
  const endpoint = `/api/partner/properties/${encodeURIComponent(propertyId)}/bank-details`;
  const [data, setData] = useState<BankView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [bank, setBank] = useState(emptyBank);
  const [bankErrors, setBankErrors] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState("");
  const [showAccountInput, setShowAccountInput] = useState(false);

  const retryRef = useRef<{ payload: string; requestId: string } | null>(null);
  const opLock = useRef(false);
  const revealEpoch = useRef(0);
  const loadEpoch = useRef(0);
  const mounted = useRef(true);

  const hideAccount = useCallback(() => {
    revealEpoch.current += 1;
    setRevealed("");
  }, []);

  const refreshBankDetails = useCallback(async () => {
    const epoch = ++loadEpoch.current;
    try {
      const view = await apiFetch<BankView>(endpoint, { cache: "no-store" });
      if (!mounted.current || epoch !== loadEpoch.current) return;
      setData(view);
      setError("");
      if (!view.bank) {
        setEditing(true);
      }
    } catch (e) {
      if (!mounted.current || epoch !== loadEpoch.current) return;
      setError(e instanceof Error ? e.message : "Unable to load bank details.");
    } finally {
      if (mounted.current && epoch === loadEpoch.current) {
        setLoading(false);
      }
    }
  }, [endpoint]);

  useEffect(() => {
    mounted.current = true;
    const epoch = ++loadEpoch.current;
    const controller = new AbortController();
    apiFetch<BankView>(endpoint, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((view) => {
        if (!mounted.current || epoch !== loadEpoch.current) return;
        setData(view);
        setError("");
        if (!view.bank) setEditing(true);
      })
      .catch((e) => {
        if (
          controller.signal.aborted ||
          !mounted.current ||
          epoch !== loadEpoch.current
        )
          return;
        setError(
          e instanceof Error ? e.message : "Unable to load bank details.",
        );
      })
      .finally(() => {
        if (mounted.current && epoch === loadEpoch.current) setLoading(false);
      });

    window.addEventListener("blur", hideAccount);
    document.addEventListener("visibilitychange", hideAccount);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !opLock.current) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      mounted.current = false;
      revealEpoch.current += 1;
      loadEpoch.current += 1;
      controller.abort();
      window.removeEventListener("blur", hideAccount);
      document.removeEventListener("visibilitychange", hideAccount);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [endpoint, hideAccount, onClose]);

  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(hideAccount, 30_000);
    return () => clearTimeout(timer);
  }, [revealed, hideAccount]);

  async function handleReveal() {
    if (!data || opLock.current) return;
    opLock.current = true;
    const epoch = ++revealEpoch.current;
    setBusy(true);
    setError("");
    try {
      const r = await apiFetch<{ accountNumber: string }>(
        `${endpoint}/reveal`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedBankVersion: data.bankVersion }),
          cache: "no-store",
        },
      );
      if (
        mounted.current &&
        epoch === revealEpoch.current &&
        document.visibilityState === "visible"
      ) {
        setRevealed(r.accountNumber);
      }
    } catch (e) {
      if (mounted.current && epoch === revealEpoch.current) {
        setError(
          e instanceof Error ? e.message : "Unable to reveal account number.",
        );
      }
    } finally {
      opLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!data || opLock.current) return;

    const normalized = {
      ...bank,
      ifsc: bank.ifsc.trim().toUpperCase(),
    };
    const parsed = bankSchema.safeParse(normalized);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !nextErrors[key]) nextErrors[key] = issue.message;
      }
      setBankErrors(nextErrors);
      setError("Please review the highlighted fields below.");
      return;
    }

    opLock.current = true;
    setBankErrors({});
    setError("");
    setNotice("");
    hideAccount();

    const payloadObj = {
      action: "bank",
      bank: parsed.data,
      expectedVersion: data.version,
    };
    const payload = JSON.stringify(payloadObj);
    if (retryRef.current?.payload !== payload) {
      retryRef.current = { payload, requestId: crypto.randomUUID() };
    }

    setBusy(true);
    try {
      await apiFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payloadObj,
          requestId: retryRef.current.requestId,
        }),
        cache: "no-store",
      });
      retryRef.current = null;
      if (!mounted.current) return;
      setBank(emptyBank);
      setShowAccountInput(false);
      setEditing(false);
      setNotice("Payout bank details updated.");
      await refreshBankDetails();
      onSaved?.();
    } catch (e) {
      if (!mounted.current) return;
      setError(
        e instanceof Error
          ? e.message
          : "Could not save bank details. Please try again.",
      );
    } finally {
      opLock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const hasSavedBank = Boolean(data?.bank);
  const showForm = hasSavedBank ? editing : Boolean(data);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#061224]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="bank-modal-title"
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200/90 bg-white text-[#061224] shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-b from-[#fbf8f1] to-white px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#e9ddc1] bg-[#f8f1e1] text-[#795819]">
              <Landmark className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="bank-modal-title"
                className="text-base font-bold tracking-[-0.01em] text-[#061224] sm:text-lg"
              >
                Payout bank account
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Settlement account for hotel payouts
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close bank details"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200/80 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-[#061224] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-800 sm:text-sm"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-900 sm:text-sm"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {loading && !data ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#c89b3c]" />
              <p className="text-sm text-slate-500">Loading bank details…</p>
            </div>
          ) : !data ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-8 text-center">
              <p className="text-sm text-slate-600">
                Could not load your bank account information.
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void refreshBankDetails();
                }}
                className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-[#061224] hover:bg-slate-50"
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              {!data.storageAvailable && (
                <div className="rounded-xl border border-amber-200 bg-[#fbf5e8] px-4 py-3 text-xs leading-5 text-[#5c4514]">
                  Bank details cannot be saved or revealed right now. Contact
                  Helpkey support. Existing payouts can continue.
                </div>
              )}

              {/* Saved Summary View */}
              {hasSavedBank && !showForm && data.bank && (
                <div className="space-y-4">
                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/90 bg-slate-50/50">
                    <div className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-medium text-slate-500">
                        Account holder
                      </span>
                      <span className="text-sm font-semibold text-[#061224]">
                        {data.bank.holderName}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-medium text-slate-500">
                        Bank name
                      </span>
                      <span className="text-sm font-semibold text-[#061224]">
                        {data.bank.bankName}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="min-w-0">
                        <span className="block text-xs font-medium text-slate-500">
                          Account number
                        </span>
                        <span className="mt-0.5 block font-mono text-sm font-semibold tracking-wider text-[#061224]">
                          {revealed || data.bank.maskedAccount}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !data.storageAvailable}
                        onClick={() =>
                          revealed ? hideAccount() : void handleReveal()
                        }
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#061224] transition hover:bg-slate-50 disabled:opacity-50"
                      >
                        {revealed ? (
                          <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                        ) : (
                          <Eye className="h-3.5 w-3.5 text-[#c89b3c]" />
                        )}
                        {revealed ? "Hide" : "Reveal"}
                      </button>
                    </div>
                    <div className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-xs font-medium text-slate-500">
                        IFSC code
                      </span>
                      <span className="font-mono text-sm font-semibold uppercase text-[#061224]">
                        {data.bank.ifsc}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-500">
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#9a6b18]"
                      aria-hidden="true"
                    />
                    <span>
                      Stored encrypted. Only the property owner and authorized
                      Helpkey admins can access these details.
                    </span>
                  </div>
                </div>
              )}

              {/* Add / Edit Bank Form */}
              {showForm && (
                <form
                  id="bank-details-modal-form"
                  autoComplete="off"
                  onSubmit={(e) => void handleSave(e)}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="modal-bank-holderName"
                      className="block text-xs font-semibold text-[#061224]"
                    >
                      Account holder name
                    </label>
                    <input
                      id="modal-bank-holderName"
                      type="text"
                      autoComplete="off"
                      required
                      maxLength={160}
                      disabled={busy}
                      placeholder="Legal account holder or business name"
                      aria-invalid={!!bankErrors.holderName}
                      className={inputClass}
                      value={bank.holderName}
                      onChange={(e) => {
                        setBank({ ...bank, holderName: e.target.value });
                        setBankErrors((old) => ({ ...old, holderName: "" }));
                      }}
                    />
                    {bankErrors.holderName && (
                      <p className="mt-1 text-xs font-medium text-rose-700">
                        {bankErrors.holderName}
                      </p>
                    )}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="modal-bank-accountNumber"
                          className="block text-xs font-semibold text-[#061224]"
                        >
                          Account number
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowAccountInput((s) => !s)}
                          className="text-[11px] font-semibold text-[#795819] hover:text-[#061224]"
                        >
                          {showAccountInput ? "Hide" : "Show"}
                        </button>
                      </div>
                      <input
                        id="modal-bank-accountNumber"
                        type={showAccountInput ? "text" : "password"}
                        inputMode="numeric"
                        autoComplete="off"
                        required
                        maxLength={24}
                        disabled={busy}
                        placeholder="6–24 digits"
                        aria-invalid={!!bankErrors.accountNumber}
                        className={`${inputClass} font-mono`}
                        value={bank.accountNumber}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          setBank({ ...bank, accountNumber: digits });
                          setBankErrors((old) => ({
                            ...old,
                            accountNumber: "",
                          }));
                        }}
                      />
                      {bankErrors.accountNumber && (
                        <p className="mt-1 text-xs font-medium text-rose-700">
                          {bankErrors.accountNumber}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="modal-bank-confirmation"
                        className="block text-xs font-semibold text-[#061224]"
                      >
                        Confirm account number
                      </label>
                      <input
                        id="modal-bank-confirmation"
                        type={showAccountInput ? "text" : "password"}
                        inputMode="numeric"
                        autoComplete="off"
                        required
                        maxLength={24}
                        disabled={busy}
                        placeholder="Re-enter account number"
                        aria-invalid={!!bankErrors.confirmation}
                        className={`${inputClass} font-mono`}
                        value={bank.confirmation}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          setBank({ ...bank, confirmation: digits });
                          setBankErrors((old) => ({
                            ...old,
                            confirmation: "",
                          }));
                        }}
                      />
                      {bankErrors.confirmation && (
                        <p className="mt-1 text-xs font-medium text-rose-700">
                          {bankErrors.confirmation}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="modal-bank-ifsc"
                        className="block text-xs font-semibold text-[#061224]"
                      >
                        IFSC code
                      </label>
                      <input
                        id="modal-bank-ifsc"
                        type="text"
                        autoComplete="off"
                        required
                        maxLength={11}
                        disabled={busy}
                        placeholder="e.g. HDFC0001234"
                        aria-invalid={!!bankErrors.ifsc}
                        className={`${inputClass} font-mono uppercase`}
                        value={bank.ifsc}
                        onChange={(e) => {
                          setBank({
                            ...bank,
                            ifsc: e.target.value
                              .toUpperCase()
                              .replace(/[^A-Z0-9]/g, ""),
                          });
                          setBankErrors((old) => ({ ...old, ifsc: "" }));
                        }}
                      />
                      {bankErrors.ifsc && (
                        <p className="mt-1 text-xs font-medium text-rose-700">
                          {bankErrors.ifsc}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="modal-bank-bankName"
                        className="block text-xs font-semibold text-[#061224]"
                      >
                        Bank name
                      </label>
                      <input
                        id="modal-bank-bankName"
                        type="text"
                        autoComplete="off"
                        required
                        maxLength={160}
                        disabled={busy}
                        placeholder="e.g. HDFC Bank"
                        aria-invalid={!!bankErrors.bankName}
                        className={inputClass}
                        value={bank.bankName}
                        onChange={(e) => {
                          setBank({ ...bank, bankName: e.target.value });
                          setBankErrors((old) => ({ ...old, bankName: "" }));
                        }}
                      />
                      {bankErrors.bankName && (
                        <p className="mt-1 text-xs font-medium text-rose-700">
                          {bankErrors.bankName}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-[11px] leading-4 text-slate-500">
                    <Lock
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9a6b18]"
                      aria-hidden="true"
                    />
                    <span>
                      Your account number is encrypted before saving and masked
                      everywhere across Helpkey.
                    </span>
                  </div>
                </form>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {data && (
          <footer className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end sm:px-6">
            {showForm ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (hasSavedBank) {
                      setEditing(false);
                      setBank(emptyBank);
                      setBankErrors({});
                      setError("");
                    } else {
                      onClose();
                    }
                  }}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="bank-details-modal-form"
                  disabled={busy || !data.storageAvailable}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0d2240] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {busy ? "Saving…" : "Save bank details"}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 sm:w-auto"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={busy || !data.storageAvailable}
                  onClick={() => {
                    hideAccount();
                    setBankErrors({});
                    setError("");
                    setNotice("");
                    setEditing(true);
                  }}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#061224] px-4 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0d2240] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c89b3c] disabled:opacity-50 sm:w-auto"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#c89b3c]" />
                  Update bank details
                </button>
              </>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}
