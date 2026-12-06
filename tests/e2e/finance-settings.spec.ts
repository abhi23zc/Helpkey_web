import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
if (
  !/^(127\.0\.0\.1|localhost):\d+$/.test(
    process.env.FIRESTORE_EMULATOR_HOST || "",
  ) ||
  !/^(127\.0\.0\.1|localhost):\d+$/.test(
    process.env.FIREBASE_AUTH_EMULATOR_HOST || "",
  )
)
  throw new Error("Explicit localhost emulators required.");
const app = initializeApp(
  { projectId: "demo-helpkey-finance" },
  "finance-settings-browser",
);
const db = getFirestore(app),
  auth = getAuth(app);
const prefix = `finance-ui-${crypto.randomUUID()}`,
  hotel = `${prefix}-hotel`,
  otherHotel = `${prefix}-other`;
const uid = (role: string) => `${prefix}-${role}`;
const cookies = new Map<string, string>();
async function login(context: BrowserContext, role: string) {
  await context.clearCookies();
  await context.addCookies([
    {
      name: "helpkey_session",
      value: cookies.get(role)!,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}
function row(page: Page, label: string) {
  return page
    .getByRole("heading", { name: label, exact: true })
    .locator("xpath=ancestor::*[@data-finance-modal-field or @data-finance-field][1]");
}
async function edit(
  page: Page,
  name: "commission" | "guest payments" | "payouts & hotel dues" | "taxes" | "settlement charges",
) {
  const button = page.getByRole("button", {
    name: new RegExp(`^(Edit|Close) ${name}$`),
  });
  await expect(button).toBeVisible();
  if ((await button.getAttribute("aria-expanded")) === "false")
    await button.click();
}
async function openReview(surface: Pick<Page, "getByRole">) {
  const example = surface.getByRole("button", { name: "Check an example", exact: true });
  if (await example.isVisible()) await example.click();
  const review = surface.getByRole("button", { name: "Review changes", exact: true });
  if (await review.isVisible()) await review.click();
}
test.beforeAll(async () => {
  for (const role of ["admin", "owner", "staff", "stranger"]) {
    const email = `${uid(role)}@example.test`;
    await auth.createUser({
      uid: uid(role),
      email,
      password: "EmulatorOnly123!",
      emailVerified: true,
    });
    await db
      .collection("users")
      .doc(uid(role))
      .set({
        uid: uid(role),
        fullName: `Finance ${role}`,
        email,
        emailVerified: true,
        roles: [role === "admin" ? "admin" : "partner"],
        accountStatus: "active",
        isActive: true,
      });
    const response = await fetch(
      `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-key`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password: "EmulatorOnly123!",
          returnSecureToken: true,
        }),
      },
    );
    const payload = await response.json();
    cookies.set(
      role,
      await auth.createSessionCookie(payload.idToken, { expiresIn: 86400000 }),
    );
  }
  for (const [id, owner] of [
    [hotel, uid("owner")],
    [otherHotel, uid("stranger")],
  ]) {
    await db
      .collection("properties")
      .doc(id)
      .set({
        ownerId: owner,
        partnerId: owner,
        name: "Finance Test Hotel",
        slug: id,
        status: "active",
        approvalStatus: "approved",
        isBookable: true,
        address: { city: "Test City" },
        timezone: "Asia/Kolkata",
      });
    await db
      .collection("propertyMemberships")
      .doc(`${id}_${owner}`)
      .set({ propertyId: id, userId: owner, role: "owner", status: "active" });
  }
  await db
    .collection("propertyMemberships")
    .doc(`${hotel}_${uid("staff")}`)
    .set({
      propertyId: hotel,
      userId: uid("staff"),
      role: "manager",
      status: "active",
    });
});
test.afterAll(async () => {
  for (const id of ["global", `hotel_${hotel}`, `hotel_${otherHotel}`])
    await db.recursiveDelete(db.collection("hotelFinanceSettingsV1").doc(id));
  for (const role of ["admin", "owner", "staff", "stranger"]) {
    await db.collection("users").doc(uid(role)).delete();
    await auth.deleteUser(uid(role)).catch((error) => {
      if (error.code !== "auth/user-not-found") throw error;
    });
  }
  for (const id of [hotel, otherHotel])
    await db.collection("properties").doc(id).delete();
  for (const [id, role] of [
    [hotel, "owner"],
    [hotel, "staff"],
    [otherHotel, "stranger"],
  ])
    await db
      .collection("propertyMemberships")
      .doc(`${id}_${uid(role)}`)
      .delete();
});
test("admin setup, audit, inheritance, conflicts, owner read-only and isolation", async ({
  page,
  context,
  browser,
}) => {
  await login(context, "admin");
  await page.goto("/admin/finance-settings");
  await expect(page.getByText("Loading finance settings…")).toBeHidden();
  await expect(
    page.getByLabel("Marketplace commission (%)", { exact: true }),
  ).toHaveCount(0);
  await edit(page, "commission");
  const commission = row(page, "Marketplace commission (%)");
  await expect(commission).toContainText("Not configured");
  await commission
    .getByRole("button", { name: "Configure", exact: true })
    .click();
  await page
    .getByLabel("Marketplace commission (%)", { exact: true })
    .fill("10");
  await openReview(page);
  await page
    .getByLabel("Reason for this save")
    .fill("Initial hotel commercial agreement");
  await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Finance settings saved" }),
  ).toContainText("Finance settings saved");
  await expect(commission).toContainText("10%");
  await expect(row(page, "Payout cycle")).toContainText("Not configured");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({
    path: "test-results/finance-settings/admin-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  await page
    .locator("summary")
    .filter({ hasText: /^Change history$/ })
    .click();
  await expect(
    page.getByText("Revision 1 · Finance admin", { exact: false }),
  ).toBeVisible();
  await page.getByText("Revision 1 · Finance admin", { exact: false }).click();
  await expect(
    page.getByText("Initial hotel commercial agreement", { exact: true }),
  ).toBeVisible();
  // A second administrator session changes defaults while the first keeps a draft.
  const secondContext = await browser.newContext();
  await login(secondContext, "admin");
  const second = await secondContext.newPage();
  await second.goto("/admin/finance-settings");
  await edit(second, "commission");
  await second
    .getByLabel("Marketplace commission (%)", { exact: true })
    .fill("11");
  await openReview(second);
  await second.getByLabel("Reason for this save").fill("Updated agreement");
  await second.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
  await expect(
    second.getByRole("status").filter({ hasText: "Finance settings saved" }),
  ).toContainText("Finance settings saved");
  await edit(page, "commission");
  await page
    .getByLabel("Marketplace commission (%)", { exact: true })
    .fill("12");
  await openReview(page);
  await page
    .getByLabel("Reason for this save")
    .fill("Stale administrator edit");
  await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Finance settings changed" }),
  ).toContainText("Refresh and review");
  const stale = page.getByRole("dialog");
  await stale.getByRole("button", { name: "Back", exact: true }).click();
  await stale.getByRole("button", { name: "Back", exact: true }).click();
  await expect(stale.getByLabel("Marketplace commission (%)", { exact: true })).toHaveValue("12");
  page.once("dialog", dialog => dialog.dismiss());
  await stale.getByRole("button", { name: "Close commission", exact: true }).click();
  await expect(stale).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await stale.getByRole("button", { name: "Close commission", exact: true }).click();
  await page.getByRole("button", { name: "Refresh saved settings" }).click();
  await expect(row(page, "Marketplace commission (%)")).toContainText("11%");
  await secondContext.close();
  // Hotel detail mounts the same editor with sparse overrides.
  await page.goto(`/admin/properties/${hotel}`);
  await page
    .locator("summary")
    .filter({ hasText: /^Finance Settings$/ })
    .click();
  await edit(page, "commission");
  const hotelCommission = row(page, "Marketplace commission (%)");
  await expect(hotelCommission).toContainText("Using global settings");
  await hotelCommission
    .getByRole("button", { name: "Override this setting" })
    .click();
  await edit(page, "commission");
  await page
    .getByLabel("Marketplace commission (%)", { exact: true })
    .fill("12");
  await openReview(page);
  await page
    .getByLabel("Reason for this save")
    .fill("Hotel specific agreement");
  await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Finance settings saved" }),
  ).toContainText("Finance settings saved");
  await expect(hotelCommission).toContainText("Hotel override");
  await edit(page, "commission");
  await hotelCommission
    .getByRole("button", { name: "Return to global default" })
    .click();
  await openReview(page);
  await page
    .getByLabel("Reason for this save")
    .fill("Restore global agreement");
  await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Finance settings saved" }),
  ).toContainText("Finance settings saved");
  await expect(hotelCommission).toContainText("Using global settings");
  const invalid = await page.request.patch(
    `/api/admin/properties/${hotel}/finance-settings`,
    {
      data: {
        changes: { commissionBasisPoints: -1 },
        remove: [],
        expectedRevision: 2,
        expectedGlobalRevision: 2,
        requestId: crypto.randomUUID(),
        reason: "Invalid input",
      },
    },
  );
  expect(invalid.status()).toBe(422);
  await login(context, "owner");
  await page.goto(`/partner/settings/finance?propertyId=${hotel}`);
  await expect(row(page, "Marketplace commission (%)")).toContainText("11%");
  const summaries = page.getByRole("navigation", { name: "Finance terms at a glance" });
  await expect(summaries.getByRole("link", { name: /Marketplace commission/ })).toContainText("Not configured");
  await summaries.getByRole("link", { name: /Booking GST/ }).click();
  await expect(page).toHaveURL(/#finance-section-taxes$/);
  await expect(page.getByRole("heading", { name: "Booking GST", exact: true })).toBeInViewport();
  await expect(
    page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Only HelpKey administrators can change", { exact: false }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({
    path: "test-results/finance-settings/owner-mobile.png",
    animations: "disabled",
  });
  await expect
    .poll(() =>
      page.evaluate(() => ({
        width: window.innerWidth,
        content: document.documentElement.scrollWidth,
        overflowing: [...document.querySelectorAll("body *")]
          .filter(
            (e) => e.getBoundingClientRect().right > window.innerWidth + 1,
          )
          .slice(0, 10)
          .map((e) => `${e.tagName}.${e.className}`),
      })),
    )
    .toMatchObject({ width: 390, content: 390 });
  const privateResponse = await page.request.get(
    `/api/partner/properties/${otherHotel}/finance-settings`,
  );
  expect(privateResponse.status()).toBe(403);
  expect(
    (
      await page.request.patch(
        `/api/admin/properties/${hotel}/finance-settings`,
        { data: {} },
      )
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.patch(
        `/api/partner/properties/${hotel}/finance-settings`,
        { data: {} },
      )
    ).status(),
  ).toBe(405);
  await login(context, "staff");
  expect(
    (
      await page.request.get(
        `/api/partner/properties/${hotel}/finance-settings`,
      )
    ).status(),
  ).toBe(403);
});

