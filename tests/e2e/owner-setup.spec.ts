import { expect, test } from "@playwright/test";

test("pricing appears in the setup checklist after approval", async ({ page }) => {
  let approvalStatus = "pending";
  let reviewStage = "preliminary";
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname === "/api/partner/dashboard") body = { user: { uid: "owner", fullName: "Owner" }, businessName: "Hotel", currency: "INR", properties: [{ id: "hotel-one", name: "First Hotel", status: "pending_review", approvalStatus, role: "owner", permissions: ["reports.read", "setup.read", "property.manage", "rooms.manage", "listing.manage"] }] };
    else if (url.pathname.endsWith("/setup-reviews")) body = { gst: { fingerprint: "a", reviewed: false }, terms: { fingerprint: "b", reviewed: false } };
    else if (url.pathname.endsWith("/pms")) body = { role: "owner", marketplace: { approvalStatus, reviewStage, bookable: false, canActivate: false, checks: [{ id: "rates", complete: false }] } };
    else if (url.pathname === "/api/notifications") body = { notifications: [], unreadCount: 0 };
    await route.fulfill({ json: body });
  });
  await page.goto("/partner/dashboard?propertyId=hotel-one&setup=1");
  await expect(page.getByRole("heading", { name: "Your hotel setup" })).toBeVisible();
  await expect(page.getByText("Complete your listing and submit it for final review.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Complete listing/ })).toBeVisible();
  await expect(page.getByText("Waiting for Helpkey", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Prices and cancellation", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Finance and payouts", { exact: true })).toHaveCount(0);
  reviewStage = "final";
  await page.reload();
  await expect(page.getByText("Waiting for Helpkey", { exact: true })).toBeVisible();
  approvalStatus = "approved";
  await page.reload();
  await expect(page.getByText("Prices and cancellation", { exact: true })).toBeVisible();
  await expect(page.getByText("Finance and payouts", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Add prices/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Activate bookings" })).toBeDisabled();
});

test("owner reviews finance before activating bookings on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const reviews = { gst: { fingerprint: "a".repeat(64), reviewed: false, reviewedAt: null }, terms: { fingerprint: "b".repeat(64), reviewed: false, reviewedAt: null }, payout: { fingerprint: "c".repeat(64), reviewed: false, reviewedAt: null, available: true }, reports: { fingerprint: "d".repeat(64), reviewed: false, reviewedAt: null, available: true } };
  let activated = false;
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname === "/api/partner/dashboard") body = { user: { uid: "owner", fullName: "Owner" }, businessName: "Hotel", currency: "INR", properties: [{ id: "hotel-one", name: "First Hotel", status: "active", approvalStatus: "approved", role: "owner", permissions: ["reports.read", "setup.read", "property.manage", "listing.manage", "rooms.manage"], isBookable: activated, timezone: "Asia/Kolkata" }] };
    else if (url.pathname.endsWith("/setup-reviews")) { if (route.request().method() === "POST") { const { kind } = route.request().postDataJSON() as { kind: "gst" | "terms" | "payout" | "reports" }; reviews[kind].reviewed = true; } body = reviews; }
    else if (url.pathname.endsWith("/pms")) { if (route.request().method() === "POST") activated = true; body = { role: "owner", state: "not_activated", marketplace: { firstActivationPending: !activated, approvalStatus: "approved", bookable: activated, canActivate: true, checks: ["capacity", "rates", "contact", "details", "photo:total"].map(id => ({ id, complete: true })) } }; }
    else if (url.pathname === "/api/notifications") body = { notifications: [], unreadCount: 0 };
    await route.fulfill({ json: body });
  });
  await page.goto("/partner/dashboard?propertyId=hotel-one&setup=1");
  await expect(page.getByRole("heading", { name: "Your hotel setup" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Review bank details/ })).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("link", { name: /View finances/ })).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("link", { name: /View GST/ })).toHaveAttribute("target", "_blank");
  const financeSection = page.locator("details").filter({ has: page.getByText("Finance and payouts", { exact: true }) });
  await expect(financeSection.getByText("Payout and bank details")).toBeVisible();
  await expect(financeSection.getByText("Finances and reports")).toBeVisible();
  for (const title of ["Payout and bank details", "Finances and reports"]) {
    await financeSection.locator("div").filter({ has: page.getByText(title, { exact: true }) }).filter({ has: page.getByRole("button", { name: "Mark reviewed" }) }).last().getByRole("button", { name: "Mark reviewed" }).click();
    await page.getByRole("button", { name: "Yes, I reviewed it" }).click();
  }
  await expect(page.getByRole("button", { name: "Activate bookings" })).toBeDisabled();
  for (const title of ["Booking GST", "Commission and payment terms"]) {
    await page.locator("div").filter({ has: page.getByText(title, { exact: true }) }).filter({ has: page.getByRole("button", { name: "Mark reviewed" }) }).last().getByRole("button", { name: "Mark reviewed" }).click();
    await page.getByRole("button", { name: "Yes, I reviewed it" }).click();
  }
  await expect(page.getByRole("button", { name: "Activate bookings" })).toBeEnabled();
  await page.getByRole("button", { name: "Activate bookings" }).click();
  await expect(page.getByText("9 of 9 complete")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("older review responses do not crash the checklist or allow unsupported reviews", async ({ page }) => {
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname === "/api/partner/dashboard") body = { user: { uid: "owner", fullName: "Owner" }, businessName: "Hotel", currency: "INR", properties: [{ id: "hotel-one", name: "First Hotel", status: "active", approvalStatus: "approved", role: "owner", permissions: ["reports.read", "setup.read", "property.manage", "listing.manage", "rooms.manage"], isBookable: false, timezone: "Asia/Kolkata" }] };
    else if (url.pathname.endsWith("/setup-reviews")) body = { gst: { fingerprint: "a".repeat(64), reviewed: false }, terms: { fingerprint: "b".repeat(64), reviewed: false } };
    else if (url.pathname.endsWith("/pms")) body = { role: "owner", state: "not_activated", marketplace: { firstActivationPending: true, approvalStatus: "approved", bookable: false, canActivate: true, checks: [] } };
    else if (url.pathname === "/api/notifications") body = { notifications: [], unreadCount: 0 };
    await route.fulfill({ json: body });
  });
  await page.goto("/partner/dashboard?propertyId=hotel-one&setup=1");
  await expect(page.getByRole("heading", { name: "Your hotel setup" })).toBeVisible();
  await expect(page.getByText("Review temporarily unavailable")).toHaveCount(2);
  const finance = page.locator("details").filter({ has: page.getByText("Finance and payouts", { exact: true }) });
  await expect(finance.getByRole("button", { name: "Mark reviewed" })).toHaveCount(2);
});

