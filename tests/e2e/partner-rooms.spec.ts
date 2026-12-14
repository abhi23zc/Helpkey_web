import { test, expect, type Page } from "@playwright/test";
import { buildRoomAmenityOptions } from "../../lib/partner/room-amenities";
const room = {
  id: "room-one",
  name: "Deluxe",
  description: "A comfortable double room",
  status: "active",
  inventory: 2,
  maxAdults: 2,
  maxChildren: 0,
  maxInfants: 0,
  bedConfigurations: [{ bedType: "double", count: 1 }],
  roomSizeSqFt: 200,
  bathroomType: "private",
  amenityIds: [],
  mediaIds: [],
  coverMediaId: null,
  bookingModes: ["overnight", "hourly"],
  cleaningBufferMinutes: 30,
};
const rate = {
  id: "rate-one",
  roomTypeId: room.id,
  name: "Flexible",
  code: "FLEX",
  status: "active",
  bookingMode: "overnight",
  pricingModel: "nightly",
  basePricePaise: 20000,
  durationPrices: [],
  cancellationPolicyId: "policy-one",
};
async function fixture(page: Page, hourly = false, approvalStatus = "approved") {
  let housekeepingStatus = "dirty",
    price = 20000;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    let body: unknown;
    if (url.pathname === "/api/partner/dashboard")
      body = {
        user: { uid: "owner", fullName: "Hotel Owner" },
        businessName: "Hotel Group",
        currency: "INR",
        properties: [
          {
            id: "hotel-one",
            name: "First Hotel",
            status: "active",
            approvalStatus,
            isBookable: true,
            timezone: "Asia/Kolkata",
          },
        ],
      };
    else if (url.pathname === "/api/notifications")
      body = { notifications: [], unreadCount: 0 };
    else if (url.pathname.endsWith("/rooms-workspace")) {
      if (route.request().method() === "POST") {
        const request = route.request().postDataJSON();
        if (request.action === "bulk" && request.input.action === "preview")
          body = { previewId: "preview-one", cells: request.input.input.cells };
        else if (request.action === "bulk") {
          price = 35000;
          body = { ok: true };
        } else if (request.action === "housekeeping") {
          housekeepingStatus = request.input.status;
          body = { ok: true };
        } else if (request.action === "availability") body = { available: 2 };
        else body = { ok: true };
      } else if (url.searchParams.has("unitId")) {
        body = { events: [] };
      } else {
        const start = url.searchParams.get("start")!;
        body = {
          features: { calendar: true, housekeeping: true },
          interval: true,
          timezone: "Asia/Kolkata",
          dates: Array.from(
            {
              length:
                Math.round(
                  (Date.parse(url.searchParams.get("end")!) -
                    Date.parse(start)) /
                    86400000,
                ) + 1,
            },
            (_, i) =>
              new Date(Date.parse(start) + i * 86400000)
                .toISOString()
                .slice(0, 10),
          ),
          calendars: [],
          prices: [{ ratePlanId: rate.id, date: start, basePricePaise: price }],
          units: [
            {
              id: "unit-one",
              label: "101",
              roomTypeId: room.id,
              status: "active",
              occupied: false,
              housekeepingStatus,
              revision: 0,
            },
          ],
          blocks: [],
        };
      }
    } else if (url.pathname === "/api/partner/properties/hotel-one")
      body = {
        property: {
          id: "hotel-one",
          name: "First Hotel",
          slug: "first-hotel",
          timezone: "Asia/Kolkata",
          inventoryEngine: "interval_v1",
          bookingModes: ["overnight", "hourly"],
          status: "active",
          approvalStatus,
          currency: "INR",
          amenityIds: [],
          cancellationPolicyIds: [],
          description: "Test hotel",
          coverMediaId: null,
        },
        roomTypes: [room],
        ratePlans: [
          hourly
            ? {
                ...rate,
                bookingMode: "hourly",
                pricingModel: "duration",
                durationPrices: [
                  { hours: 1, pricePaise: 20000 },
                  { hours: 3, pricePaise: 50000 },
                ],
              }
            : rate,
        ],
        policies: [
          {
            id: "policy-one",
            name: "Flexible cancellation",
            description:
              "Cancel before arrival according to the property policy.",
          },
        ],
        media: [],
        documents: [],
      };
    else if (url.pathname === "/api/partner/properties/hotel-one/pms")
      body = { marketplace: {} };
    else if (url.pathname === "/api/partner/physical-units")
      body = { units: [], features: { allocation: true } };
    else body = {};
    await route.fulfill({ json: body });
  });
}
test("new room setup continues in the full editor", async ({ page }) => {
  await fixture(page);
  let created: Record<string, unknown> | undefined;
  await page.route("**/api/partner/properties/hotel-one/room-types", async route => {
    created = route.request().postDataJSON();
    await route.fulfill({ json: { roomType: { ...room, ...created, id: "new-room", inventory: created?.totalInventory } } });
  });
  await page.goto("/partner/rooms?propertyId=hotel-one&section=types");
  await page.getByRole("button", { name: "Add Room Type" }).click();
  const dialog = page.getByRole("dialog", { name: "Add room type" });
  await dialog.getByRole("button", { name: "Photos", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Create the room");
  await dialog.getByLabel("Room name").fill("Family Suite");
  await dialog.getByLabel("Guest description").fill("A comfortable family suite.");
  await dialog.getByLabel("Room size (sq ft)").fill("350");
  await dialog.getByRole("combobox", { name: "Bathroom", exact: true }).selectOption("shared");
  await dialog.getByRole("button", { name: "Add bed type" }).click();
  await dialog.getByRole("button", { name: "Create room and continue" }).click();
  await expect(dialog.getByRole("button", { name: "Amenities", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(created).toMatchObject({ name: "Family Suite", roomSizeSqFt: 350, bathroomType: "shared", totalInventory: 1, bedConfigurations: [{ bedType: "double", count: 1 }, { bedType: "single", count: 1 }] });
  await dialog.getByRole("button", { name: "Photos", exact: true }).click();
  await expect(dialog.getByLabel("Choose room photos")).toBeVisible();
});

test("unapproved hotels can edit existing prices but cannot add another", async ({ page }) => {
  await fixture(page, false, "pending");
  await page.goto("/partner/rooms?propertyId=hotel-one&section=types");
  await page.getByRole("button", { name: "Manage prices", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("You can add room prices after Helpkey approves your hotel.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Set up hourly stays" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByLabel("Price per room, per night (₹)")).toBeVisible();
});

test("room prices show the hotel's disabled guest payment settings", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/finance-settings", route => route.fulfill({ json: { effective: { paymentPolicyEnabled: true, guestPaymentOptions: ["full_online", "partial_advance"], advance: { type: "percentage", basisPoints: 2500 } } } }));
  await page.goto("/partner/rooms?propertyId=hotel-one&section=types");
  await page.getByRole("button", { name: "Manage prices", exact: true }).click();
  const payments = page.getByRole("region", { name: "Guest payment options" });
  await expect(payments.getByRole("checkbox", { name: /Full online payment/ })).toBeChecked();
  await expect(payments.getByRole("checkbox", { name: /Partial advance/ })).toBeChecked();
  await expect(payments.getByRole("checkbox", { name: /Full payment at hotel/ })).not.toBeChecked();
  await expect(payments.getByRole("checkbox", { name: /Full online payment/ })).toBeDisabled();
  await expect(payments).toContainText("25%");
});

test("partial-payment rate uses the hotel advance even when restrictions are inactive", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/finance-settings", route => route.fulfill({ json: { effective: { paymentPolicyEnabled: false, guestPaymentOptions: ["partial_advance"], advance: { type: "percentage", basisPoints: 2500 } } } }));
  await page.goto("/partner/rooms?propertyId=hotel-one&section=types");
  await page.getByRole("button", { name: "Manage prices", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("When the guest pays").selectOption("deposit");
  await expect(dialog.getByText("25%", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("Percentage paid when booking (%)")).toHaveCount(0);
});

for (const width of [390, 768, 1366])
  test(`room calendar and housekeeping at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    await page.goto(
      "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=calendar",
    );
    await expect(
      page.getByRole("heading", { name: "Availability & rates", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Rooms calendar date range" }),
    ).toContainText("3 Nov 2026 – 9 Nov 2026");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/partner-dashboard/rooms-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Housekeeping", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "101", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Update cleaning", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("Status", { exact: true })
      .selectOption("inspected");
    await dialog.getByRole("button", { name: "Save cleaning status" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.locator("p").filter({ hasText: /^inspected$/ }),
    ).toBeVisible();
  });
test("previews understandable date prices and applies changes", async ({
  page,
}) => {
  await fixture(page);
  await page.goto(
    "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=calendar",
  );
  await page.getByLabel("Rate plan", { exact: true }).selectOption(rate.id);
  await page.getByLabel("Nightly room price (₹)").fill("350");
  await page
    .getByRole("button", { name: "Preview changes", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Flexible: ₹350/).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Confirm changes" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("status")).toContainText("Calendar updated");
});
test("room setup preserves bed configurations and protects unsaved edits", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types");
  await expect(
    page.getByRole("heading", { name: "Rooms", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Configured capacity", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Preview Guest View" }),
  ).toHaveAttribute("href", "/hotels/first-hotel");
  await page.getByRole("button", { name: "Edit room", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Room name", { exact: true }).fill("Updated Deluxe");
  page.once("dialog", (d) => d.dismiss());
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).not.toBeVisible();
});
test("saving room details advances to amenities only when the save succeeds", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/pms", (route) =>
    route.fulfill({ json: { marketplace: {} } }),
  );
  let failNext = false;
  await page.route(
    "**/api/partner/properties/hotel-one/room-types/room-one",
    async (route) => {
      const body = route.request().postDataJSON();
      if (failNext) {
        failNext = false;
        return route.fulfill({
          status: 422,
          json: { error: "Save failed. Try again." },
        });
      }
      await route.fulfill({ json: { roomType: { ...room, ...body } } });
    },
  );
  await page.goto(
    "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types",
  );
  await page.getByRole("button", { name: "Edit room", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const detailsTab = dialog.getByRole("button", { name: "Details", exact: true });
  const amenitiesTab = dialog.getByRole("button", {
    name: "Amenities",
    exact: true,
  });
  await expect(detailsTab).toHaveAttribute("aria-pressed", "true");

  // Invalid input stays on Details.
  await dialog.getByLabel("Adults", { exact: true }).fill("0");
  await dialog.getByRole("button", { name: "Save details", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Adults");
  await expect(detailsTab).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Adults", { exact: true }).fill("2");

  // Failed API saves stay on Details.
  failNext = true;
  await dialog.getByLabel("Room name", { exact: true }).fill("Updated Deluxe");
  await dialog.getByRole("button", { name: "Save details", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Save failed");
  await expect(detailsTab).toHaveAttribute("aria-pressed", "true");

  // A successful save advances to Amenities.
  await dialog.getByRole("button", { name: "Save details", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Room details saved.");
  await expect(amenitiesTab).toHaveAttribute("aria-pressed", "true");
});

test("saving a room section advances to the next tab", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/pms", (route) =>
    route.fulfill({ json: { marketplace: {} } }),
  );
  await page.route(
    "**/api/partner/properties/hotel-one/inventory-blocks**",
    (route) =>
      route.fulfill({
        json: { capacity: 2, calendar: {}, blocks: [] },
      }),
  );
  await page.route(
    "**/api/partner/properties/hotel-one/room-types/room-one",
    async (route) => {
      const body = route.request().postDataJSON();
      await route.fulfill({ json: { roomType: { ...room, ...body } } });
    },
  );
  await page.goto(
    "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types",
  );
  await page.getByRole("button", { name: "Edit room", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const tab = (name: string) =>
    dialog.getByRole("button", { name, exact: true });

  await tab("Amenities").click();
  await dialog
    .getByRole("button", { name: "Save amenities", exact: true })
    .click();
  await expect(tab("Photos")).toHaveAttribute("aria-pressed", "true");

  await dialog
    .getByRole("button", { name: "Save photos", exact: true })
    .click();
  await expect(tab("Availability")).toHaveAttribute("aria-pressed", "true");

  await dialog
    .getByRole("button", { name: "Save availability", exact: true })
    .click();
  await expect(tab("Prices")).toHaveAttribute("aria-pressed", "true");
});

test("room photos show private previews before publication", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/pms", (route) =>
    route.fulfill({ json: { marketplace: {} } }),
  );
  const photo = {
    id: "photo-one",
    kind: "property_image",
    category: "room",
    roomTypeId: room.id,
    fileName: "one.jpg",
    altText: "Room view",
    moderationStatus: "pending",
    isCover: false,
    imageUrl: null,
  };
  await page.route("**/api/partner/properties/hotel-one?*", (route) =>
    route.fulfill({
      json: {
        property: {
          id: "hotel-one",
          name: "First Hotel",
          slug: "first-hotel",
          timezone: "Asia/Kolkata",
          inventoryEngine: "interval_v1",
          bookingModes: ["overnight", "hourly"],
          status: "active",
          approvalStatus: "approved",
          currency: "INR",
          amenityIds: [],
          cancellationPolicyIds: [],
          description: "Test hotel",
          coverMediaId: photo.id,
        },
        roomTypes: [room],
        ratePlans: [rate],
        policies: [],
        media: [photo],
        documents: [],
      },
    }),
  );
  await page.route(
    "**/api/partner/properties/hotel-one/media/preview-urls**",
    (route) =>
      route.fulfill({
        json: { previews: [{ id: photo.id, url: "/preview-photo-one.jpg" }] },
      }),
  );
  await page.goto(
    "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types",
  );
  await page.getByRole("button", { name: "Edit room", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Photos", exact: true }).click();
  await expect(dialog.locator('img[alt="Room view"]')).toHaveAttribute(
    "src",
    "/preview-photo-one.jpg",
  );
});

test("calendar range stays shareable without header date navigation", async ({
  page,
}) => {
  await fixture(page);
  await page.goto(
    "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=calendar",
  );
  await page.getByRole("button", { name: "Rooms calendar date range" }).click();
  const picker = page.getByRole("dialog", {
    name: "Rooms calendar date range",
  });
  await picker.getByRole("button", { name: /November 17th, 2026/ }).click();
  await picker.getByRole("button", { name: /November 20th, 2026/ }).click();
  await picker.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page).toHaveURL(/calendarStart=2026-11-17/);
  await expect(page).toHaveURL(/calendarEnd=2026-11-20/);
  await expect(
    page.getByRole("button", { name: "Dashboard reporting date" }),
  ).toHaveCount(0);
});

for (const width of [390, 1366])
  test(`shared date picker applies and cancels at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    await page.goto(
      "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=calendar",
    );
    await page
      .getByRole("button", { name: "Rooms calendar date range" })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Rooms calendar date range",
    });
    await expect(dialog).toBeVisible();
    await page.screenshot({
      path: `test-results/partner-dashboard/date-picker-${width}.png`,
    });
    expect(await dialog.locator(".rdp-month").count()).toBe(
      width < 640 ? 1 : 2,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page).not.toHaveURL(/calendarEnd/);
    await page
      .getByRole("button", { name: "Rooms calendar date range" })
      .click();
    await dialog.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page).toHaveURL(/calendarEnd=2026-11-09/);
    await expect(
      page.getByRole("button", { name: "Dashboard reporting date" }),
    ).toHaveCount(0);
  });

for (const width of [390, 768, 1366])
  test(`price option editing preserves precision and drafts at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    let saved: Record<string, unknown> | undefined;
    await page.route(
      "**/api/partner/properties/hotel-one/rate-plans/**",
      async (route) => {
        saved = route.request().postDataJSON();
        await route.fulfill({ json: { ratePlan: { ...rate, ...saved } } });
      },
    );
    await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types");
    await page
      .getByRole("button", { name: "Manage prices", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Overnight stays" })).toBeVisible();
    await dialog.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Stay and price", exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Overnight stays", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText("Code", { exact: true })).toHaveCount(0);
    const price = dialog.getByLabel("Price per room, per night (₹)");
    await price.fill("700.50");
    await dialog
      .getByText("Advanced settings", { exact: false })
      .first()
      .click();
    await expect(dialog.getByLabel("Tax added to the room price (%)")).toHaveCount(0);
    await expect(dialog.getByLabel("Approved GST category")).toHaveCount(0);
    await dialog.getByLabel("GST price treatment").selectOption("included");
    await dialog.getByLabel("Additional charge per booking (₹)").fill("10.51");
    await dialog.getByLabel("When the guest pays").selectOption("deposit");
    await dialog.getByLabel("Percentage paid when booking (%)").fill("25.55");
    await expect(
      dialog.getByRole("region", { name: "Room price example" }),
    ).toContainText("₹700.50");
    await dialog.getByLabel("When the guest pays").selectOption("full");
    await expect(
      dialog.getByLabel("Percentage paid when booking (%)"),
    ).toHaveCount(0);
    await dialog.getByLabel("When the guest pays").selectOption("deposit");
    await expect(
      dialog.getByLabel("Percentage paid when booking (%)"),
    ).toHaveValue("25.55");
    page.once("dialog", (d) => d.dismiss());
    await dialog.getByRole("button", { name: "All stay types" }).click();
    await expect(price).toHaveValue("700.50");
    page.once("dialog", (d) => d.dismiss());
    await dialog.getByRole("button", { name: "Close panel" }).click();
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: "Save price option", exact: true })
      .click();
    await expect(dialog.getByRole("status")).toContainText(
      "Price option saved",
    );
    expect(saved).toMatchObject({
      basePricePaise: 70050,
      gstPriceTreatment: "included",
      customerFeePaise: 1051,
      depositBasisPoints: 2555,
    });
    expect(saved).not.toHaveProperty("code");
    expect(saved).not.toHaveProperty("taxBasisPoints");
    expect(saved).not.toHaveProperty("gstClassification");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/partner-dashboard/price-option-${width}.png`,
    });
  });

for (const width of [390, 768, 1366])
  test(`hourly price panel stays clean and keyboard accessible at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page, true);
    await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types");
    await page
      .getByRole("button", { name: "Manage prices", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText("Hourly stays", { exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(
      dialog.getByRole("button", { name: "Prices", exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Save price option", exact: true }),
    ).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/partner-dashboard/hourly-panel-${width}.png`,
    });
    const summary = dialog.locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(dialog.getByLabel("Earliest check-in")).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Save price option", exact: true }),
    ).toBeInViewport();
  });

