import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { listAdminHotelActivity } from "@/lib/admin-finances/service";

export const GET = withApiHandler(
  async (
    request: Request,
    context: { params: Promise<{ propertyId: string }> },
  ) => {
    const { propertyId } = await context.params;
    const sp = new URL(request.url).searchParams;
    const limitParam = sp.get("limit");
    return Response.json(
      await listAdminHotelActivity(actorFromRequest().uid, propertyId, {
        q: sp.get("q"),
        typeGroup: sp.get("typeGroup"),
        from: sp.get("from"),
        to: sp.get("to"),
        activityId: sp.get("activityId"),
        cursor: sp.get("cursor"),
        limit: limitParam ? Number(limitParam) : undefined,
      }),
    );
  },
  {
    route: "/api/admin/finances/properties/[propertyId]/activity",
    auth: "strict",
    requireAuth: true,
    cache: "private",
  },
);
