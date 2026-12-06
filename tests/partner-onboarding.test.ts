import { describe, expect, it } from "vitest";
import {
  savedLabel,
  validateOnboardingField,
} from "@/components/partner/partner-onboarding";

describe("partner onboarding helpers", () => {
  it("validates property name length constraints", () => {
    expect(validateOnboardingField("name", "")).toMatch(/at least 2 characters/i);
    expect(validateOnboardingField("name", "A")).toMatch(/at least 2 characters/i);
    expect(validateOnboardingField("name", "A".repeat(141))).toMatch(/140 characters/i);
    expect(validateOnboardingField("name", "The Sunrise Hotel")).toBe("");
  });

  it("validates property type selection", () => {
    expect(validateOnboardingField("propertyType", "")).toMatch(/Choose the property type/i);
    expect(validateOnboardingField("propertyType", "hotel")).toBe("");
  });

  it("formats saved timestamps using floor intervals", () => {
    const now = Date.parse("2026-12-04T10:00:00Z");
    expect(savedLabel(null, now)).toBe("Last edited recently");
    expect(savedLabel("not-a-date", now)).toBe("Last edited recently");
    expect(savedLabel("2026-12-04T09:59:20Z", now)).toBe("Last edited just now");
    expect(savedLabel("2026-12-04T09:15:00Z", now)).toBe("Last edited 45m ago");
    expect(savedLabel("2026-12-04T08:01:00Z", now)).toBe("Last edited 1h ago");
    expect(savedLabel("2026-12-02T12:00:00Z", now)).toBe("Last edited 1d ago");
  });
});
