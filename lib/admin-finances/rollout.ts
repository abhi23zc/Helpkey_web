export type AdminFinanceRedirectTarget =
  | "accounting"
  | "payouts"
  | "dues"
  | "finance-settings"
  | "readiness";

/**
 * Server-side rollout switch for the unified `/admin/finances` workspace.
 * Enabled by default; set `ADMIN_UNIFIED_FINANCES=0` (or `false`) to roll back
 * cleanly to the legacy separate admin pages without touching financial data.
 */
export function isAdminUnifiedFinancesEnabled(): boolean {
  const flag = process.env.ADMIN_UNIFIED_FINANCES?.trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "off";
}

/** Keep direct unified links useful when navigation is rolled back. */
export function buildLegacyAdminFinanceUrl(params: Record<string, string | undefined>) {
  const tab = params.tab;
  const propertyId = params.propertyId;
  const path = tab === "settings" && propertyId
    ? `/admin/properties/${encodeURIComponent(propertyId)}/payout-readiness`
    : tab === "settings" || params.view === "settings"
      ? "/admin/finance-settings"
      : tab === "payouts" ? "/admin/payouts"
        : tab === "dues" ? "/admin/dues" : "/admin/accounting";
  const query = new URLSearchParams();
  for (const key of ["propertyId", "bookingId", "payoutId", "paymentId", "reportId"]) {
    if (params[key]) query.set(key, params[key]!);
  }
  return query.size ? `${path}?${query}` : path;
}

export function buildUnifiedAdminFinanceUrl(
  source: AdminFinanceRedirectTarget,
  params: {
    propertyId?: string | null;
    bookingId?: string | null;
    payoutId?: string | null;
    paymentId?: string | null;
    reportId?: string | null;
  } = {},
): string {
  const qs = new URLSearchParams();
  const pid = params.propertyId?.trim();

  if (pid) {
    qs.set("propertyId", pid);
    if (source === "accounting") {
      qs.set("tab", "bookings");
      if (params.bookingId) qs.set("bookingId", params.bookingId);
    } else if (source === "payouts") {
      qs.set("tab", "payouts");
      if (params.payoutId) qs.set("payoutId", params.payoutId);
    } else if (source === "dues") {
      qs.set("tab", "dues");
      if (params.reportId) qs.set("reportId", params.reportId);
      if (params.paymentId) qs.set("paymentId", params.paymentId);
    } else if (source === "finance-settings" || source === "readiness") {
      qs.set("tab", "settings");
    }
  } else {
    if (source === "finance-settings") {
      qs.set("view", "settings");
    } else if (source === "accounting" || source === "payouts" || source === "dues") {
      qs.set("view", "queue");
      if (source === "dues") qs.set("category", "payment_report");
      else if (source === "payouts") qs.set("category", "prepared_payout");
      else if (source === "accounting") qs.set("category", "accounting_evidence");
    }
  }

  const encoded = qs.toString();
  return encoded ? `/admin/finances?${encoded}` : "/admin/finances";
}
