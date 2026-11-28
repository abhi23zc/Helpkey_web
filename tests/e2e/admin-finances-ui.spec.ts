import { test, expect } from "@playwright/test";

test("decision save finishes without waiting for totals, and a refresh error preserves the drawer", async ({ page }) => {
  let failTotals = false;
  let commandCount = 0;
  await page.route("**/api/admin/finances/properties/prop-royal/bookings?*", async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const data = payload.data ?? payload;
    data.items[0].bookingStatus = "no_show";
    data.items[0].stage = "awaiting_evidence_review";
    await route.fulfill({ response, json: payload });
  });
  await page.route("**/api/admin/finances/properties/prop-royal", async (route) => {
    if (!failTotals) return route.continue();
    await route.fulfill({ status: 503, json: { error: {
      code: "FINANCE_UPDATING", message: "Hotel finances changed during refresh. Please retry shortly.",
    } } });
  });
  await page.route("**/api/admin/accounting/commands?*", async (route) => {
    commandCount++;
    failTotals = true;
    await route.fulfill({ json: { data: { accepted: true, action: "resolve_exception" } } });
  });
  await page.goto("/admin/finances?propertyId=prop-royal&tab=bookings&bookingId=bk-ded-1");
  const drawer = page.getByRole("dialog", { name: /HK-DED-1/ });
  await expect(drawer).toBeVisible();
  await drawer.getByPlaceholder(/Add reason/).fill("Non-refundable sample booking");
  await drawer.getByRole("button", { name: "Confirm decision", exact: true }).click();
  await expect(drawer.getByText("Approved for hotel settlement. Totals are updating.")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Saving decision…" })).toHaveCount(0);
  await expect(page.getByText(/Totals could not be refreshed/)).toBeVisible({ timeout: 15000 });
  await expect(drawer).toBeVisible();
  expect(commandCount).toBe(1);
  failTotals = false;
  await drawer.getByRole("button", { name: "Close panel", exact: true }).click();
  await page.getByRole("button", { name: "Retry totals" }).click();
  await expect(page.getByText(/Totals could not be refreshed/)).toHaveCount(0);
});