test("owner can set a custom booking-change window", async ({ page }) => {
  let saved: Record<string, unknown> | undefined;
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname === "/api/partner/dashboard") body = { user: { uid: "owner", fullName: "Owner" }, businessName: "Hotel", currency: "INR", properties: [{ id: "hotel-one", name: "First Hotel", status: "active", approvalStatus: "approved", role: "owner", permissions: ["reports.read", "setup.read", "property.manage", "listing.manage", "rooms.manage"], isBookable: true, timezone: "Asia/Kolkata" }] };
    else if (url.pathname.endsWith("/pms")) body = { role: "owner", state: "not_activated", marketplace: { firstActivationPending: false, approvalStatus: "approved", bookable: true, canActivate: true, checks: [] } };
    else if (url.pathname.endsWith("/booking-editing")) { if (route.request().method() === "PATCH") saved = route.request().postDataJSON(); body = { revision: 0, cutoffHours: saved?.cutoffHours ?? 0, reservationsPhone: null, rates: [{ id: "rate", name: "Standard", roomTypeId: "room", roomTypeName: "Standard", bookingMode: "overnight", equivalents: [] }] }; }
    else if (url.pathname === "/api/notifications") body = { notifications: [], unreadCount: 0 };
    await route.fulfill({ json: body });
  });
  await page.goto("/partner/settings/booking-changes?propertyId=hotel-one");
  await page.getByLabel("When should self-service changes close?").selectOption("custom");
  await page.getByLabel("Hours before arrival").fill("36");
  await expect(page.getByText("There are no other rooms with the same stay type to link yet.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect.poll(() => saved?.cutoffHours).toBe(36);
});

test("booking activation does not require a GST acknowledgement", async ({ page }) => {
  let activated = false;
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    let body: unknown = {};
    if (url.pathname === "/api/partner/dashboard") body = { user: { uid: "owner", fullName: "Owner" }, businessName: "Hotel", currency: "INR", properties: [{ id: "hotel-one", name: "First Hotel", status: "active", approvalStatus: "approved", role: "owner", permissions: ["reports.read", "setup.read", "property.manage", "listing.manage", "rooms.manage"], isBookable: activated, timezone: "Asia/Kolkata" }] };
    else if (url.pathname === "/api/partner/properties/hotel-one") body = { property: { id: "hotel-one", name: "Hotel", amenityIds: [], cancellationPolicyIds: [], coverMediaId: null }, roomTypes: [], ratePlans: [], media: [], documents: [] };
    else if (url.pathname.endsWith("/stay-customizations")) body = { offerings: [] };
    else if (url.pathname.endsWith("/setup-reviews")) body = { gst: { fingerprint: "a".repeat(64), reviewed: false }, terms: { fingerprint: "b".repeat(64), reviewed: true } };
    else if (url.pathname.endsWith("/pms")) { if (route.request().method() === "POST") activated = true; body = { role: "owner", state: "not_activated", marketplace: { firstActivationPending: !activated, approvalStatus: "approved", bookable: activated, canActivate: true, checks: ["capacity", "rates", "contact", "details"].map(id => ({ id, complete: true })) } }; }
    else if (url.pathname === "/api/notifications") body = { notifications: [], unreadCount: 0 };
    await route.fulfill({ json: body });
  });
  await page.goto("/partner/dashboard?propertyId=hotel-one&setup=1");
  const navigation = page.getByRole("navigation", { name: "Partner navigation" });
  await expect(navigation.getByRole("link", { name: "Stay Customizations" })).toHaveAttribute("href", /\/partner\/stay-customizations\?propertyId=hotel-one/);
  await expect(navigation.getByRole("link", { name: "Finances" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Settings" })).toBeVisible();
  const button = page.getByRole("button", { name: "Activate bookings" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect.poll(() => activated).toBe(true);
});
