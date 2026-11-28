import { PrivateIdentityBoundary } from "@/components/auth/private-identity-boundary";
import { AdminShell } from "@/components/admin/dashboard/admin-shell";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { isAdminUnifiedFinancesEnabled } from "@/lib/admin-finances/rollout";
import { redirect } from "next/navigation";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireAuthenticatedUser();
  if (!user.roles.includes("admin")) redirect("/");
  return (
    <PrivateIdentityBoundary uid={user.uid}>
      <AdminShell
        adminName={user.fullName || "Admin"}
        unifiedFinances={isAdminUnifiedFinancesEnabled()}
      >
        {children}
      </AdminShell>
    </PrivateIdentityBoundary>
  );
}
