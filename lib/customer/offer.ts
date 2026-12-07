import { cancellationTierIndex, readTieredPolicy } from "@/lib/booking/cancellation-policy";
/** Public offer fields only; safe to share with browser components. */
export type CancellationTerms = { freeCancellation: boolean; deadline: string | null; feePercent: number | null; name: string | null; exclusive?: boolean };
export type SearchOffer = {
  roomTypeId: string; ratePlanId: string; roomName: string | null;
  beds: { bedType: string; count: number }[]; amenityCodes: string[];
  payableNowPaise?: number; balanceDuePaise?: number; totalPaise: number; subtotalPaise: number; taxPaise: number; taxBasisPoints?: number; customerFeePaise: number;
  breakfastIncluded: boolean; cancellation: CancellationTerms;
  startAt: string; endAt: string; timezone: string; nights: number; durationMinutes: number;
  bookingMode: "overnight" | "hourly"; validUntil: number;
};

export function cancellationTerms(policy: Record<string, unknown> | null | undefined, startAt: string, now = Date.now(), savedDeadline?: string | null): CancellationTerms {
  const tiered = readTieredPolicy(policy);
  if (tiered) {
    const start = Date.parse(startAt);
    if (!Number.isFinite(start) || now >= start) return { freeCancellation: false, deadline: null, feePercent: null, name: tiered.name };
    const tier = cancellationTierIndex(tiered, startAt, now);
    const charge = tiered.charges[tier];
    const next = tiered.charges.findIndex((item, index) => index > tier && item.value > 0);
    const deadline = next < 0 ? start : start - tiered.boundariesHours[next - 1] * 3600_000;
    return { freeCancellation: charge.value === 0, deadline: new Date(deadline).toISOString(), feePercent: charge.type === "percent" ? charge.value : null, name: tiered.name };
  }
  const hours = policy?.refundableUntilHours;
  const fee = policy?.cancellationFeePercent;
  const valid = Number.isInteger(hours) && Number(hours) >= 0 && Number.isInteger(fee) && Number(fee) >= 0 && Number(fee) <= 100;
  const calculatedDeadline = valid ? Date.parse(startAt) - Number(hours) * 3600_000 : NaN;
  const deadlineMs = savedDeadline && Number.isFinite(Date.parse(savedDeadline)) ? Math.min(calculatedDeadline, Date.parse(savedDeadline)) : calculatedDeadline;
  const deadline = Number.isFinite(deadlineMs) ? new Date(deadlineMs).toISOString() : null;
  return { freeCancellation: !!deadline && fee === 0 && (savedDeadline && Date.parse(savedDeadline) === deadlineMs ? now < deadlineMs : now <= deadlineMs), deadline, feePercent: valid ? Number(fee) : null, name: typeof policy?.name === "string" ? policy.name : null, ...(savedDeadline && Date.parse(savedDeadline) === deadlineMs ? { exclusive: true } : {}) };
}

export function cancellationLabel(terms: CancellationTerms, timezone: string, now = Date.now()) {
  if (!terms.freeCancellation || !terms.deadline || (terms.exclusive ? Date.parse(terms.deadline) <= now : Date.parse(terms.deadline) < now)) return null;
  return `Free cancellation until ${new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone, timeZoneName: "short" }).format(new Date(terms.deadline))}`;
}

export function guestScoreLabel(rating: number) {
  return rating >= 4.5 ? "Exceptional" : rating >= 4 ? "Very good" : rating >= 3.5 ? "Good" : rating >= 3 ? "Pleasant" : "Guest rating";
}

export function formatMoney(value: number | null, currency = "INR") {
  return value === null ? "Choose dates for price" : new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: value % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(value / 100);
}
