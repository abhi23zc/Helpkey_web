import { describe, expect, it } from "vitest";
import { visiblePartnerNav } from "@/lib/partner/dashboard/navigation";

const entries = [
  { label: "Overview", href: "/partner/dashboard" },
  { label: "Reservations", href: "/partner/reservations" },
  { label: "Stay Customizations", href: "/partner/stay-customizations" },
  { label: "Rooms", href: "/partner/rooms" },
  { label: "Property Listing", href: "/partner/listing" },
  { label: "Finances", href: "/partner/finances" },
  { label: "Settings", href: "/partner/settings" },
  { label: "My shift / Shift history", href: "/partner/cashier-shifts" },
  { label: "My hotel operations", href: "/partner/operations" },
];
const hrefs = (items: { href: string }[]) => items.map((item) => item.href);

describe("partner navigation visibility", () => {
  it("hides both PMS links when PMS is not enabled", () => {
    const visible = hrefs(visiblePartnerNav(entries, { pmsActivated: false, permissions: ["shift.operate", "housekeeping"] }));
    expect(visible).not.toContain("/partner/cashier-shifts");
    expect(visible).not.toContain("/partner/operations");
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
      "/partner/listing",
    ]);
  });

  it("shows available setup sections after final review is submitted", () => {
    const visible = hrefs(visiblePartnerNav(entries, { initialSetup: true, approvalStatus: "pending", reviewStage: "final", owner: true, permissions: ["reports.read", "rooms.manage", "listing.manage", "property.manage"] }));
    expect(visible).toContain("/partner/stay-customizations");
    expect(visible).toContain("/partner/settings");
    expect(visible).not.toContain("/partner/finances");
    expect(visible).not.toContain("/partner/reservations");
  });

  it("shows finances after approval and respects permissions for extras and PMS", () => {
    const visible = hrefs(visiblePartnerNav(entries, { initialSetup: true, approvalStatus: "approved", owner: true, pmsActivated: true, permissions: ["property.manage", "rooms.manage"] }));
    expect(visible).toContain("/partner/finances");
    expect(visible).toContain("/partner/settings");
    expect(visible).not.toContain("/partner/stay-customizations");
    expect(visible).not.toContain("/partner/cashier-shifts");
    expect(visible).not.toContain("/partner/operations");
    const manager = hrefs(visiblePartnerNav(entries, { initialSetup: true, approvalStatus: "approved", pmsActivated: true, permissions: ["listing.manage", "shift.operate", "housekeeping", "property.manage"] }));
    expect(manager).toContain("/partner/stay-customizations");
    expect(manager).toContain("/partner/cashier-shifts");
    expect(manager).toContain("/partner/operations");
    expect(manager).not.toContain("/partner/finances");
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
