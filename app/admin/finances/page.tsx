import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AdminFinancesWorkspace } from "@/components/admin-finances/admin-finances-workspace";
import { buildLegacyAdminFinanceUrl, isAdminUnifiedFinancesEnabled } from "@/lib/admin-finances/rollout";

export default async function AdminFinancesPage({ searchParams }: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  if (!isAdminUnifiedFinancesEnabled()) {
    const params = await searchParams;
    redirect(buildLegacyAdminFinanceUrl(Object.fromEntries(Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]))));
  }
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-2xl border border-line bg-white p-6" />
      }
    >
      <AdminFinancesWorkspace />
    </Suspense>
  );
}
