import { describe, expect, it } from "vitest";
import { hasSubmittedOnboarding, onboardingDestination } from "@/lib/partner/onboarding-access";

describe("partner onboarding access", () => {
  it("keeps an unsubmitted draft in onboarding", () => {
    const draft = { id: "draft 1", status: "draft", approvalStatus: "not_submitted", submittedAt: null };
    expect(hasSubmittedOnboarding(draft)).toBe(false);
    expect(onboardingDestination(draft)).toBe("/partner/onboarding?propertyId=draft%201");
  });
  it("allows submitted and older reviewed properties, including changes requested", () => {
    expect(hasSubmittedOnboarding({ id: "1", status: "draft", submittedAt: "2026-01-01" })).toBe(true);
    for (const approvalStatus of ["pending", "approved", "changes_requested", "rejected"]) {
      expect(hasSubmittedOnboarding({ id: "1", approvalStatus })).toBe(true);
    }
    expect(hasSubmittedOnboarding({ id: "1", status: "active" })).toBe(true);
  });
  it("sends accounts without properties to onboarding", () => {
    expect(onboardingDestination()).toBe("/partner/onboarding");
  });
});
