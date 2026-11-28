import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { listAdminHotelBookings } from "@/lib/admin-finances/service";

export const GET = withApiHandler(
  async (
    request: Request,
    context: { params: Promise<{ propertyId: string }> },
  ) => {
    const { propertyId } = await context.params;
    const sp = new URL(request.url).searchParams;
    const limitParam = sp.get("limit");
    return Response.json(
      await listAdminHotelBookings(actorFromRequest().uid, propertyId, {
        q: sp.get("q"),
        stage: sp.get("stage"),
        from: sp.get("from"),
        to: sp.get("to"),
        bookingId: sp.get("bookingId"),
        cursor: sp.get("cursor"),
        limit: limitParam ? Number(limitParam) : undefined,
      }),
    );
  },
  {
    route: "/api/admin/finances/properties/[propertyId]/bookings",
    auth: "strict",
    requireAuth: true,
    cache: "private",
  },
);
