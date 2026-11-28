import { redirect } from "next/navigation";
import { DuesWorkspace } from "@/components/dues/workspace";
import {
  buildUnifiedAdminFinanceUrl,
  isAdminUnifiedFinancesEnabled,
} from "@/lib/admin-finances/rollout";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    propertyId?: string;
    paymentId?: string;
    reportId?: string;
  }>;
}) {
  const { propertyId, paymentId, reportId } = await searchParams;
  if (isAdminUnifiedFinancesEnabled()) {
    redirect(
      buildUnifiedAdminFinanceUrl("dues", { propertyId, paymentId, reportId }),
    );
  }
  return <DuesWorkspace propertyId={propertyId} />;
}