test("unified /admin/finances live UI: single sidebar link, global totals, queue jump, payouts, owner-report verification + correction, delayed hotel switch, keyboard & 390px mobile", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/finances");

  // 1. Unified Sidebar: only one "Finances" link, old 4 entries absent
  await expect(page.getByRole("link", { name: "Finances", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Finance Settings" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Hotel Payouts" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Hotel Dues" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Hotel Accounting" })).toHaveCount(0);

  // 2. Global Overview Cards & Coverage Banner
  await expect(page.getByRole("heading", { name: "Finances", exact: true })).toBeVisible();
  await expect(page.getByText(/Ready for payout/i).first()).toBeVisible();
  await expect(page.getByText(/Prepared payouts/i).first()).toBeVisible();
  await expect(page.getByText(/Dues owed by hotels/i).first()).toBeVisible();
  await expect(page.getByText(/Partial or updating coverage/i)).toBeVisible();

  // 3. Error recovery check
  await page.request.get("/api/test/fail-once");
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText(/Temporary projection read error/i)).toBeVisible();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Royal Courtyard").first()).toBeVisible();

  // 4. Work queue -> click into hotel Dues report verification -> verify proof -> record exact receipt -> test correction preserving linked Recorded report
  await page.getByRole("tab", { name: "Work queue" }).click();
  await expect(page.getByText(/Owner payment report awaiting verification · HKD-REP-01/i)).toBeVisible();
  await page.getByRole("button", { name: "Review in hotel" }).first().click();

  const repDialog = page.getByRole("dialog", { name: /HKD-REP-01/i });
  await expect(repDialog).toBeVisible();
  await repDialog.getByRole("button", { name: "View proof" }).click();
  await expect(repDialog.getByAltText("Owner payment proof")).toBeVisible();
  await repDialog.getByRole("button", { name: /Verify & allocate receipt/i }).click();
  await repDialog.getByRole("button", { name: /Confirm & record receipt/i }).click();
  await expect(repDialog).toHaveCount(0);
  await expect(page.getByText(/Recorded dues receipt for HKD-REP-01/i)).toBeVisible();

  // Correct the recorded receipt & verify linked report remains Recorded with correction note
  await page.getByRole("button", { name: "Inspect / Correct" }).first().click();
  const corDialog = page.getByRole("dialog", { name: /HKD-REC-01/i });
  await corDialog.getByPlaceholder(/Reason for correction/i).fill("Wrong date entered");
  await corDialog.getByRole("button", { name: "Preview correction" }).click();
  await corDialog.getByRole("button", { name: "Confirm correction" }).click();
  await expect(corDialog).toHaveCount(0);
  await page.getByRole("button", { name: /All \(1\)/i }).click();
  await expect(page.getByText("Recorded", { exact: true })).toBeVisible();
  await expect(page.getByText(/Receipt HKD-REC-01 corrected/i)).toBeVisible();

  // 5. Payouts: Assess deductions + Record prepared payout with bank acknowledgement
  await page.getByRole("tab", { name: /Payouts/i }).click();
  await page.getByRole("button", { name: "Assess deductions" }).first().click();
  const dedDialog = page.getByRole("dialog", { name: /Assess deductions/i });
  await expect(dedDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dedDialog).toHaveCount(0);

  await page.getByRole("button", { name: "Record payment" }).first().click();
  const payDialog = page.getByRole("dialog", { name: /HKP-PREP-01/i });
  await payDialog.getByPlaceholder(/NEFT \/ IMPS \/ UTR reference/i).fill("Draft remittance");
  await page.keyboard.press("Escape");
  const unsaved = page.getByRole("alertdialog");
  await expect(unsaved).toBeVisible();
  await unsaved.getByRole("button", {name: "Keep editing"}).click();
  await expect(payDialog.getByPlaceholder(/NEFT \/ IMPS \/ UTR reference/i)).toHaveValue("Draft remittance");
  await payDialog.getByRole("checkbox").check();
  await payDialog.locator('input[type="date"]').fill("2026-11-27");
  await payDialog.getByPlaceholder(/NEFT \/ IMPS \/ UTR reference/i).fill("UTR-PAY-1");
  await payDialog.getByRole("button", { name: "Review payment recording" }).click();
  await payDialog.getByRole("button", { name: "Confirm payout paid" }).click();
  await expect(payDialog).toHaveCount(0);

  // 6. Bookings tab & Activity tab
  await page.getByRole("tab", { name: /Bookings/i }).click();
  await page.getByRole("button", { name: "Inspect" }).first().click();
  await expect(page.getByRole("dialog", { name: /HK-DED-1/i })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.screenshot({path: test.info().outputPath("admin-finances-desktop.png"), fullPage: true});

  // 7. Delayed property switch guard + browser Back + 390px Mobile check
  await page.request.get("/api/test/delay-royal?ms=600");
  await page.getByRole("button", { name: "Switch hotel", exact: true }).click();
  await page.getByRole("option", { name: "Azure Marina Suites" }).click();
  await expect(
    page.getByRole("heading", { name: "Azure Marina Suites", exact: true }),
  ).toBeVisible();
  await page.waitForTimeout(700);
  // Stale Royal response never overwrites Azure!
  await expect(
    page.getByRole("heading", { name: "Azure Marina Suites", exact: true }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator("main").first().evaluate((el) => getComputedStyle(el).paddingLeft)).toBe("0px");
  const overflowInfo = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    wide: [...document.querySelectorAll("*")]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 8)
      .map((el) => `${el.tagName}.${el.className?.toString().slice(0, 60)} right=${Math.round(el.getBoundingClientRect().right)}`),
  }));
  expect(overflowInfo, JSON.stringify(overflowInfo)).toMatchObject({
    scrollWidth: overflowInfo.innerWidth,
  });

  await page.screenshot({path: test.info().outputPath("admin-finances-mobile.png"), fullPage: true});
  await page.setViewportSize({ width: 820, height: 1180 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Royal Courtyard", exact: true }),
  ).toBeVisible();

  expect(errors).toEqual([]);
});

