import { CLIENT_HEADER, MOBILE_CLIENT } from "@/lib/api/csrf";
import { bookingFailure } from "@/lib/booking/api-error";
import { withApiHandler } from "@/lib/api/handler";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { bookingError, cancelBookingForUser, CancellationPreviewChanged, previewBookingCancellation } from "@/lib/bookings";

const route = "/api/bookings/[bookingId]/cancel" as const;
const options = { route, auth: "strict", requireAuth: true, cache: "private" } as const;
type Context = { params: Promise<{ bookingId: string }> };

export const GET = withApiHandler(async (_request: Request, { params }: Context) => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  try {
    return Response.json({ preview: await previewBookingCancellation(user.uid, (await params).bookingId) });
  } catch (error) {
    return Response.json(bookingFailure(error, bookingError(error)), { status: 422 });
  }
}, options);

export const POST = withApiHandler(async (request: Request, { params }: Context) => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  try {
    const body = await request.json().catch(() => null);
    const token = typeof body?.token === "string" && /^[a-f0-9]{64}$/.test(body.token) ? body.token : undefined;
    await cancelBookingForUser(user.uid, (await params).bookingId, token, request.headers.get(CLIENT_HEADER) !== MOBILE_CLIENT);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof CancellationPreviewChanged) {
      const message = request.headers.get(CLIENT_HEADER) === MOBILE_CLIENT
        ? "Review the current refund and confirm cancellation from Trips on the Helpkey website."
        : "Review the current cancellation amounts and confirm again.";
      return Response.json({ code: error.message, error: message, preview: error.preview }, { status: 409 });
    }
    return Response.json(bookingFailure(error, bookingError(error)), { status: 422 });
  }
}, options);
