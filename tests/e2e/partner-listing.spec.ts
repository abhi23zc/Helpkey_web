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
