import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { guestIdReference, guestIdSideLimit } from "@/lib/guest-ids/contracts";
import { listSavedGuestIds, removeSavedGuestId, uploadGuestId } from "@/lib/guest-ids/service";

const route = "/api/guest-ids";
export const GET = withApiHandler(async () => Response.json({ guests: await listSavedGuestIds(actorFromRequest().uid) }), { route, auth: "read", requireAuth: true });
export const POST = withApiHandler(async request => {
  const { uid } = actorFromRequest();
  await enforceRateLimit({ bucket: "guest-id-upload", identifier: uid, limit: 30, windowSeconds: 3600, failClosed: true });
  return Response.json(await uploadGuestId(uid, await request.formData()), { status: 201 });
}, { route, auth: "strict", requireAuth: true, bodyLimitBytes: guestIdSideLimit * 2 + 65536 });
export const DELETE = withApiHandler(async request => {
  const { id } = await request.json();
  await removeSavedGuestId(actorFromRequest().uid, guestIdReference.parse(id));
  return new Response(null, { status: 204 });
}, { route, auth: "strict", requireAuth: true });
