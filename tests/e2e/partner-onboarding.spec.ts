import { expect, test, type Page } from "@playwright/test";

const VIEWPORTS = [320, 390, 768, 1024, 1366] as const;

async function mockOnboardingApi(
  page: Page,
  properties: Array<Record<string, unknown>> = [],
  postHandler?: (body: Record<string, unknown>) => { status: number; json: unknown },
) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/partner/onboarding" && route.request().method() === "GET") {
      await route.fulfill({
        json: {
          user: { uid: "owner", fullName: "Test Owner" },
          businessName: "Owner Group",
          currency: "INR",
          properties,
        },
      });
      return;
    }
    if (url.pathname === "/api/partner/onboarding" && route.request().method() === "POST") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      if (postHandler) {
        const res = postHandler(body);
        await route.fulfill({ status: res.status, json: res.json });
        return;
      }
      await route.fulfill({ status: 201, json: { propertyId: "draft-new-1" } });
      return;
    }
    if (url.pathname === "/api/partner/properties/draft-new-1") {
      await route.fulfill({
        json: {
          property: {
            id: "draft-new-1",
            name: "Sunrise Heritage Hotel",
            propertyType: "hotel",
            address: { city: "Jaipur", countryCode: "IN" },
            onboarding: { currentStep: 2, completedSteps: [1], initialBasicsConfirmed: true },
          },
          roomTypes: [],
          ratePlans: [],
          policies: [],
          media: [],
          documents: [],
        },
      });
      return;
    }
    await route.fulfill({ json: {} });
  });
}

