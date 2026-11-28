import { redirect } from "next/navigation";
import { ReadinessWorkspace } from "@/components/payouts/readiness-workspace";
import {
  buildUnifiedAdminFinanceUrl,
  isAdminUnifiedFinancesEnabled,
} from "@/lib/admin-finances/rollout";

export default async function Page({
  params,
}: {
  params: Promise<{ propertyId: string }>;
}) {
  const { propertyId } = await params;
  if (isAdminUnifiedFinancesEnabled()) {
    redirect(buildUnifiedAdminFinanceUrl("readiness", { propertyId }));
  }
  return <ReadinessWorkspace key={propertyId} propertyId={propertyId} />;
}
