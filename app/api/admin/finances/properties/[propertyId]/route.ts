import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { readAdminHotelOverview } from "@/lib/admin-finances/service";

export const GET = withApiHandler(
  async (
    _request: Request,
    context: { params: Promise<{ propertyId: string }> },
  ) => {
    const { propertyId } = await context.params;
    return Response.json(
      await readAdminHotelOverview(actorFromRequest().uid, propertyId),
    );
  },
  {
    route: "/api/admin/finances/properties/[propertyId]",
    auth: "strict",
    requireAuth: true,
    cache: "private",
  },
);