for (const width of VIEWPORTS) {
  test(`first-time onboarding renders cleanly with zero overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockOnboardingApi(page, []);
    await page.goto("/partner/onboarding");

    await expect(
      page.getByRole("heading", { name: /create your property listing/i }),
    ).toBeVisible();

    // Authenticated partner header should not tell signed-in users to sign in
    await expect(page.getByText("Already a partner?")).toHaveCount(0);

    // Zero horizontal overflow
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);

    // Mobile/tablet should show compact progress bar instead of desktop stepper
    if (width < 1024) {
      await expect(page.getByText(/Step 1 of 7 · Property type/i)).toBeVisible();
      await expect(
        page.getByRole("button", { name: /What you'll need/i }),
      ).toBeVisible();
    } else {
      await expect(page.getByRole("navigation", { name: "Partner navigation" })).toBeVisible();
    }
  });
}

test("inline validation, live clearing, and submit error isolation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockOnboardingApi(page, [], () => ({
    status: 500,
    json: { error: "Temporary server issue." },
  }));
  await page.goto("/partner/onboarding");

  const nameInput = page.getByLabel(/Property name/i);
  const typeSelect = page.getByLabel(/Property type/i);

  // Blurring an empty untouched field does not prematurely show red error
  await nameInput.focus();
  await nameInput.blur();
  await expect(page.getByText(/at least 2 characters/i)).toHaveCount(0);

  // Submitting empty form focuses first invalid field and shows distinct error
  await page.getByRole("button", { name: /Start listing/i }).click();
  await expect(nameInput).toBeFocused();
  await expect(
    page.getByText("Please enter your property name (at least 2 characters)."),
  ).toBeVisible();

  // Typing a valid value clears the field error immediately without needing blur
  await nameInput.fill("The Sunrise Hotel");
  await expect(
    page.getByText("Please enter your property name (at least 2 characters)."),
  ).toHaveCount(0);

  await typeSelect.selectOption("hotel");

  // Failed submit shows only form alert, NOT LoadListingsError
  await page.getByRole("button", { name: /Start listing/i }).click();
  await expect(page.getByText("Temporary server issue.")).toBeVisible();
  await expect(page.getByText(/We couldn't load your listings/i)).toHaveCount(0);
});

test("returning partner sees draft progress and can toggle Add another property", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockOnboardingApi(page, [
    {
      id: "draft-1",
      name: "Lakeview Palace",
      status: "draft",
      approvalStatus: "not_submitted",
      address: { city: "Udaipur", state: "Rajasthan" },
      updatedAt: new Date(Date.now() - 45 * 60_000).toISOString(),
      onboarding: { currentStep: 6, completedSteps: [1, 2, 3, 5] },
    },
  ]);

  await page.goto("/partner/onboarding");
  await expect(
    page.getByRole("heading", { name: "Continue your listing" }),
  ).toBeVisible();
  await expect(page.getByText("Draft · 4 of 5 complete")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lakeview Palace" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Continue to Photos/i }),
  ).toBeVisible();
  await expect(page.getByText(/Next step:/i)).toBeVisible();

  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasOverflow).toBe(false);

  // Expand new property form and cancel back
  await page.getByRole("button", { name: /Add another property/i }).click();
  await expect(
    page.getByRole("heading", { name: "Add another property" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Cancel adding new property/i }).click();
  await expect(
    page.getByRole("heading", { name: "Add another property" }),
  ).toHaveCount(0);
});

test("submitting new property advances directly to step 2 (Location)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  let postedBody: Record<string, unknown> | null = null;
  await mockOnboardingApi(page, [], (body) => {
    postedBody = body;
    return { status: 201, json: { propertyId: "draft-new-1" } };
  });

  await page.goto("/partner/onboarding");
  await page.getByLabel(/Property name/i).fill("Sunrise Heritage Hotel");
  await page.getByLabel(/Property type/i).selectOption("hotel");
  await page.getByRole("button", { name: /Start listing/i }).click();

  await expect(page).toHaveURL(/propertyId=draft-new-1/);
  expect(postedBody).toMatchObject({
    startDraft: true,
    name: "Sunrise Heritage Hotel",
    propertyType: "hotel",
  });
  await expect(page.getByText(/Step 2 — Location/i)).toBeVisible();
});

for (const width of [320, 390, 768, 1366] as const) {
  test(`first activation launchpad renders cleanly with zero overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/partner/dashboard") {
        await route.fulfill({
          json: {
            user: { uid: "owner", fullName: "Abhishek" },
            businessName: "Grand Venice",
            currency: "INR",
            properties: [
              {
                id: "prop-1",
                name: "Grand Venice",
                status: "active",
                approvalStatus: "approved",
                isBookable: false,
                timezone: "Asia/Kolkata",
              },
            ],
          },
        });
        return;
      }
      if (url.pathname === "/api/partner/properties/prop-1") {
        await route.fulfill({
          json: {
            property: {
              id: "prop-1",
              name: "Grand Venice",
              propertyType: "hotel",
              description: "Comfortable stay in the city center.",
              address: { city: "Jaipur", state: "Rajasthan" },
              amenityIds: ["Wi-Fi", "Air conditioning"],
              cancellationPolicyIds: ["pol-1"],
              checkInTime: "14:00",
              checkOutTime: "11:00",
              coverMediaId: null,
              status: "active",
              approvalStatus: "approved",
            },
            roomTypes: [
              { id: "room-1", name: "Standard", inventory: 5, status: "active" },
            ],
            ratePlans: [
              {
                id: "rate-1",
                roomTypeId: "room-1",
                name: "Standard Nightly",
                status: "active",
                basePricePaise: 240000,
                cancellationPolicyId: "pol-1",
                bookingMode: "overnight",
                pricingModel: "nightly",
              },
            ],
            policies: [{ id: "pol-1", name: "Flexible" }],
            media: [
              {
                id: "media-cover-1",
                kind: "property_image",
                category: "exterior",
                fileName: "exterior.jpg",
                altText: "Grand Venice exterior",
                moderationStatus: "pending",
                isCover: true,
                imageUrl: null,
              },
            ],
            documents: [],
          },
        });
        return;
      }
      if (url.pathname === "/api/partner/properties/prop-1/media/preview-urls") {
        await route.fulfill({
          json: {
            previews: [
              {
                id: "media-cover-1",
                url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'%3E%3C/svg%3E",
              },
            ],
          },
        });
        return;
      }
      if (url.pathname === "/api/partner/properties/prop-1/pms") {
        if (route.request().method() === "POST") {
          await route.fulfill({
            json: {
              propertyId: "prop-1",
              propertyName: "Grand Venice",
              state: "not_activated",
              role: "owner",
              permissions: ["listing.manage", "rooms.manage"],
              activated: false,
              reason: null,
              items: [],
              openingData: "none",
              teamReviewed: false,
              adminDisabled: false,
              marketplace: {
                bookable: true,
                ownerPaused: false,
                reason: "Guests can book publicly.",
                firstActivationPending: false,
                approvalStatus: "approved",
                canActivate: false,
                checks: [],
              },
            },
          });
          return;
        }
        await route.fulfill({
          json: {
            propertyId: "prop-1",
            propertyName: "Grand Venice",
            state: "not_activated",
            role: "owner",
            permissions: ["listing.manage", "rooms.manage"],
            activated: false,
            reason: null,
            items: [],
            openingData: "none",
            teamReviewed: false,
            adminDisabled: false,
            marketplace: {
              bookable: false,
              ownerPaused: false,
              reason: "Activation required",
              firstActivationPending: true,
              approvalStatus: "approved",
              canActivate: true,
              checks: [
                { id: "rooms", href: "/partner/rooms", permission: "rooms.manage", label: "Active rooms with sellable capacity", complete: true },
                { id: "rates", href: "/partner/rooms", permission: "rates.manage", label: "An active rate and cancellation policy for every room", complete: true },
                { id: "contact", href: "/partner/listing", permission: "listing.manage", label: "Guest-facing phone or email", complete: true },
                { id: "details", href: "/partner/listing", permission: "listing.manage", label: "Hotel details and check-in times", complete: true },
                { id: "photo:min", href: "/partner/listing", permission: "listing.manage", label: "At least 6 photos", complete: true, reviewStatus: "approved" },
              ],
            },
          },
        });
        return;
      }
      await route.fulfill({ json: { notifications: [], unreadCount: 0 } });
    });

    await page.goto("/partner/dashboard?propertyId=prop-1");
    await expect(
      page.getByRole("heading", { name: "Your hotel is ready to go live" }),
    ).toBeVisible();
    await expect(page.getByText("Guest listing preview")).toBeVisible();
    await expect(page.locator('img[alt="Grand Venice"]')).toHaveAttribute(
      "src",
      /^data:image\/svg\+xml/,
    );
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "6");
    await expect(page.getByRole("button", { name: /Activate bookings/i }).first()).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);
  });
}

