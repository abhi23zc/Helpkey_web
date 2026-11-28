import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { listAdminFinanceQueue } from "@/lib/admin-finances/service";

export const GET = withApiHandler(
  async (request: Request) => {
    const sp = new URL(request.url).searchParams;
    const limitParam = sp.get("limit");
    return Response.json(
      await listAdminFinanceQueue(actorFromRequest().uid, {
        propertyId: sp.get("propertyId"),
        category: sp.get("category"),
        recordId: sp.get("recordId"),
        cursor: sp.get("cursor"),
        limit: limitParam ? Number(limitParam) : undefined,
      }),
    );
  },
  {
    route: "/api/admin/finances/queue",
    auth: "strict",
    requireAuth: true,
    cache: "private",
  },
);
