import { test, expect, type Page } from "@playwright/test";

const pendingPhoto = {
  id: "photo-one",
  kind: "property_image",
  category: "exterior",
  roomTypeId: null,
  fileName: "entrance.jpg",
  altText: "Exterior entrance",
  moderationStatus: "pending",
  isCover: true,
  imageUrl: null,
};

async function fixture(page: Page) {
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
            approvalStatus: "approved",
            isBookable: true,
            timezone: "Asia/Kolkata",
          },
        ],
      };
    else if (url.pathname === "/api/notifications")
      body = { notifications: [], unreadCount: 0 };
    else if (url.pathname === "/api/partner/properties/hotel-one/pms")
      body = { marketplace: {} };
    else if (url.pathname === "/api/partner/properties/hotel-one")
      body = {
        property: {
          id: "hotel-one",
          name: "First Hotel",
          slug: "first-hotel",
          propertyType: "hotel",
          description: "Test hotel",
          timezone: "Asia/Kolkata",
          checkInTime: "14:00",
          checkOutTime: "11:00",
          publicPhone: "+919876543210",
          publicEmail: "guest@example.com",
          inventoryEngine: "interval_v1",
          bookingModes: ["overnight"],
          status: "active",
          approvalStatus: "approved",
          rejectionReason: null,
          currency: "INR",
          amenityIds: [],
          cancellationPolicyIds: [],
          mediaIds: [],
          coverMediaId: pendingPhoto.id,
          ratingAverage: 0,
          ratingCount: 0,
          submittedAt: null,
          updatedAt: null,
        },
        roomTypes: [],
        ratePlans: [],
        policies: [],
        media: [pendingPhoto],
        documents: [],
      };
    else if (
      url.pathname ===
      "/api/partner/properties/hotel-one/media/preview-urls"
    )
      body = {
        previews: [{ id: pendingPhoto.id, url: "/preview-photo-one.jpg" }],
      };
    else body = {};
    await route.fulfill({ json: body });
  });
}

test("listing photos show private previews before publication", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/preview-photo-one.jpg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }),
  );
  await page.goto("/partner/listing?propertyId=hotel-one&section=photos");
  await expect(page.locator('img[alt="Exterior entrance"]')).toHaveAttribute(
    "src",
    "/preview-photo-one.jpg",
  );
});

test("owners can delete an unused cancellation policy and see why an assigned one cannot be deleted", async ({ page }) => {
  await fixture(page);
  let deleted = false;
  await page.route("**/api/partner/properties/hotel-one**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/pms")) return route.fulfill({ json: { marketplace: {} } });
    if (path.endsWith("/cancellation-policies/unused") && route.request().method() === "DELETE") {
      deleted = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (path.endsWith("/cancellation-policies")) return route.fulfill({ json: { templates: [] } });
    return route.fulfill({ json: {
      property: { id: "hotel-one", name: "First Hotel", cancellationPolicyIds: ["unused", "assigned"], amenityIds: [], bookingModes: ["overnight"] },
      roomTypes: [], ratePlans: [{ id: "rate", name: "Standard rate", cancellationPolicyId: "assigned", status: "active" }],
      policies: [{ id: "unused", name: "Unused policy" }, { id: "assigned", name: "Assigned policy" }], media: [], documents: [], amenityOptions: [],
    } });
  });
  await page.goto("/partner/listing?propertyId=hotel-one&section=policies");
  await page.getByRole("button", { name: /Cancellation Policies/ }).click();
  await expect(page.getByText("In use by a rate plan.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete Assigned policy" })).toHaveCount(0);
  await page.getByRole("button", { name: "Delete Unused policy" }).click();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByText("Unused policy", { exact: true })).toHaveCount(0);
  expect(deleted).toBe(true);
});

test("preliminary listing can be submitted after the dashboard checklist is complete", async ({ page }) => {
  await fixture(page);
  let stage = "preliminary";
  let submissions = 0;
  await page.route("**/api/partner/properties/hotel-one**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/pms")) return route.fulfill({ json: { marketplace: {} } });
    if (path.endsWith("/submit")) {
      submissions++;
      stage = "final";
      return route.fulfill({ json: { ok: true } });
    }
    if (path.endsWith("/preview-urls")) return route.fulfill({ json: { previews: [] } });
    const media = ["exterior", "room", "bathroom", "additional", "additional", "additional"].map((category, i) => ({ id: `p${i}`, kind: "property_image", category, roomTypeId: category === "room" || category === "bathroom" ? "r1" : null, moderationStatus: "pending", imageUrl: "/photo.jpg" }));
    return route.fulfill({ json: {
      property: { id: "hotel-one", name: "First Hotel", description: "A comfortable hotel near the city centre.", propertyType: "hotel", address: { city: "Jaipur", countryCode: "IN" }, googlePlaceId: "place", checkInTime: "14:00", checkOutTime: "11:00", publicPhone: "+919876543210", publicEmail: "guest@example.com", amenityIds: ["wifi"], roomAmenityIds: [], cancellationPolicyIds: ["policy"], coverMediaId: "p0", bookingModes: ["overnight"], status: "pending_review", approvalStatus: "pending", reviewStage: stage },
      roomTypes: [{ id: "r1", name: "Room", status: "active" }],
      ratePlans: [],
      policies: [{ id: "policy", name: "Standard" }], media, documents: [], amenityOptions: [],
    } });
  });
  await page.goto("/partner/listing?propertyId=hotel-one");
  const submit = page.getByRole("button", { name: "Submit for Review" }).first();
  await expect(page.getByText("Complete dashboard setup")).toBeVisible();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText("Submitted for review.", { exact: false })).toBeVisible();
  await expect(page.getByText("Under review", { exact: true }).first()).toBeVisible();
  expect(submissions).toBe(1);
});