test("verification contact details are required and saved for onboarding", async ({ page }) => {
  await mockOnboardingApi(page);
  let saved: Record<string, unknown> | undefined;
  await page.route("**/api/partner/properties/draft-new-1", async (route) => {
    if (route.request().method() === "PATCH") {
      saved = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill({ json: {
      property: { id: "draft-new-1", name: "Sunrise Hotel", description: "A comfortable property near the city centre.", propertyType: "hotel", address: { city: "Jaipur" }, checkInTime: "14:00", checkOutTime: "11:00", floors: 1, totalPhysicalRooms: 5, onboarding: { currentStep: 3, completedSteps: [1, 2] } },
      roomTypes: [], ratePlans: [], policies: [], media: [], documents: [],
    } });
  });
  await page.goto("/partner/onboarding?propertyId=draft-new-1&step=3");
  const phone = page.getByRole("region", { name: "Verification contact details" }).getByLabel(/Phone number/i);
  const email = page.getByRole("region", { name: "Verification contact details" }).getByLabel(/Email address/i);
  await expect(phone).toBeVisible();
  await expect(email).toBeVisible();
  await page.getByRole("button", { name: /Save and continue/i }).click();
  await expect(page.getByRole("alert")).toContainText("10-digit phone number for verification");
  await phone.fill("9198765432");
  await page.getByRole("button", { name: /Save and continue/i }).click();
  await expect(page.getByRole("alert")).toContainText("email address for verification");
  await email.fill("abhishek@dineezy.in");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const guestContact = page.getByRole("region", { name: "Guest-facing contact details" });
  await guestContact.getByLabel(/Phone number/i).fill("6389055071");
  await guestContact.getByLabel(/Email address/i).fill("support@aurelia.com");
  await page.getByRole("button", { name: /Save and continue/i }).click();
  await expect(page).toHaveURL(/step=5/);
  expect(saved).toMatchObject({ verificationPhone: "+919198765432", verificationEmail: "abhishek@dineezy.in", publicPhone: "+916389055071", publicEmail: "support@aurelia.com" });
});

test("photos can be added while earlier selections are uploading", async ({ page }) => {
  await mockOnboardingApi(page);
  const names: string[] = [];
  let releaseUploads!: () => void;
  const gate = new Promise<void>(resolve => { releaseUploads = resolve; });
  await page.route("**/api/partner/properties/draft-new-1**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/media/upload-url")) {
      const body = route.request().postDataJSON();
      names.push(body.fileName);
      await gate;
      return route.fulfill({ status: 503, json: { error: "Try again" } });
    }
    return route.fulfill({ json: {
      property: { id: "draft-new-1", name: "Sunrise Hotel", onboarding: { currentStep: 6, completedSteps: [1, 2, 3, 5] } },
      roomTypes: [], ratePlans: [], policies: [], media: [], documents: [],
    } });
  });
  await page.goto("/partner/onboarding?propertyId=draft-new-1&step=6");
  const input = page.locator('input[type="file"][multiple]');
  const photo = (name: string) => ({ name, mimeType: "image/png", buffer: Buffer.from("image") });
  await input.setInputFiles([photo("one.png"), photo("two.png")]);
  await expect.poll(() => names.length).toBe(2);
  await expect(page.getByRole("button", { name: "Add more photos" })).toBeEnabled();
  await input.setInputFiles(photo("three.png"));
  await expect.poll(() => names.length).toBe(3);
  releaseUploads();
  await expect(page.getByText("Try again")).toHaveCount(3);
});

