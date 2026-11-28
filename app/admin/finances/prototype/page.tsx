import { Suspense } from "react";
import { AdminFinancesPrototype } from "@/components/admin/finances-prototype/admin-finances-prototype";

export default function AdminFinancesPrototypePage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-2xl border border-[#e6e2da] bg-white p-6" />
      }
    >
      <AdminFinancesPrototype />
    </Suspense>
  );
}
