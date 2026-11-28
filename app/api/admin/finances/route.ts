import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { readAdminFinancesHome } from "@/lib/admin-finances/service";

export const GET = withApiHandler(
  async (request: Request) => {
    const sp = new URL(request.url).searchParams;
    const limitParam = sp.get("limit");
    return Response.json(
      await readAdminFinancesHome(actorFromRequest().uid, {
        q: sp.get("q"),
        filter: sp.get("filter"),
        sort: sp.get("sort"),
        cursor: sp.get("cursor"),
        limit: limitParam ? Number(limitParam) : undefined,
      }),
    );
  },
  {
    route: "/api/admin/finances",
    auth: "strict",
    requireAuth: true,
    cache: "private",
  },
);
