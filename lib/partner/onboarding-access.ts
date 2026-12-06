export type OnboardingAccessProperty = {
  id: string;
  status?: string;
  approvalStatus?: string;
  submittedAt?: string | null;
};

// Older listings may predate submittedAt; their review state is evidence of submission.
export function hasSubmittedOnboarding(property: OnboardingAccessProperty): boolean {
  return Boolean(property.submittedAt) ||
    ["pending", "approved", "changes_requested", "rejected"].includes(property.approvalStatus ?? "") ||
    ["pending_review", "active"].includes(property.status ?? "");
}

export function onboardingDestination(property?: OnboardingAccessProperty): string {
  return property ? `/partner/onboarding?propertyId=${encodeURIComponent(property.id)}` : "/partner/onboarding";
}