test("resumed photo step preserves photos and lets the owner change the cover", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockOnboardingApi(page);
  let cover = "one";
  let coverRequest: { method: string; body: unknown } | undefined;
  let rejectFirstCoverRequest = true;
  let media = ["one", "two", "three"].map(id => ({ id, kind: "property_image", category: "additional", moderationStatus: "pending", imageUrl: "/photo.jpg" }));
  await page.route("**/api/partner/properties/draft-new-1**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/media/two") && route.request().method() === "PATCH") {
      coverRequest = { method: route.request().method(), body: route.request().postDataJSON() };
      if (rejectFirstCoverRequest) {
        rejectFirstCoverRequest = false;
        return route.fulfill({ status: 405, body: "" });
      }
      cover = "two";
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname.endsWith("/media/three") && route.request().method() === "DELETE") {
      media = media.filter(photo => photo.id !== "three");
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: {
      property: { id: "draft-new-1", name: "Sunrise Hotel", coverMediaId: cover, onboarding: { currentStep: 6, completedSteps: [1, 2, 3, 4, 5] } },
      roomTypes: [], ratePlans: [], policies: [], media, documents: [],
    } });
  });
  await page.goto("/partner/onboarding?propertyId=draft-new-1&step=6");
  await expect(page.getByText("Step 5 of 5").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Listing setup steps" }).locator("ol li")).toHaveCount(5);
  await expect(page.getByText("4 steps complete").first()).toBeVisible();
  await expect(page.getByText("At least 3 photos uploaded")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue to verification" })).toBeEnabled();
  const photos = page.locator("article");
  await photos.nth(1).getByRole("button", { name: "Choose as main photo" }).click();
  await expect(page.getByRole("alert")).toContainText("Could not update your main photo");
  await expect(photos.nth(0).getByText("Main photo selected")).toBeVisible();
  await photos.nth(1).getByRole("button", { name: "Choose as main photo" }).click();
  await expect(photos.nth(1).getByText("Main photo selected")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(coverRequest).toEqual({ method: "PATCH", body: { makeCover: true } });
  await expect(photos.nth(0).getByRole("button", { name: "Choose as main photo" })).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await photos.nth(2).getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByText("Complete the photo checklist to continue")).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("verification documents are optional and can be skipped", async ({ page }) => {
  await mockOnboardingApi(page);
  let currentStep = 7;
  await page.route("**/api/partner/properties/draft-new-1**", async route => {
    if (new URL(route.request().url()).pathname.endsWith("/steps")) {
      currentStep = 8;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: {
      property: { id: "draft-new-1", name: "Sunrise Hotel", onboarding: { currentStep, completedSteps: [1, 2, 3, 5, 6] } },
      roomTypes: [], ratePlans: [], policies: [], media: [], documents: [],
    } });
  });
  await page.goto("/partner/onboarding?propertyId=draft-new-1&step=7");
  await expect(page.getByRole("heading", { name: "Verification documents" })).toBeVisible();
  await expect(page.getByText("Optional", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue to review" }).click();
  await expect(page).toHaveURL(/step=8/);
  await expect(page.getByRole("heading", { name: "Continue to your dashboard" })).toBeVisible();
});

test("owners can confirm or cancel discarding an unsubmitted draft", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockOnboardingApi(page, [
    { id: "draft-1", name: "Mistaken listing", role: "owner", status: "draft", approvalStatus: "not_submitted" },
    { id: "live-1", name: "Live hotel", role: "owner", status: "active", approvalStatus: "approved" },
  ]);
  let requests = 0;
  await page.route("**/api/partner/properties/draft-1/discard", async route => { requests++; await route.fulfill({ json: { ok: true } }); });
  await page.goto("/partner/onboarding");
  await page.getByRole("button", { name: "Discard draft" }).click();
  const dialog = page.getByRole("dialog", { name: "Discard this draft?" });
  await expect(dialog).toContainText("Mistaken listing");
  await dialog.getByRole("button", { name: "Keep draft" }).click();
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "Discard draft" }).click();
  await dialog.getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByText("Mistaken listing")).toHaveCount(0);
  await expect(page.getByText("Live hotel")).toBeVisible();
  expect(requests).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});
