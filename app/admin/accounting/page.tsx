import { redirect } from "next/navigation";
import { AccountingWorkspace } from "@/components/accounting/workspace";
import {
  buildUnifiedAdminFinanceUrl,
  isAdminUnifiedFinancesEnabled,
} from "@/lib/admin-finances/rollout";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string; bookingId?: string }>;
}) {
  const { propertyId, bookingId } = await searchParams;
  if (isAdminUnifiedFinancesEnabled()) {
    redirect(buildUnifiedAdminFinanceUrl("accounting", { propertyId, bookingId }));
  }
  return <AccountingWorkspace propertyId={propertyId} />;
}
