import { describe, expect, it } from "vitest";
import { visiblePartnerNav } from "@/lib/partner/dashboard/navigation";

const entries = [
  { label: "Overview", href: "/partner/dashboard" },
  { label: "Reservations", href: "/partner/reservations" },
  { label: "Rooms", href: "/partner/rooms" },
  { label: "Finances", href: "/partner/finances" },
  { label: "My shift / Shift history", href: "/partner/cashier-shifts" },
  { label: "My hotel operations", href: "/partner/operations" },
];
const hrefs = (items: { href: string }[]) => items.map((item) => item.href);

describe("partner navigation visibility", () => {
  it("hides cashier shifts until PMS is activated", () => {
    expect(hrefs(visiblePartnerNav(entries, { pmsActivated: false }))).not.toContain(
      "/partner/cashier-shifts",
    );
  });

  it("shows cashier shifts once PMS is activated and the role can operate a shift", () => {
    const visible = visiblePartnerNav(entries, {
      pmsActivated: true,
      permissions: ["shift.operate", "reports.read"],
    });
    expect(hrefs(visible)).toContain("/partner/cashier-shifts");
  });

  it("still hides cashier shifts from roles without shift access after activation", () => {
    const visible = visiblePartnerNav(entries, {
      pmsActivated: true,
      permissions: ["reports.read"],
    });
    expect(hrefs(visible)).not.toContain("/partner/cashier-shifts");
  });

  it("keeps the first-activation setup navigation minimal", () => {
    const visible = visiblePartnerNav(entries, {
      initialSetup: true,
      pmsActivated: false,
      permissions: [
        "shift.operate",
        "reports.read",
        "rooms.manage",
        "listing.manage",
      ],
    });
    expect(hrefs(visible)).toEqual([
      "/partner/dashboard",
      "/partner/rooms",
    ]);
  });

  it("only shows finances to owners", () => {
    const manager = visiblePartnerNav(entries, {
      pmsActivated: true,
      permissions: ["property.manage"],
    });
    expect(hrefs(manager)).not.toContain("/partner/finances");
    const owner = visiblePartnerNav(entries, {
      pmsActivated: true,
      owner: true,
      permissions: ["property.manage"],
    });
    expect(hrefs(owner)).toContain("/partner/finances");
  });
});