test("hotel search debounces requests and retains input focus and results during loading", async ({ page }) => {
  const queries: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/admin/finances?*", async route => {
    const q = new URL(route.request().url()).searchParams.get("q");
    if (q) queries.push(q);
    if (q === "royal") await gate;
    await route.continue();
  });
  await page.goto("/admin/finances?view=overview");
  const directory = page.getByRole("region", { name: "Hotel directory" });
  const input = directory.getByRole("searchbox", { name: "Search hotel directory" });
  await expect(directory.getByText("Royal Courtyard").first()).toBeVisible();
  await page.evaluate(() => { (window as Window & { searchSentinel?: string }).searchSentinel = "preserved"; });
  await input.pressSequentially("royal", { delay: 35 });
  await expect(input).toHaveValue("royal");
  await expect.poll(() => queries).toEqual(["royal"]);
  await expect(input).toBeFocused();
  await expect(directory.getByText("Updating hotels…")).toBeVisible();
  await expect(directory.getByText("Azure Marina").first()).toBeVisible();
  await expect(page.getByLabel("Loading admin finances")).toHaveCount(0);
  release();
  await expect(directory.getByText("Azure Marina")).toHaveCount(0);
  await expect(directory.getByText("Royal Courtyard").first()).toBeVisible();
  await expect(input).toBeFocused();
  await expect(page).toHaveURL(/hotelQ=royal/);
  expect(await page.evaluate(() => (window as Window & { searchSentinel?: string }).searchSentinel)).toBe("preserved");
  expect(queries).toEqual(["royal"]);
});

test("search reset cancels pending input and combines safely with other filters and Back", async ({ page }) => {
  const queries: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/finances" && url.searchParams.has("q")) queries.push(url.searchParams.get("q")!);
  });
  await page.goto("/admin/finances?view=overview");
  const directory = page.getByRole("region", { name: "Hotel directory" });
  const input = directory.getByRole("searchbox", { name: "Search hotel directory" });
  await expect(input).toBeVisible();
  await input.fill("pending");
  await directory.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(input).toHaveValue("");
  await page.waitForTimeout(450); // Wait beyond the debounce to detect a stale queued search.
  expect(queries).toEqual([]);
  await input.fill("royal");
  await directory.getByLabel("Filter hotels").selectOption("has_ready");
  await directory.getByLabel("Sort hotels").selectOption("highest_dues");
  await expect.poll(() => new URL(page.url()).searchParams.get("hotelQ")).toBe("royal");
  expect(new URL(page.url()).searchParams.get("hotelFilter")).toBe("has_ready");
  expect(new URL(page.url()).searchParams.get("hotelSort")).toBe("highest_dues");
  await input.fill("must-not-overwrite-navigation");
  await page.evaluate(() => window.history.pushState(null, "", "?view=overview&hotelQ=azure"));
  await expect(input).toHaveValue("azure");
  await expect(directory.getByText("Azure Marina").first()).toBeVisible();
  await page.waitForTimeout(450);
  expect(queries).not.toContain("must-not-overwrite-navigation");
  await page.goBack();
  await expect(input).toHaveValue("royal");
  await expect(directory.getByText("Royal Courtyard").first()).toBeVisible();
  await directory.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(input).toHaveValue("");
  expect(new URL(page.url()).searchParams.has("hotelQ")).toBe(false);
  expect(new URL(page.url()).searchParams.has("hotelFilter")).toBe(false);
  expect(new URL(page.url()).searchParams.has("hotelSort")).toBe(false);
});
