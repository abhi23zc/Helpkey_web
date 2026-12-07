import { z } from "zod";

// Each boundary ends the preceding tier. Boundaries are hours before arrival,
// ordered from furthest to nearest; the final tier also covers no-shows.
const chargeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("percent"), value: z.number().int().min(0).max(100) }).strict(),
  z.object({ type: z.literal("fixed"), value: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict(),
]);
export const tieredCancellationPolicySchema = z.object({
  version: z.literal(2),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(2000).default(""),
  boundariesHours: z.array(z.number().int().min(0).max(8760)).max(20),
  charges: z.array(chargeSchema).min(1).max(21),
}).strict().superRefine((policy, context) => {
  if (policy.charges.length !== policy.boundariesHours.length + 1 || policy.boundariesHours.some((hours, index) => index > 0 && hours >= policy.boundariesHours[index - 1])) {
    context.addIssue({ code: "custom", message: "Use distinct deadlines in descending order and one charge per time window." });
  }
});
export type TieredCancellationPolicy = z.infer<typeof tieredCancellationPolicySchema>;

export function readTieredPolicy(data: Record<string, unknown> | null | undefined) {
  if (data?.version !== 2) return null;
  return tieredCancellationPolicySchema.parse({
    version: 2, name: data.name, description: data.description,
    boundariesHours: data.boundariesHours, charges: data.charges,
  });
}

export function policySnapshot(data: Record<string, unknown> | null | undefined) {
  if (!data) return null;
  return readTieredPolicy(data) ?? {
    name: String(data.name ?? "Cancellation policy"),
    description: String(data.description ?? ""),
    refundableUntilHours: typeof data.refundableUntilHours === "number" && Number.isFinite(data.refundableUntilHours) ? data.refundableUntilHours : 0,
    cancellationFeePercent: typeof data.cancellationFeePercent === "number" && Number.isFinite(data.cancellationFeePercent) ? data.cancellationFeePercent : 0,
  };
}

export function cancellationTierIndex(policy: TieredCancellationPolicy, start: string, now: number) {
  const startMs = Date.parse(start);
  if (!Number.isFinite(startMs)) throw new Error("INVALID_CANCELLATION_INPUT");
  return policy.boundariesHours.filter(hours => now > startMs - hours * 3600_000).length;
}

export function tieredCancellationCharge(policy: TieredCancellationPolicy, startTimes: string[], totalPaise: number, now: number) {
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 0 || !Number.isFinite(now) || !startTimes.length) throw new Error("INVALID_CANCELLATION_INPUT");
  return Math.max(...startTimes.map(start => {
    const charge = policy.charges[cancellationTierIndex(policy, start, now)];
    const amount = charge.type === "fixed" ? charge.value : Number((BigInt(totalPaise) * BigInt(charge.value) + BigInt(50)) / BigInt(100));
    return Math.min(totalPaise, amount);
  }));
}

/** Calculate only the room's retained amount and refundable online balance.
 * Separately paid extras and property collections must be accounted for by the caller.
 */
export function tieredRoomRefund(input: {
  policy: TieredCancellationPolicy;
  startTimes: string[];
  roomTotalPaise: number;
  onlinePaidPaise: number;
  onlineRefundedPaise: number;
  onlineRefundPendingPaise: number;
  now: number;
}) {
  for (const value of [input.roomTotalPaise, input.onlinePaidPaise, input.onlineRefundedPaise, input.onlineRefundPendingPaise]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("INVALID_CANCELLATION_INPUT");
  }
  const chargePaise = tieredCancellationCharge(input.policy, input.startTimes, input.roomTotalPaise, input.now);
  const availablePaise = Math.max(0, input.onlinePaidPaise - input.onlineRefundedPaise - input.onlineRefundPendingPaise);
  return { chargePaise, refundPaise: Math.max(0, availablePaise - chargePaise) };
}

export function cancellationPolicyText(
  data: Record<string, unknown> | null | undefined,
  currency = "INR",
  startAt?: string | null,
  timezone = "Asia/Kolkata",
  savedDeadline?: string | null,
  exclusiveLegacy = false,
) {
  const tiered = readTieredPolicy(data);
  const start = Date.parse(startAt ?? "");
  const format = (time: number) => new Intl.DateTimeFormat("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone, timeZoneName: "short",
  }).format(time);
  const deadline = (hours: number) => Number.isFinite(start)
    ? format(start - hours * 3600_000)
    : hours === 0 ? "check-in" : `${hours}h before check-in`;
  if (tiered) {
    const money = new Intl.NumberFormat("en-IN", { style: "currency", currency });
    return tiered.charges.map((charge, index) => {
      const previous = tiered.boundariesHours[index - 1], next = tiered.boundariesHours[index];
      const window = previous === undefined ? next === undefined ? "Any time" : `Until and including ${deadline(next)}`
        : next === undefined ? `After ${deadline(previous)} (including no-shows)`
          : `After ${deadline(previous)} until and including ${deadline(next)}`;
      const fee = charge.value === 0 ? "no room cancellation fee"
        : charge.type === "percent" ? `${charge.value}% of the room booking total`
          : `${money.format(charge.value / 100)}, capped at the room booking total`;
      return `${window}: ${fee}.`;
    }).join(" ");
  }
  if (typeof data?.refundableUntilHours !== "number" || typeof data.cancellationFeePercent !== "number" || data.cancellationFeePercent >= 100) return "Non-refundable on guest cancellation.";
  const saved = Date.parse(savedDeadline ?? "");
  const calculated = start - data.refundableUntilHours * 3600_000;
  const cutoff = Number.isFinite(saved) && saved <= calculated ? format(saved) : deadline(data.refundableUntilHours);
  const timing = exclusiveLegacy ? "Before" : "Through";
  return `${timing} ${cutoff}: ${data.cancellationFeePercent}% cancellation fee on the booking total. Non-refundable after the refund window.`;
}
