import { redirect } from "next/navigation";
import { PayoutWorkspace } from "@/components/payouts/workspace";
import {
  buildUnifiedAdminFinanceUrl,
  isAdminUnifiedFinancesEnabled,
} from "@/lib/admin-finances/rollout";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string; payoutId?: string }>;
}) {
  const { propertyId, payoutId } = await searchParams;
  if (isAdminUnifiedFinancesEnabled()) {
    redirect(buildUnifiedAdminFinanceUrl("payouts", { propertyId, payoutId }));
  }
  return <PayoutWorkspace propertyId={propertyId} />;
}
