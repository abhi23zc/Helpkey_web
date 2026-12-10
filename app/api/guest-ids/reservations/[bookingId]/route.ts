import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { reservationGuestIds } from "@/lib/guest-ids/service";

const route = "/api/guest-ids/reservations/[bookingId]";
type Context = { params: Promise<{ bookingId: string }> };
export const GET = withApiHandler<Context>(async (request, context) => {
  const { uid } = actorFromRequest();
  const { bookingId } = await context.params;
  const params = new URL(request.url).searchParams;
  const side = params.get("side");
  await enforceRateLimit({ bucket: "guest-id-read", identifier: uid, limit: 120, windowSeconds: 60, failClosed: true });
  return reservationGuestIds(uid, bookingId, params.get("audience") === "admin" ? "admin" : "partner",
    side === "front" || side === "back" ? side : undefined, Number(params.get("index") ?? -1));
}, { route, auth: "strict", requireAuth: true });
