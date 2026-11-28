import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { listAdminFinanceHotels } from "@/lib/admin-finances/service";

export const GET = withApiHandler(async (request: Request) => {
  const params = new URL(request.url).searchParams;
  return Response.json(await listAdminFinanceHotels(actorFromRequest().uid, {
    q: params.get("q"), cursor: params.get("cursor"),
  }));
}, { route: "/api/admin/finances/hotels", auth: "strict", requireAuth: true, cache: "private" });
