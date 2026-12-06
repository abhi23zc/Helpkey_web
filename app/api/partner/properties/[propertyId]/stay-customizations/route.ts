import { getAuthenticatedUser } from "@/lib/auth/session";
import { withApiHandler } from "@/lib/api/handler";
import { requireRole } from "@/lib/partner/service";
import { adminDb } from "@/lib/firebase/admin";
import { offeringsFor } from "@/lib/stay/catalog";
import { saveOffering } from "@/lib/stay/service";
import { stayError } from "@/lib/stay/api";
import { bookingFinancePolicy } from "@/lib/finance-settings/booking-policy";
type Context = { params: Promise<{ propertyId: string }> };
async function get(_request: Request, { params }: Context) {
  const user = await getAuthenticatedUser();
  if (!user)
    return Response.json({ error: "Unauthenticated" }, { status: 401 });
  try {
    const { propertyId } = await params;
    await requireRole(user.uid, "partner");
    const membership = await adminDb
      .collection("propertyMemberships")
      .doc(`${propertyId}_${user.uid}`)
      .get();
    if (membership.get("status") !== "active") throw new Error("FORBIDDEN");
    const [offerings, rooms, finance] = await Promise.all([
      offeringsFor(propertyId),
      adminDb
        .collection("roomTypes")
        .where("propertyId", "==", propertyId)
        .get(),
      bookingFinancePolicy(propertyId),
    ]);
    return Response.json({
      offerings,
      adminAddOnGst: finance.effective.hotelGstEnabled ? finance.effective.taxTemplate?.categories.find(category => category.kind === "add_on") ?? null : null,
      canManage: membership.get("role") === "owner",
      rooms: rooms.docs.map((d) => ({
        id: d.id,
        name: d.get("name") ?? "Room",
      })),
    });
  } catch (e) {
    return stayError(e);
  }
}
async function save(request: Request, { params }: Context) {
  const user = await getAuthenticatedUser();
  if (!user)
    return Response.json({ error: "Unauthenticated" }, { status: 401 });
  try {
    const { propertyId } = await params;
    const id = await saveOffering(user.uid, propertyId, await request.json());
    return Response.json({ id });
  } catch (e) {
    return stayError(e);
  }
}
export const GET = withApiHandler(get, {
  route: "/api/partner/properties/[propertyId]/stay-customizations",
  auth: "strict",
  requireAuth: true,
  cache: "private",
});
export const POST = withApiHandler(save, {
  route: "/api/partner/properties/[propertyId]/stay-customizations",
  auth: "strict",
  requireAuth: true,
  cache: "private",
});
