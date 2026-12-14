export type PartnerNavEntry = { label: string; href: string };

const initialSetupRoutes = [
  "/partner/dashboard",
  "/partner/rooms",
  "/partner/listing",
];
const requiredPermissions: Record<string, string> = {
  "/partner/cashier-shifts": "shift.operate",
  "/partner/dashboard": "reports.read",
  "/partner/reservations": "reservation.read",
  "/partner/rooms": "rooms.manage",
  "/partner/listing": "listing.manage",
  "/partner/reviews": "reviews.manage",
  "/partner/finances": "property.manage",
  "/partner/stay-customizations": "listing.manage",
};

export function visiblePartnerNav<T extends PartnerNavEntry>(
  items: readonly T[],
  {
    initialSetup = false,
    pmsActivated = false,
    approvalStatus,
    reviewStage,
    owner = false,
    permissions,
  }: {
    initialSetup?: boolean;
    pmsActivated?: boolean;
    approvalStatus?: string;
    reviewStage?: "preliminary" | "final" | null;
    owner?: boolean;
    permissions?: readonly string[];
  },
): T[] {
  const reviewSubmitted = !(approvalStatus === "pending" && reviewStage === "preliminary") &&
    ["pending", "approved", "changes_requested", "rejected"].includes(approvalStatus ?? "");
  return items.filter((item) => {
    // PMS tools are available only while PMS is enabled for this hotel.
    if (["/partner/cashier-shifts", "/partner/operations"].includes(item.href) && !pmsActivated) return false;
    if (initialSetup && !initialSetupRoutes.includes(item.href)) {
      const availableDuringSetup =
        (reviewSubmitted && ["/partner/stay-customizations", "/partner/settings"].includes(item.href)) ||
        (approvalStatus === "approved" && item.href === "/partner/finances") ||
        (pmsActivated && ["/partner/cashier-shifts", "/partner/operations"].includes(item.href));
      if (!availableDuringSetup) return false;
    }
    if (initialSetup && item.href === "/partner/dashboard") return true;
    if (item.href === "/partner/finances" && !owner) return false;
    if (!permissions)
      return (
        item.href !== "/partner/operations" && item.href !== "/partner/finances"
      );
    if (item.href === "/partner/operations")
      return permissions.some((p) =>
        ["housekeeping", "maintenance", "payment.read"].includes(p),
      );
    return (
      !requiredPermissions[item.href] ||
      permissions.includes(requiredPermissions[item.href])
    );
  });
}