test.describe("confirmed saves when refreshing settings fails", () => {
  test.beforeEach(async () => {
    for (const id of ["global", `hotel_${hotel}`])
      await db.recursiveDelete(db.collection("hotelFinanceSettingsV1").doc(id));
    await db
      .collection("hotelFinanceSettingsV1")
      .doc("global")
      .set({
        scope: "global",
        propertyId: null,
        revision: 1,
        settings: {
          commissionBasisPoints: 1000,
          commissionBasis: "rooms",
          eligibleExtraCategories: ["food_drinks"],
          guestPaymentOptions: ["full_online"],
          advance: { type: "percentage", basisPoints: 1000 },
          payoutCycle: "daily",
          payoutWeekday: "monday",
        },
      });
  });

  const refreshWarning =
    "Your settings were saved, but the latest settings could not be refreshed.";

  async function failReads(page: Page, url: string) {
    await page.route(url, (route) =>
      route.request().method() === "GET"
        ? route.abort("failed")
        : route.continue(),
    );
  }

  async function saveWithFailedRefresh(page: Page, reason: string) {
    await openReview(page);
    await page.getByLabel("Reason for this save").fill(reason);
    await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Finance settings saved" }),
    ).toBeVisible();
    await expect(
      page.getByRole("alert").filter({ hasText: refreshWarning }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Unsaved edits", { exact: true })).toHaveCount(
      0,
    );
  }

  test("global saved values and dependent fields stay accurate and refresh can be retried", async ({
    page,
    context,
  }) => {
    await login(context, "admin");
    await page.goto("/admin/finance-settings");
    await expect(row(page, "Marketplace commission (%)")).toContainText("10%");
    await edit(page, "commission");
    await failReads(page, "**/api/admin/finance-settings");
    await page
      .getByLabel("Marketplace commission (%)", { exact: true })
      .fill("12");
    await page
      .getByLabel("Commission categories", { exact: true })
      .selectOption("rooms_and_extras");
    await saveWithFailedRefresh(page, "Save commission during refresh outage");
    await edit(page, "payouts & hotel dues");
    await expect(page.getByLabel("Payout cycle", { exact: true })).toHaveValue(
      "daily",
    );
    await expect(
      page.getByLabel("Weekly payout day", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByLabel("Payout cycle", { exact: true })
      .selectOption("weekly");
    await expect(
      page.getByLabel("Weekly payout day", { exact: true }),
    ).toBeVisible();
    await saveWithFailedRefresh(page, "Save payout timing during refresh outage");
    await edit(page, "guest payments");
    await expect(
      page.getByLabel("Partial advance requirement type", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByLabel("Partial advance; balance at hotel", { exact: true })
      .check();
    await saveWithFailedRefresh(
      page,
      "Save revised global terms during refresh outage",
    );
    await expect(row(page, "Marketplace commission (%)")).toContainText("12%");
    await expect(row(page, "Weekly payout day")).toContainText("Monday");
    await expect(row(page, "Partial advance requirement")).toContainText("10%");
    await expect(row(page, "Eligible extra categories")).not.toContainText(
      "Inactive",
    );
    expect(
      (await db.collection("hotelFinanceSettingsV1").doc("global").get()).get(
        "settings.commissionBasisPoints",
      ),
    ).toBe(1200);

    await page.unroute("**/api/admin/finance-settings");
    await page.getByRole("button", { name: "Refresh saved settings" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: refreshWarning }),
    ).toHaveCount(0);
    await expect(row(page, "Marketplace commission (%)")).toContainText("12%");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("hotel override values and restored inheritance stay accurate without a reload", async ({
    page,
    context,
  }) => {
    await login(context, "admin");
    await page.goto(`/admin/properties/${hotel}`);
    await page
      .locator("summary")
      .filter({ hasText: /^Finance Settings$/ })
      .click();
    await edit(page, "commission");
    const commission = row(page, "Marketplace commission (%)");
    await expect(commission).toContainText("Using global settings");
    await failReads(page, `**/api/admin/properties/${hotel}/finance-settings`);
    await commission
      .getByRole("button", { name: "Override this setting" })
      .click();
    await page
      .getByLabel("Marketplace commission (%)", { exact: true })
      .fill("12");
    await saveWithFailedRefresh(
      page,
      "Save hotel override during refresh outage",
    );
    await expect(commission).toContainText("Hotel override");
    await expect(commission).toContainText("12%");

    await edit(page, "commission");
    await commission
      .getByRole("button", { name: "Return to global default" })
      .click();
    await saveWithFailedRefresh(
      page,
      "Restore inheritance during refresh outage",
    );
    await expect(commission).toContainText("Using global settings");
    await expect(commission).toContainText("10%");
    expect(
      (
        await db
          .collection("hotelFinanceSettingsV1")
          .doc(`hotel_${hotel}`)
          .get()
      ).get("settings"),
    ).toEqual({});
  });
  test("incomplete inactive drafts can be corrected without losing saved dependent settings", async ({
    page,
    context,
  }) => {
    await login(context, "admin");
    await page.goto("/admin/finance-settings");
    await edit(page, "guest payments");
    await page
      .getByLabel("Partial advance; balance at hotel", { exact: true })
      .check();
    await expect(
      page.getByLabel("Partial advance requirement value", { exact: true }),
    ).toHaveValue("10");
    await page
      .getByLabel("Partial advance requirement type", { exact: true })
      .selectOption("fixed");
    await page
      .getByLabel("Partial advance; balance at hotel", { exact: true })
      .uncheck();
    await expect(
      page.getByLabel("Partial advance requirement type", { exact: true }),
    ).toHaveCount(0);
    await openReview(page);
    await page
      .getByLabel("Reason for this save")
      .fill("Remove the incomplete advance draft explicitly");
    await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Review the highlighted settings" }),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog").getByText(
        "Inactive — complete or remove this draft setting before saving.",
        { exact: true },
      ),
    ).toBeVisible();
    await row(page, "Partial advance requirement")
      .getByRole("button", { name: "Remove configuration", exact: true })
      .click();
    await page.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/ }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Finance settings saved" }),
    ).toBeVisible();
    const saved = (
      await db.collection("hotelFinanceSettingsV1").doc("global").get()
    ).get("settings");
    expect(saved.advance).toBeUndefined();
    expect(saved.payoutWeekday).toBe("monday");
  });
});


test("guided tax setup saves rates, previews guest prices and creates automatic versions", async ({ page, context }) => {
  await login(context, "admin");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/admin/finance-settings?propertyId=${hotel}`);
  await expect(page.getByText("Loading finance settings…")).toBeHidden();
  await page.getByRole("button", { name: "Edit taxes", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Edit Taxes" });
  const desktopDialog = await modal.boundingBox();
  expect(desktopDialog?.width).toBeGreaterThanOrEqual(1160);
  expect(desktopDialog?.x).toBeGreaterThanOrEqual(16);
  const tax = modal.locator('[data-finance-modal-field="taxTemplate"]');
  await modal
    .getByRole("radiogroup", { name: "Tax setup for new bookings" })
    .getByRole("radio", { name: "Hotel-specific rule" })
    .check();
  await modal.locator("summary").filter({ hasText: "Verify seller details" }).click();
  await modal.getByRole("button", { name: "Enter verified seller details" }).click();
  await modal.getByLabel("Verified legal name").fill("Finance Test Hotel");
  await modal.getByLabel("GSTIN", { exact: true }).fill("27ABCDE1234F1Z5");
  await expect(tax.getByRole("heading", { name: "Room rates" })).toBeVisible();
  await expect(tax.getByRole("textbox", { name: "Version", exact: true })).toHaveCount(0);
  await expect(tax.getByLabel("When a booking changes, use")).toBeHidden();
  await tax.getByRole("button", { name: "Add room tax", exact: true }).click();
  await tax.getByLabel("GST rate (%)", { exact: true }).fill("10");
  await tax.getByLabel("Approved tax split", { exact: true }).selectOption("split");
  await expect(tax.getByText("CGST 5% + SGST 5%", { exact: true })).toBeVisible();
  await tax.getByLabel("Accountant approval reference", { exact: true }).fill("Accountant UI test approval");

  await modal.getByRole("button", { name: "Check an example" }).click();
  const preview = modal.getByRole("region", { name: "Guest price preview" });
  await expect(preview.getByText("₹1,100.00", { exact: true })).toBeVisible();
  await preview.getByLabel("Entered price", { exact: true }).selectOption("included");
  await expect(preview.getByText("₹1,000.00", { exact: true })).toBeVisible();
  await expect(preview.getByText("₹909.09", { exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Close taxes", exact: true }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(modal.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/, exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(modal.getByRole("button", { name: "Close taxes", exact: true })).toBeFocused();
  await modal.locator(".overflow-y-auto").evaluate(el => { el.scrollTop = 0; });
  await page.screenshot({ path: "test-results/finance-settings/tax-guided-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await modal.boundingBox())!.width).toBeLessThanOrEqual(390);
  await expect(modal.getByRole("button", { name: "Discard & close", exact: true })).toBeHidden();
  await page.screenshot({ path: "test-results/finance-settings/tax-guided-mobile.png" });
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/finance-settings/tax-preview-mobile.png" });
  await openReview(modal);
  await modal.getByLabel("Reason for this save").fill("Save approved guest taxes through guided setup");
  await modal.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/, exact: true }).click();
  await expect(modal).toHaveCount(0);
  const ref = db.collection("hotelFinanceSettingsV1").doc(`hotel_${hotel}`);
  const first = (await ref.get()).get("settings.taxTemplate");
  await expect(page.getByRole("button", { name: "Edit taxes", exact: true })).toBeFocused();
  expect(first.version).toMatch(/^gst-/);
  expect(Math.abs(Date.now() - Date.parse(first.effectiveFrom))).toBeLessThan(60_000);
  expect(first.categories[0].id).toBe("rooms");
  expect(first.categories[0].bands[0].basisPoints).toBe(1000);
  await page.getByRole("button", { name: "Edit taxes", exact: true }).click();
  await tax.getByLabel("GST rate (%)", { exact: true }).fill("12");
  await openReview(modal);
  await modal.getByLabel("Reason for this save").fill("New approved rates without editing a version identifier");
  await modal.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/, exact: true }).click();
  await expect(modal).toHaveCount(0);
  const second = (await ref.get()).get("settings.taxTemplate");
  expect(second.version).not.toBe(first.version);
  expect(second.categories[0].id).toBe(first.categories[0].id);
  expect(second.categories[0].bands[0].components.map((c: { basisPoints: number }) => c.basisPoints)).toEqual([600, 600]);
  await page.getByRole("button", { name: "Edit taxes", exact: true }).click();
  await tax.getByRole("button", { name: "Add price range", exact: true }).click();
  await tax.getByLabel("Below (₹, leave blank for no limit)", { exact: true }).first().fill("1000");
  await expect(tax.getByLabel("From (₹, included)", { exact: true }).nth(1)).toHaveValue("1000");
  await tax.getByLabel("GST rate (%)", { exact: true }).nth(1).fill("18");
  await tax.getByLabel("Approved tax split", { exact: true }).nth(1).selectOption("igst");
  await modal.getByRole("button", { name: "Check an example" }).click();
  await expect(preview.getByText("₹1,180.00", { exact: true })).toBeVisible();
  await openReview(modal);
  await modal.getByLabel("Reason for this save").fill("Save two approved price ranges");
  await modal.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/, exact: true }).click();
  await expect(modal).toHaveCount(0);
  const versions = await ref.collection("taxVersions").get();
  expect(versions.docs.find(d => d.id === first.version)?.get("rule.categories")[0].bands[0].basisPoints).toBe(1000);
});

test("guided tax templates preserve approved advanced settings and keep incomplete copies as drafts", async ({ page, context }) => {
  const globalRef = db.collection("hotelFinanceSettingsV1").doc("global");
  const template = { version: "existing-global-template", approvalReference: "Template approval", effectiveFrom: "2026-01-01T00:00:00Z", effectiveUntil: null, registrationTreatment: "registered", supplyDetails: "Approved template details", amendmentDateBasis: "amended_supply", categories: [{ id: "existing_room", kind: "room", stayModes: ["hourly"], pricingBasis: "line_total", bandPriceBasis: "pre_tax", bands: [{ fromPaise: 0, toPaiseExclusive: null, basisPoints: 1000, components: [{ name: "IGST", basisPoints: 1000 }] }] }] };
  await globalRef.set({ settings: { taxTemplate: template } }, { merge: true });
  await login(context, "admin");
  await page.goto(`/admin/finance-settings?propertyId=${otherHotel}`);
  await page.getByRole("button", { name: "Edit taxes", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Edit Taxes" });
  const tax = modal.locator('[data-finance-modal-field="taxTemplate"]');
  await modal
    .getByRole("radiogroup", { name: "Tax setup for new bookings" })
    .getByRole("radio", { name: "Hotel-specific rule" })
    .check();
  await modal.locator("summary").filter({ hasText: "Verify seller details" }).click();
  await modal.getByRole("button", { name: "Enter verified seller details" }).click();
  await modal.getByLabel("Verified legal name").fill("Finance Test Hotel");
  await modal.getByLabel("GSTIN", { exact: true }).fill("27ABCDE1234F1Z5");
  await tax.getByRole("button", { name: "Copy rates into this override", exact: true }).click();
  await expect(tax.getByLabel("Accountant approval reference", { exact: true })).toHaveValue("");
  await tax.locator("summary").filter({ hasText: "Advanced category settings" }).click();
  await expect(tax.getByLabel("Price used for the range")).toHaveValue("line_total");
  await expect(tax.getByLabel("Compare ranges against")).toHaveValue("pre_tax");
  await tax.locator("summary").filter({ hasText: "Advanced tax settings" }).click();
  await expect(tax.getByLabel("When a booking changes, use")).toHaveValue("amended_supply");
  await modal.getByRole("button", { name: "Check an example", exact: true }).click();
  await expect(modal.getByRole("alert").first()).toHaveText(/Enter an accountant approval reference/);
  expect((await db.collection("hotelFinanceSettingsV1").doc(`hotel_${otherHotel}`).get()).get("settings.taxTemplate")).toBeUndefined();
  await tax.getByLabel("Accountant approval reference", { exact: true }).fill("Hotel-specific approval");
  await openReview(modal);
  await modal.getByLabel("Reason for this save").fill("Confirm the copied tax setup for this hotel");
  await modal.getByRole("button", { name: /^(Save finance settings|Publish changes|Review changes|Check an example)$/, exact: true }).click();
  await expect(modal).toHaveCount(0);
  const saved = (await db.collection("hotelFinanceSettingsV1").doc(`hotel_${otherHotel}`).get()).get("settings.taxTemplate");
  expect(saved.version).not.toBe(template.version);
  expect(saved.categories).toEqual(template.categories);
  expect(saved.amendmentDateBasis).toBe(template.amendmentDateBasis);
});

test("settlement review compares a live room rate before publication", async ({ page, context }) => {
  const rate = db.collection("ratePlans").doc(`${hotel}-finance-preview`);
  await rate.set({ propertyId: hotel, name: "Preview room", status: "active", bookingMode: "overnight", basePricePaise: 200000 });
  try {
    await login(context, "admin");
    await page.goto(`/admin/finance-settings?propertyId=${hotel}`);
    await edit(page, "settlement charges");
    const modal = page.getByRole("dialog", { name: "Edit Settlement charges" });
    const enablement = modal.locator('[data-finance-modal-field="settlementChargesEnabled"]');
    await enablement.getByRole("radio", { name: "Applies" }).check();
    await expect(modal.getByRole("heading", { name: "TCS and TDS" })).toBeVisible();
    await openReview(modal);
    await modal.getByRole("button", { name: "Check hotel rates" }).click();
    await expect(modal.getByText("Preview room", { exact: false })).toBeVisible();
    await expect(modal.getByText("₹0 → Needs review", { exact: true })).toBeVisible();
  } finally {
    await rate.delete();
  }
});

test("global Booking GST publishes a single registration group and previews other hotels keeping current taxes", async ({ page, context }) => {
  const globalRef = db.collection("hotelFinanceSettingsV1").doc("global");
  const hotelRef = db.collection("hotelFinanceSettingsV1").doc(`hotel_${otherHotel}`);
  const matchingRef = db.collection("hotelFinanceSettingsV1").doc(`hotel_${hotel}`);
  const previewRate = db.collection("ratePlans").doc(`${hotel}-gst-rollout-preview`);
  const [globalBefore, hotelBefore, matchingBefore] = await Promise.all([globalRef.get(), hotelRef.get(), matchingRef.get()]);
  try {
    await hotelRef.set({ settings: {
      sellerTaxIdentity: { legalName: "Unregistered Preview Hotel", registration: "unregistered", gstin: "" },
    } });
    await matchingRef.set({ settings: {
      sellerTaxIdentity: { legalName: "Registered Preview Hotel", registration: "registered", gstin: "27ABCDE1234F1Z5" },
    } });
    await previewRate.set({
      propertyId: hotel, status: "active", name: "GST rollout room", bookingMode: "overnight", basePricePaise: 200000,
    });
    await db.collection("properties").doc(otherHotel).update({ name: "Unregistered Preview Hotel" });
    await login(context, "admin");
    await page.goto("/admin/finance-settings");
    const taxes = page.getByRole("article", { name: "Booking GST" });
    await expect(taxes.getByRole("listitem")).toHaveCount(3);
    await taxes.getByRole("button", { name: "Add rule for GST-registered sellers", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "GST-registered sellers" });
    await expect(dialog.getByText("Room & add-on GST", { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Add room tax", exact: true }).click();
    const room = dialog.getByRole("region", { name: "Tax category 1" });
    await room.getByRole("button", { name: "Add price range" }).click();
    await room.getByLabel("Below (₹, leave blank for no limit)").first().fill("7001");
    await room.getByLabel("GST rate (%)", { exact: true }).first().fill("5");
    await room.getByLabel("Approved tax split").first().selectOption("split");
    await room.getByLabel("GST rate (%)", { exact: true }).nth(1).fill("18");
    await dialog.getByLabel("Accountant approval reference").fill("Approved browser rollout fixture");
    await dialog.getByRole("switch", { name: /Apply global GST to new bookings/ }).check();
    await dialog.getByRole("button", { name: "Check an example" }).click();
    await expect(dialog.getByRole("alert").first()).toHaveText(/price range 2 · Choose the approved tax split/);
    await room.getByLabel("Approved tax split").nth(1).selectOption("split");
    await dialog.locator("summary").filter({ hasText: "Paid add-ons" }).click();
    await dialog.getByRole("button", { name: "Add add-on tax" }).click();
    await dialog.getByRole("region", { name: "Tax category 2" }).getByLabel("Approved tax split").selectOption("split");
    let releasePreview: () => void = () => {};
    const previewGate = new Promise<void>(resolve => { releasePreview = resolve; });
    await page.route("**/api/admin/finance-settings", async route => {
      if (route.request().method() === "POST") await previewGate;
      await route.continue();
    });
    try {
      await openReview(dialog);
      await expect(dialog.getByRole("button", { name: "Checking…" })).toBeVisible();
      await dialog.getByRole("button", { name: "Publish changes" }).click();
      await expect(dialog.getByLabel("Reason for this save")).toBeFocused();
      await expect(dialog.getByText("Enter a reason between 3 and 500 characters.")).toBeVisible();
    } finally {
      releasePreview();
    }
    await expect(dialog.getByText("Unregistered Preview Hotel", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/Needs review · Add a global rule/).first()).toBeVisible();
    await expect(dialog.getByText("Global GST rule changes", { exact: true }).first()).toBeVisible();
    await expect(dialog.getByText("₹2,000 → ₹2,100", { exact: true })).toBeVisible();
    await dialog.getByLabel("Reason for this save").fill("Publish the registered-seller group first");
    await dialog.getByRole("button", { name: "Publish changes" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(taxes.getByText("Global GST on", { exact: true })).toBeVisible();
    await expect(taxes.getByText("No global rule · Hotels use their current tax setup", { exact: true })).toHaveCount(2);
    const saved = (await globalRef.get()).get("settings");
    expect(Object.keys(saved.globalGstRules)).toEqual(["registered"]);
    expect(saved.taxTemplate).toEqual(globalBefore.get("settings.taxTemplate"));
  } finally {
    if (globalBefore.exists) await globalRef.set(globalBefore.data()!);
    else await globalRef.delete();
    if (hotelBefore.exists) await hotelRef.set(hotelBefore.data()!);
    else await hotelRef.delete();
    if (matchingBefore.exists) await matchingRef.set(matchingBefore.data()!);
    else await matchingRef.delete();
    await previewRate.delete();
    await db.collection("properties").doc(otherHotel).update({ name: "Finance Test Hotel" });
  }
});

test("overview switches toggle applicability without opening the editor", async ({ page, context }) => {
  const globalRef = db.collection("hotelFinanceSettingsV1").doc("global");
  const hotelRef = db.collection("hotelFinanceSettingsV1").doc(`hotel_${hotel}`);
  const [globalBefore, hotelBefore] = await Promise.all([globalRef.get(), hotelRef.get()]);
  try {
    const globalSettings = globalBefore.get("settings") ?? {};
    await globalRef.set(
      {
        settings: {
          ...globalSettings,
          commissionEnabled: true,
          commissionBasisPoints: 1000,
        },
      },
      { merge: true },
    );
    const hotelSettings = { ...(hotelBefore.get("settings") ?? {}) };
    delete hotelSettings.commissionEnabled;
    await hotelRef.set({ settings: hotelSettings }, { merge: true });

    await login(context, "admin");
    await page.goto(`/admin/finance-settings?propertyId=${hotel}`);
    const commission = row(page, "Apply commission to new bookings");
    await expect(commission).toContainText("Using global settings");
    await expect(commission).toContainText("Applies");

    const toggle = commission.getByRole("switch", {
      name: "Apply commission to new bookings",
    });
    await toggle.click();
    await expect(commission).toContainText("Hotel override");
    await expect(commission).toContainText("Does not apply");
    await expect(toggle).not.toBeChecked();

    await commission.getByRole("button", { name: "Use global" }).click();
    await expect(commission).toContainText("Using global settings");
    await expect(commission).toContainText("Applies");
    await expect(toggle).toBeChecked();
    expect(
      (await hotelRef.get()).get("settings.commissionEnabled"),
    ).toBeUndefined();
  } finally {
    if (globalBefore.exists) await globalRef.set(globalBefore.data()!);
    else await globalRef.delete();
    if (hotelBefore.exists) await hotelRef.set(hotelBefore.data()!);
    else await hotelRef.delete();
  }
});
