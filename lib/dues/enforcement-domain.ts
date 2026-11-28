import type { Policy } from "../finance-settings/domain";
export type EnforcementBalance = {
  activatedAt: string; countedPaise: number; limitReachedAt: string | null;
};
export function countsTowardLimit(confirmedAt: string | null, activatedAt: string) {
  return !!confirmedAt && Number.isFinite(Date.parse(confirmedAt)) && Date.parse(confirmedAt) > Date.parse(activatedAt);
}
export function duesRestriction(policy: Policy, balance: EnforcementBalance | null, now = new Date()) {
  if (!policy.duesEnforcementEnabled || !balance || policy.duesLimit?.type !== "limited") return { level: "inactive" as const, allowDeferred: true, allowPrepaid: true, action: null };
  if (!Number.isFinite(Date.parse(balance.activatedAt)) || (balance.limitReachedAt !== null && !Number.isFinite(Date.parse(balance.limitReachedAt)))) throw Error("INVALID_DUES_ENFORCEMENT_BALANCE");
  if (!Number.isSafeInteger(balance.countedPaise) || balance.countedPaise < 0) throw Error("INVALID_DUES_ENFORCEMENT_BALANCE");
  const atLimit = balance.countedPaise >= policy.duesLimit.amountPaise;
  if (!atLimit) return { level: policy.duesWarningPaise !== undefined && balance.countedPaise >= policy.duesWarningPaise ? "warning" as const : "clear" as const, allowDeferred: true, allowPrepaid: true, action: null };
  const graceExpired = !balance.limitReachedAt || now.getTime() >= Date.parse(balance.limitReachedAt) + (policy.duesGraceDays ?? 0) * 86400000;
  return { level: graceExpired ? "paused" as const : "prepaid_only" as const, allowDeferred: false, allowPrepaid: !graceExpired, action: "Allocate a verified hotel payment to counted bookings so counted dues fall below the limit." };
}