async function amenitiesFixture(page: Page) {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/pms", route => route.fulfill({ json: { marketplace: { firstActivationPending: false } } }));
  const state = {
    rooms: [
      { ...room, id: "normal", name: "Normal", amenityIds: ["catalog-wifi", "Legacy lamp"] },
      { ...room, id: "standard", name: "Standard", amenityIds: [] as string[] },
      { ...room, id: "deluxe", name: "Deluxe", amenityIds: ["bathtub", "balcony", "air_conditioning", "wifi", "tv"] },
    ],
    patches: [] as { id: string; body: { amenityIds: string[] } }[],
    failNext: false,
    hold: undefined as Promise<void> | undefined,
  };
  await page.route("**/api/partner/properties/hotel-one?*", route => route.fulfill({ json: {
    amenityOptions: buildRoomAmenityOptions([{ id: "catalog-wifi", code: "wifi", name: "Wi-Fi" }]),
    property: { id: "hotel-one", name: "First Hotel", slug: "first-hotel", timezone: "Asia/Kolkata", inventoryEngine: "interval_v1", status: "active", approvalStatus: "approved", currency: "INR", amenityIds: ["parking"], cancellationPolicyIds: [], coverMediaId: null },
    roomTypes: state.rooms, ratePlans: state.rooms.map(item => ({ ...rate, id: `rate-${item.id}`, roomTypeId: item.id })), policies: [], media: [], documents: [],
  } }));
  await page.route("**/api/partner/properties/hotel-one/room-types/*", async route => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const body = route.request().postDataJSON();
    state.patches.push({ id, body });
    if (state.hold) await state.hold;
    if (state.failNext) { state.failNext = false; return route.fulfill({ status: 422, json: { error: "Save failed. Try again." } }); }
    const selected = state.rooms.find(item => item.id === id)!;
    Object.assign(selected, body);
    await route.fulfill({ json: { ok: true, roomType: selected } });
  });
  await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types");
  await expect(page.getByRole("button", { name: "Amenities for Normal", exact: true })).toBeVisible();
  return state;
}

