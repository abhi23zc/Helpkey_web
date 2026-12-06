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
    owner = false,
    permissions,
  }: {
    initialSetup?: boolean;
    pmsActivated?: boolean;
    owner?: boolean;
    permissions?: readonly string[];
  },
): T[] {
  return items.filter((item) => {
    // Cashier shifts only create value once the owner has activated PMS.
    if (item.href === "/partner/cashier-shifts" && !pmsActivated) return false;
    if (initialSetup && !initialSetupRoutes.includes(item.href)) return false;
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
