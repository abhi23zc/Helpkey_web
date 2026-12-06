import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ role: "owner", stored: {} as Record<string, { fingerprint: string }>, effective: {} as Record<string, unknown>, gstReview: null as string | null, bankVersion: 0, writes: 0 }));
vi.mock("@/lib/partner/pms/access", () => ({ propertyAccess: async () => ({ role: state.role, property: { status: "active", approvalStatus: "approved", ownerId: "owner" } }) }));
vi.mock("@/lib/finance-settings/property-policy", () => ({ resolveStoredFinance: async () => ({ effective: state.effective, gstReview: state.gstReview, context: { seller: null } }) }));
vi.mock("@/lib/firebase/admin", () => {
  const collection = (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) });
  return { adminDb: { collection, runTransaction: async (fn: (tx: unknown) => unknown) => fn({ get: async (ref: { path: string }) => ({ exists: ref.path.startsWith("hotelPrivateBanksV1/") && state.bankVersion > 0, get: (field: string) => { const [kind, key] = field.split("."); if (ref.path.startsWith("hotelPrivateBanksV1/")) return field === "ownerId" ? "owner" : field === "version" ? state.bankVersion : undefined; return ref.path.startsWith("ownerSetupReviewsV1/") ? state.stored[kind]?.[key as "fingerprint"] : undefined; } }), set: (_ref: unknown, value: Record<string, { fingerprint: string }>) => { state.writes++; Object.assign(state.stored, value); } }) } };
});

import { ownerSetupReviews } from "@/lib/partner/setup-reviews";

describe("owner finance setup reviews", () => {
  beforeEach(() => { state.role = "owner"; state.stored = {}; state.effective = {}; state.gstReview = null; state.bankVersion = 0; state.writes = 0; });
  it("records independent acknowledgements and invalidates only the changed section", async () => {
    const initial = await ownerSetupReviews("owner", "hotel");
    expect(initial.gst.reviewed).toBe(false);
    await ownerSetupReviews("owner", "hotel", { kind: "gst", fingerprint: initial.gst.fingerprint });
    await ownerSetupReviews("owner", "hotel", { kind: "terms", fingerprint: initial.terms.fingerprint });
    expect((await ownerSetupReviews("owner", "hotel")).terms.reviewed).toBe(true);
    state.effective.commissionBasisPoints = 1200;
    const changed = await ownerSetupReviews("owner", "hotel");
    expect(changed.gst.reviewed).toBe(true);
    expect(changed.terms.reviewed).toBe(false);
    await expect(ownerSetupReviews("owner", "hotel", { kind: "terms", fingerprint: initial.terms.fingerprint })).rejects.toMatchObject({ status: 409 });
    expect(state.writes).toBe(2);
  });
  it("requires bank details for payout review and invalidates it when they change", async () => {
    const initial = await ownerSetupReviews("owner", "hotel");
    expect(initial.payout.available).toBe(false);
    await expect(ownerSetupReviews("owner", "hotel", { kind: "payout", fingerprint: initial.payout.fingerprint })).rejects.toMatchObject({ status: 409 });
    state.bankVersion = 1;
    const available = await ownerSetupReviews("owner", "hotel");
    await ownerSetupReviews("owner", "hotel", { kind: "payout", fingerprint: available.payout.fingerprint });
    await ownerSetupReviews("owner", "hotel", { kind: "reports", fingerprint: available.reports.fingerprint });
    state.bankVersion = 2;
    const changed = await ownerSetupReviews("owner", "hotel");
    expect(changed.payout.reviewed).toBe(false);
    expect(changed.reports.reviewed).toBe(true);
  });
  it("rejects acknowledgement by a non-owner", async () => {
    state.role = "manager";
    await expect(ownerSetupReviews("manager", "hotel")).rejects.toMatchObject({ status: 403 });
    expect(state.writes).toBe(0);
  });
});
