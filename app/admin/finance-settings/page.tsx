import { redirect } from "next/navigation";
import { FinanceWorkspace } from "@/components/finance-settings/workspace";
import {
  buildUnifiedAdminFinanceUrl,
  isAdminUnifiedFinancesEnabled,
} from "@/lib/admin-finances/rollout";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string }>;
}) {
  const { propertyId } = await searchParams;
  if (isAdminUnifiedFinancesEnabled()) {
    redirect(buildUnifiedAdminFinanceUrl("finance-settings", { propertyId }));
  }
  return <FinanceWorkspace propertyId={propertyId} />;
}
