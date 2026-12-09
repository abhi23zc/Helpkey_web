import { SiteHeader } from "@/components/shared/site-header";

export default function BookingCheckoutLoading() {
  return (
    <main className="hk-checkout min-h-screen bg-[var(--hk-ivory)] pb-24 text-[var(--hk-ink)] lg:pb-12">
      <SiteHeader showAudienceToggle={false} />
      <div className="mx-auto max-w-[1280px] px-4 pt-4 pb-12 sm:px-6 sm:pt-6 lg:px-10">
        <div className="mb-8 space-y-3">
          <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
          <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200/80" />
          <div className="mt-5 grid max-w-3xl grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-[60px] animate-pulse rounded-2xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          <div className="space-y-5 lg:col-span-8">
            <div className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="h-80 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
          <div className="hidden lg:col-span-4 lg:block">
            <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
        </div>
      </div>
    </main>
  );
}
