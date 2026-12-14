import type { Policy } from "./domain";
import { roundedRatio } from "./calculations";

const optionForMode = { full: "full_online", deposit: "partial_advance", pay_at_property: "at_hotel" } as const;
export function paymentPlanError(policy: Policy, mode: string): string | null {
  if (!policy.paymentPolicyEnabled) return null;
  const option = optionForMode[mode as keyof typeof optionForMode];
  if (!option || !policy.guestPaymentOptions?.includes(option)) return "This rate plan permits a payment option forbidden by the hotel. Choose a permitted option in Guest payments.";
  if (mode === "deposit" && !policy.advance) return "Configure the hotel's fixed or percentage advance before using partial payment.";
  return null;
}
export function applyGuestPaymentPolicy<T extends { totalPaise: number; paymentMode: string; payableNowPaise: number; balanceDuePaise: number }>(price: T, policy: Policy): T {
  if (!policy.paymentPolicyEnabled && !(price.paymentMode === "deposit" && policy.advance)) return price;
  if (paymentPlanError(policy, price.paymentMode)) throw Error("HOTEL_PAYMENT_OPTION_NOT_AVAILABLE");
  if (!Number.isSafeInteger(price.totalPaise) || price.totalPaise < 0) throw Error("INVALID_MONEY");
  const advance = policy.advance;
  const payableNowPaise = price.paymentMode === "pay_at_property" ? 0 : price.paymentMode === "full" ? price.totalPaise :
    advance!.type === "fixed" ? Math.min(advance!.amountPaise, price.totalPaise) : roundedRatio(price.totalPaise, advance!.basisPoints);
  return { ...price, payableNowPaise, balanceDuePaise: price.totalPaise - payableNowPaise };
}

export function validateRateAdvance(policy: Policy, mode: string, supplied: number | undefined) {
  if (mode !== "deposit" || !policy.advance || supplied === undefined) return;
  if (policy.advance.type !== "percentage" || supplied !== policy.advance.basisPoints) throw new Error("HOTEL_ADVANCE_MANAGED");
}
