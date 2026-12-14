import type { Offering, StayRequest } from "@/lib/stay/contracts";
import { cancellationPolicyText } from "@/lib/booking/cancellation-policy";

export type CheckoutQuote = {
  availableCustomizations: Offering[];
  customizations: StayRequest[];
  extrasTotalPaise: number;
  includedAmenities: {
    roomAmenities: { code: string; label: string }[];
    propertyAmenities: { code: string; label: string }[];
    rateInclusions: { code: string; label: string }[];
  };
  bookingMode: "overnight" | "hourly";
  pricingModel: "nightly" | "duration" | "package" | "per_hour";
  durationMinutes: number;
  billedHours: number;
  startAt: string;
  arrivalTime: string;
  departureTime: string;
  balanceDuePaise: number;
  timezone: string;
  currency: string;
  roomType: { name: string };
  ratePlan: {
    name: string;
    paymentMode: "full" | "deposit" | "pay_at_property";
  };
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  infants: number;
  subtotalPaise: number;
  taxPaise: number;
  customerFeePaise: number;
  totalPaise: number;
  payableNowPaise: number;
  cancellationPolicy: {
    name: string;
    description: string;
    refundableUntilHours: number;
    cancellationFeePercent: number;
  } | null;
  quotedAt: string;
  expiresAt: string;
  fingerprint: string;
};

export function shortCheckoutDate(value: string) {
  if (!value) return "-";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function formatDurationStayLabel(durationMinutes: number) {
  const hours = durationMinutes / 60;
  return Number.isInteger(hours)
    ? `${hours}h stay`
    : `${hours.toFixed(1)}h stay`;
}

export function formatClock12h(hhmm: string) {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return hhmm;
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${mStr} ${period}`;
}

export function resolveCancellationDisplay(
  policy: CheckoutQuote["cancellationPolicy"],
  currency: string,
  startAt?: string | null,
  timezone = "Asia/Kolkata",
) {
  if (!policy) {
    return {
      title: "Non-refundable cancellation",
      text: "This booking and its paid extras are non-refundable on customer cancellation.",
    };
  }
  const text = cancellationPolicyText(policy, currency, startAt, timezone);
  const nonRefundable =
    text === "Non-refundable on guest cancellation." ||
    policy.cancellationFeePercent >= 100;
  return {
    title: nonRefundable
      ? "Non-refundable cancellation"
      : `${policy.name} cancellation`,
    text,
  };
}
