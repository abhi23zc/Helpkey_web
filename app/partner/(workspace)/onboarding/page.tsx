import { Suspense } from "react";
import { PartnerOnboarding } from "@/components/partner/partner-onboarding";

function OnboardingPageSkeleton() {
  return (
    <main className="min-h-screen bg-[var(--hk-background-warm)]">
      <div className="h-16 bg-[var(--hk-navy-strong)]" />
      <div className="mx-auto grid max-w-[1200px] gap-4 px-3 py-5 sm:px-4 lg:grid-cols-[minmax(0,1fr)_300px] lg:px-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:px-0">
        <div className="h-96 animate-pulse rounded-2xl border border-[var(--hk-border)] bg-white p-6" />
        <div className="h-72 animate-pulse rounded-2xl border border-[var(--hk-border)] bg-white p-6" />
      </div>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<OnboardingPageSkeleton />}>
      <PartnerOnboarding />
    </Suspense>
  );
}
