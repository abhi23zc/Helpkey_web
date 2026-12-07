import { describe, expect, it } from "vitest";
import { tieredCancellationCharge, tieredCancellationPolicySchema, tieredRoomRefund } from "@/lib/booking/cancellation-policy";

const policy = tieredCancellationPolicySchema.parse({ version: 2, name: "Flexible", boundariesHours: [48, 24], charges: [{ type: "percent", value: 0 }, { type: "fixed", value: 25000 }, { type: "percent", value: 100 }] });
const start = "2026-12-20T08:30:00Z";
describe("tiered cancellation rules", () => {
  it("keeps the earlier tier at the exact deadline and caps fixed charges", () => {
    expect(tieredCancellationCharge(policy, [start], 100000, Date.parse("2026-12-18T08:29:59Z"))).toBe(0);
    expect(tieredCancellationCharge(policy, [start], 100000, Date.parse("2026-12-18T08:30:00Z"))).toBe(0);
    expect(tieredCancellationCharge(policy, [start], 100000, Date.parse("2026-12-18T08:30:00Z") + 1)).toBe(25000);
    expect(tieredCancellationCharge(policy, [start], 10000, Date.parse("2026-12-18T08:30:00Z") + 1)).toBe(10000);
    expect(tieredCancellationCharge(policy, [start], 100000, Date.parse("2026-12-19T08:30:00Z"))).toBe(25000);
    expect(tieredCancellationCharge(policy, [start], 100000, Date.parse("2026-12-19T08:30:00Z") + 1)).toBe(100000);
  });
  it("uses the highest charge across original and amended arrival times", () => {
    expect(tieredCancellationCharge(policy, [start, "2026-12-30T08:30:00Z"], 100000, Date.parse("2026-12-19T08:30:00Z") + 1)).toBe(100000);
  });
  it("checks every saved arrival when charges can decrease closer to check-in", () => {
    const nonMonotonic = { ...policy, charges: [policy.charges[0], policy.charges[2], policy.charges[0]] };
    expect(tieredCancellationCharge(nonMonotonic, [
      "2026-12-22T08:30:00Z",
      start,
      "2026-12-18T08:30:00Z",
    ], 100000, Date.parse("2026-12-18T12:00:00Z"))).toBe(100000);
  });
  it("rejects duplicate or unordered boundaries and missing windows", () => {
    expect(tieredCancellationPolicySchema.safeParse({ ...policy, boundariesHours: [24, 48] }).success).toBe(false);
    expect(tieredCancellationPolicySchema.safeParse({ ...policy, charges: policy.charges.slice(1) }).success).toBe(false);
  });
  it("accounts for prior refunds and caps retained amounts at online funds", () => {
    const data = { policy, startTimes: [start], roomTotalPaise: 100000, onlinePaidPaise: 50000, onlineRefundedPaise: 10000, onlineRefundPendingPaise: 5000, now: Date.parse("2026-12-18T08:30:00Z") + 1 };
    expect(tieredRoomRefund(data)).toEqual({ chargePaise: 25000, refundPaise: 10000 });
    expect(tieredRoomRefund({ ...data, onlinePaidPaise: 20000 })).toEqual({ chargePaise: 25000, refundPaise: 0 });
  });
});