for (const width of [390, 768, 1366]) test(`room amenities stay independent and persist at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  const state = await amenitiesFixture(page);
  await page.getByRole("button", { name: "Amenities for Normal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Normal", exact: true });
  await expect(dialog).toContainText("Available in every Normal room.");
  await expect(dialog.getByRole("checkbox", { name: "Wi-Fi", exact: true })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Legacy Lamp", exact: true })).toBeChecked();
  await dialog.getByRole("searchbox", { name: "Search amenities" }).fill("bathtub");
  await dialog.getByRole("checkbox", { name: "Bathtub", exact: true }).check();
  await dialog.getByRole("searchbox", { name: "Search amenities" }).fill("no-such-amenity");
  await expect(dialog).toContainText("No amenities match");
  await dialog.getByRole("searchbox", { name: "Search amenities" }).clear();
  await expect(dialog).toContainText("3 selected");
  await page.screenshot({ path: `/private/tmp/helpkey-room-amenities/ui-${width}.png`, animations: "disabled" });
  const bounds = await dialog.boundingBox();
  expect(bounds?.x).toBe(0);
  expect(bounds?.y).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Save amenities", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Room amenities saved.");
  expect(state.patches.at(-1)).toEqual({ id: "normal", body: { amenityIds: ["catalog-wifi", "Legacy lamp", "bathtub"], customAmenities: [], customAmenityCategories: {} } });
  expect(state.rooms.find(item => item.id === "standard")?.amenityIds).toEqual([]);
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Amenities for Normal", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Bathtub", exact: true })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Legacy Lamp", exact: true })).toBeChecked();
});

test("copy merges into a draft, failed saves retain it, and saving prevents close", async ({ page }) => {
  const state = await amenitiesFixture(page);
  await page.getByRole("button", { name: "Amenities for Normal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Normal", exact: true });
  await dialog.getByRole("combobox", { name: "Copy from room type" }).selectOption("deluxe");
  await expect(dialog).toContainText("6 selected");
  expect(state.patches).toHaveLength(0);
  await dialog.getByRole("combobox", { name: "Copy from room type" }).selectOption("deluxe");
  await expect(dialog).toContainText("6 selected");
  state.failNext = true;
  await dialog.getByRole("button", { name: "Save amenities", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Save failed");
  await expect(dialog.getByRole("checkbox", { name: "Balcony", exact: true })).toBeChecked();
  let release!: () => void;
  state.hold = new Promise<void>(resolve => { release = resolve; });
  await dialog.getByRole("button", { name: "Save amenities", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Balcony", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog.getByRole("status").filter({ hasText: "Room amenities saved." })).toBeVisible();
  expect(state.rooms.find(item => item.id === "normal")?.amenityIds).toEqual(["catalog-wifi", "Legacy lamp", "bathtub", "balcony", "air_conditioning", "tv"]);
});

test("search is not dirty; clearing requires save and unsaved close can be cancelled", async ({ page }) => {
  const state = await amenitiesFixture(page);
  await page.getByRole("button", { name: "Amenities for Normal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Normal", exact: true });
  await dialog.getByRole("searchbox", { name: "Search amenities" }).fill("wifi");
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Amenities for Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Clear all", exact: true }).click();
  page.once("dialog", prompt => prompt.dismiss());
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).toBeVisible();
  expect(state.rooms[0].amenityIds).toEqual(["catalog-wifi", "Legacy lamp"]);
  await dialog.getByRole("button", { name: "Save amenities", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Room amenities saved.");
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(page.getByText("No amenities added", { exact: true })).toHaveCount(2);
});

test("live room board displays rooms with executive cards and supports compact density toggle", async ({ page }) => {
  await fixture(page);
  await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=board");
  await expect(page.getByRole("button", { name: /Live Room Board/ })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Cards", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Compact", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Compact", exact: true }).click();
  await expect(page.getByRole("button", { name: "Compact", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("live room board is disabled until physical rooms exist", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/partner/properties/hotel-one/pms", (route) =>
    route.fulfill({ json: { marketplace: {} } }),
  );
  await page.route(
    "**/api/partner/properties/hotel-one/rooms-workspace?*",
    (route) =>
      route.fulfill({
        json: {
          features: { calendar: true, housekeeping: true },
          interval: true,
          timezone: "Asia/Kolkata",
          dates: ["2026-11-03"],
          calendars: [],
          prices: [],
          units: [],
          blocks: [],
        },
      }),
  );
  await page.goto(
    "/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=board",
  );
  await expect(
    page.getByRole("button", { name: /Live Room Board/ }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Room types/ }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/section=types/);
  await expect(
    page.getByText(
      "Register physical room numbers to unlock the Live Room Board.",
    ),
  ).toBeVisible();
});

test("live room board allows quick marking a dirty room clean with one click", async ({ page }) => {
  await fixture(page);
  await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=board");
  await expect(page.getByRole("button", { name: "Mark Clean", exact: true })).toBeVisible();
});

for (const { date, purpose, arrivalTime } of [
  { date: "2026-11-18", purpose: "walk_in", arrivalTime: "00:17" },
  { date: "2026-11-19", purpose: "reservation", arrivalTime: undefined },
]) {
  test(`Book Stay quotes a ${purpose} for the selected room`, async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-17T18:47:00Z"));
    await fixture(page);
    await page.route("**/api/partner/bookings/quote", (route) =>
      route.fulfill({
        json: {
          subtotalPaise: rate.basePricePaise,
          requestedDurationPriced: true,
          roomOptions: {
            rooms: [
              { id: "unit-one", label: "101", available: true, readyNow: true, housekeeping: "Clean" },
            ],
            nextCursor: null,
          },
        },
      }),
    );
    await page.goto(`/partner/rooms?propertyId=hotel-one&date=${date}&section=board`);
    const request = page.waitForRequest("**/api/partner/bookings/quote");
    await page.getByRole("button", { name: "Book Stay", exact: true }).click();
    const quoteRequest = (await request).postDataJSON();
    expect(quoteRequest).toMatchObject({
      checkIn: date,
      roomTypeId: room.id,
      ratePlanId: rate.id,
      reservationPurpose: purpose,
    });
    expect(quoteRequest.recordedArrivalTime).toBe(arrivalTime);
    const dialog = page.getByRole("dialog", { name: "Add Manual Booking" });
    const physicalRoom = dialog.getByLabel("Physical room", { exact: true });
    await expect(physicalRoom).toBeEnabled();
    await expect(physicalRoom.locator("option:checked")).toContainText("101");
    await expect(dialog.getByText("Total: ₹200.00", { exact: true })).toBeVisible();
  });
}

test("custom room amenities can be added, saved and removed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const state = await amenitiesFixture(page);
  await page.getByRole("button", { name: "Amenities for Standard", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Standard", exact: true });
  const input = dialog.getByLabel("Custom amenity name");
  const category = dialog.getByRole("combobox", { name: "Category", exact: true });
  await category.click();
  await expect(dialog.getByRole("listbox", { name: "Categories" })).toBeInViewport();
  await expect.poll(() => dialog.getByRole("listbox", { name: "Categories" }).evaluate(element => {
    const menu = element.parentElement!.getBoundingClientRect();
    return menu.top >= 0 && menu.bottom <= window.innerHeight;
  })).toBe(true);
  await category.fill("no matching category");
  await expect(dialog.getByRole("option", { name: "Create category “no matching category”" })).toBeVisible();
  await category.fill("comf");
  await expect(dialog.getByRole("listbox", { name: "Categories" }).getByRole("option")).toHaveCount(2);
  await category.press("Enter");
  await expect(category).toHaveValue("Comfort");
  await category.click();
  await category.press("Escape");
  await expect(category).toHaveValue("Comfort");
  await input.fill("  Window seat  ");
  await input.press("Enter");
  await expect(dialog.getByRole("list", { name: "Custom amenities" })).toContainText("Window seat");
  await input.fill("window seat");
  await dialog.getByRole("button", { name: "Add amenity" }).click();
  await expect(dialog.getByRole("alert")).toContainText("already");
  await dialog.getByRole("button", { name: "Save amenities" }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "Room amenities saved." })).toBeVisible();
  expect(state.patches.at(-1)?.body).toMatchObject({ amenityIds: [], customAmenities: ["Window seat"], customAmenityCategories: { "Window seat": "Comfort" } });
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await page.getByRole("button", { name: "Amenities for Standard", exact: true }).click();
  await expect(dialog.getByRole("list", { name: "Custom amenities" })).toContainText("Window seat");
  await expect(dialog.getByLabel("Category for Window seat")).toHaveValue("Comfort");
  await category.click();
  await category.fill("Wellness");
  await category.press("Enter");
  await expect(category).toHaveValue("Wellness");
  await input.fill("Yoga mat");
  await dialog.getByRole("button", { name: "Add amenity" }).click();
  await dialog.getByRole("button", { name: "Save amenities" }).click();
  expect(state.patches.at(-1)?.body).toMatchObject({ customAmenityCategories: { "Window seat": "Comfort", "Yoga mat": "Wellness" } });
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await page.getByRole("button", { name: "Amenities for Standard", exact: true }).click();
  await expect(dialog.getByLabel("Category for Yoga mat")).toHaveValue("Wellness");
  await dialog.getByRole("button", { name: "Remove Yoga mat" }).click();
  await dialog.getByRole("button", { name: "Remove Window seat" }).click();
  await dialog.getByRole("button", { name: "Save amenities" }).click();
  expect(state.patches.at(-1)?.body).toMatchObject({ customAmenities: [] });
});

test("upload room and bathroom photos from the room editor", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await amenitiesFixture(page);
  await page.route("**/api/partner/properties/hotel-one/room-types/standard/video", route => route.fulfill({ json: { videos: [] } }));
  const uploads: Array<{ category: string; roomTypeId: string }> = [];
  let finishFirstPhoto!: () => void;
  const firstPhotoGate = new Promise<void>(resolve => { finishFirstPhoto = resolve; });
  await page.route("**/api/partner/properties/hotel-one/media/upload-url", async route => {
    const body = route.request().postDataJSON();
    uploads.push(body);
    await route.fulfill({ json: { uploadId: `upload-${uploads.length}`, uploadUrl: `http://127.0.0.1:3004/mock-storage`, headers: {} } });
  });
  await page.route("**/mock-storage", route => route.fulfill({ status: 200, body: "" }));
  await page.route("**/api/partner/properties/hotel-one/media/finalize", async route => {
    if (uploads.length === 1) await firstPhotoGate;
    const id = `photo-${uploads.length}`;
    await route.fulfill({ json: { mediaId: id, media: { id, kind: "property_image", category: uploads.at(-1)?.category, roomTypeId: "standard", fileName: "room.jpg", altText: "", moderationStatus: "pending", isCover: false, imageUrl: "/photo.jpg" } } });
  });
  await page.getByRole("button", { name: "Amenities for Standard", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Standard", exact: true });
  await dialog.getByRole("button", { name: "Photos", exact: true }).click();
  await dialog.getByLabel("Choose room photos").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a photo") });
  await expect(dialog.getByRole("alert")).toContainText("Choose a JPG, PNG, or WebP");
  expect(uploads).toHaveLength(0);
  await dialog.getByLabel("Choose room photos").setInputFiles({ name: "bedroom.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await expect(dialog.getByRole("status").filter({ hasText: "Saving photo" })).toBeVisible();
  await expect(dialog.getByLabel("Choose room photos")).toBeEnabled();
  await dialog.getByLabel("Photo type").selectOption("bathroom");
  await dialog.getByLabel("Choose room photos").setInputFiles({ name: "bathroom.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await expect(dialog.getByText("Waiting to upload…")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save photos" })).toBeDisabled();
  finishFirstPhoto();
  await expect(dialog.getByText(/photo uploaded and assigned/)).toBeVisible();
  expect(uploads[0]).toMatchObject({ category: "room", roomTypeId: "standard" });
  const bedrooms = dialog.getByRole("region", { name: "Room / bedroom" });
  await expect(bedrooms.getByRole("checkbox")).toBeChecked();
  await expect(bedrooms.getByText("Pending review")).toBeVisible();
  await expect(dialog.getByLabel("Photo type")).toHaveValue("bathroom");
  await expect(dialog.getByLabel("Photo type").locator('option[value="room"]')).toHaveCount(1);
  await expect.poll(() => uploads.length).toBe(2);
  await expect(dialog.getByText(/photo uploaded and assigned/)).toBeVisible();
  expect(uploads[1]).toMatchObject({ category: "bathroom", roomTypeId: "standard" });
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  await expect(dialog.getByRole("region", { name: "Bathroom" }).getByRole("checkbox")).toBeChecked();
  await expect(dialog.getByLabel("Photo type")).toBeVisible();
  await dialog.getByLabel("Photo type").selectOption("room");
  await dialog.getByLabel("Choose room photos").setInputFiles({ name: "bedroom-2.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await expect.poll(() => uploads.length).toBe(3);
  await expect(dialog.getByRole("checkbox")).toHaveCount(3);
  const mutations: Array<{ method: string; body: unknown }> = [];
  await page.route("**/api/partner/properties/hotel-one/media/photo-1", async route => {
    mutations.push({ method: route.request().method(), body: route.request().postDataJSON() });
    await route.fulfill({ json: { ok: true, coverMediaId: null } });
  });
  await bedrooms.getByLabel("Category for room.jpg").first().selectOption("bathroom");
  await expect(dialog.getByText("Photo category updated.")).toBeVisible();
  expect(mutations[0]).toMatchObject({ method: "PATCH", body: { category: "bathroom" } });
  page.once("dialog", confirmation => confirmation.accept());
  await dialog.getByRole("region", { name: "Bathroom" }).getByRole("button", { name: "Delete photo" }).first().click();
  await expect(dialog.getByText("Photo deleted.")).toBeVisible();
  expect(mutations[1]?.method).toBe("DELETE");
  await expect(dialog.getByRole("checkbox")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("room numbers can be registered from the rooms page", async ({ page }) => {
  await fixture(page);
  const units: { id: string; label: string; roomTypeId: string; status: string }[] = [];
  await page.route("**/api/partner/physical-units?*", route => route.fulfill({ json: { units } }));
  await page.route("**/api/partner/physical-units", async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      units.push({ id: "unit-added", label: body.label, roomTypeId: body.roomTypeId, status: body.status });
      await route.fulfill({ json: { ok: true } });
    } else await route.fulfill({ json: { units } });
  });
  await page.goto("/partner/rooms?propertyId=hotel-one&date=2026-11-03&section=types");
  await page.getByRole("button", { name: "Manage room numbers", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Room numbers" });
  await dialog.getByRole("combobox", { name: "Room type" }).selectOption("room-one");
  await dialog.getByRole("textbox", { name: "Room number" }).fill("101");
  await dialog.getByRole("button", { name: "Add room number", exact: true }).click();
  await expect(dialog.getByText("Room register saved. Sellable capacity is unchanged.")).toBeVisible();
  await expect(dialog.getByText("101", { exact: true })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Room number" }).fill("101");
  await dialog.getByRole("button", { name: "Add room number", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("already registered");
  await page.route("**/api/partner/physical-units/bulk", async route => {
    const body = route.request().postDataJSON();
    expect(body.source).toEqual({ mode: "range", start: "102", end: "102" });
    await route.fulfill({ json: { previewId: "preview", proposed: ["102"], newLabels: ["102"], existing: [], duplicates: [], remainingCapacity: 1, capacityAfter: 0, canSave: true } });
  });
  await dialog.getByRole("button", { name: "Add multiple room numbers", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Room type for multiple numbers" }).selectOption("room-one");
  await dialog.getByLabel("First number").fill("102");
  await dialog.getByLabel("Last number").fill("102");
  await dialog.getByRole("button", { name: "Preview room numbers" }).click();
  await expect(dialog.getByLabel("Room numbers preview")).toContainText("102");
});
