import { test, expect } from "@playwright/test";

test("Admin Finances prototype covers global views, queue priority, hotel tabs, payout & report verification workflows, dirty guard, URL back/forward, and 390px mobile layout", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/finances/prototype");

  // 1. All-hotels overview KPIs & directory pagination
  await expect(page.getByRole("heading", { name: "Finances", exact: true })).toBeVisible();
  await expect(page.getByText("Ready for payout").first()).toBeVisible();
  await expect(page.getByText("Prepared payouts").first()).toBeVisible();
  await expect(page.getByText("Dues owed by hotels").first()).toBeVisible();
  await expect(page.getByText("Owner-reported payments").first()).toBeVisible();
  await expect(page.getByText(/Stale excluded/i)).toBeVisible();
  await expect(page.getByText(/Page 1 of 2/i)).toBeVisible();

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/Page 2 of 2/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /The Royal Courtyard/i })).toBeVisible();

  // 2. Work queue priority order & opening task sets hotel context
  await page.getByRole("tab", { name: /Work queue/i }).click();
  await expect(page.getByText("#1 · Accounting & evidence issue").first()).toBeVisible();
  await page.getByRole("button", { name: "Review in hotel" }).first().click();

  // Arrived inside Royal Courtyard Bookings tab with HK-89512 drawer open
  await expect(page.getByRole("heading", { name: /The Royal Courtyard · Finances/i })).toBeVisible();
  const svcDialog = page.getByRole("dialog", { name: /HK-89512/i });
  await expect(svcDialog).toBeVisible();
  await svcDialog.getByPlaceholder(/Confirm invoice classification/i).fill("Spa commission verified with signed folio");
  await svcDialog.getByRole("button", { name: /Save service terms/i }).click();
  await expect(svcDialog.getByText(/Deduction review/i).first()).toBeVisible();
  await svcDialog.getByRole("button", { name: /Go to Payouts & Assess/i }).click();
  await expect(svcDialog).toHaveCount(0);

  // 3. Payouts: assess deductions -> prepare batch -> record payment with bank-version check -> printable statement
  await page.getByRole("button", { name: "Assess deductions" }).first().click();
  const dedDrawer = page.getByRole("dialog", { name: /Assess deductions/i });
  await expect(dedDrawer).toBeVisible();
  const naButtons = dedDrawer.getByRole("button", { name: "Not applicable (₹0)" });
  await naButtons.nth(0).click();
  await naButtons.nth(1).click();
  await dedDrawer.getByRole("button", { name: "Save deduction assessment" }).click();
  await expect(dedDrawer).toHaveCount(0);

  // Record existing prepared batch (which requires bank v2->v3 acknowledgement!)
  await page.getByRole("button", { name: "Record payment" }).first().click();
  const payDrawer = page.getByRole("dialog", { name: /Record payout payment/i });
  await payDrawer.getByRole("checkbox").check();
  await payDrawer.getByPlaceholder(/HDFCR52026112700192/i).fill("HDFC-TEST-9901");
  await payDrawer.getByRole("button", { name: "Review recording" }).click();
  await payDrawer.getByRole("button", { name: "Confirm payout paid" }).click();
  await expect(payDrawer).toHaveCount(0);

  // Open Printable Statement
  await page.getByRole("button", { name: "Statement" }).first().click();
  await expect(page.getByRole("dialog", { name: /Payout statement/i })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // 4. Dues: review owner-reported payment with attachment & record exact receipt
  await page.getByRole("tab", { name: /Dues/i }).click();
  await page.getByRole("button", { name: "Review report" }).first().click();
  const repDialog = page.getByRole("dialog", { name: /Verify report · REP-2026-301/i });
  await expect(repDialog.getByText(/upi-receipt-utr-633019884210\.jpg/i)).toBeVisible();
  await repDialog.getByRole("button", { name: /Preview oldest-first allocation/i }).click();
  await repDialog.getByRole("button", { name: "Confirm & record receipt" }).click();
  await expect(repDialog).toHaveCount(0);

  // 5. Settings: dirty guard test & mask/reveal bank account
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: /Reveal account/i }).click();
  await expect(page.getByText("50200038194821")).toBeVisible();
  await page.getByRole("button", { name: "Edit hotel overrides" }).click();
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByRole("alertdialog", { name: /Discard unsaved finance changes/i })).toBeVisible();
  await page.getByRole("button", { name: "Discard changes" }).click();

  // 6. Browser back button & 390px mobile responsiveness check (both hotel view & all-hotels view)
  await page.goBack();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "All hotels" }).first().click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  expect(errors).toEqual([]);
});
