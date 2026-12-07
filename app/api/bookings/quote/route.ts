import { CLIENT_HEADER, MOBILE_CLIENT } from "@/lib/api/csrf";
import { bookingFailure } from "@/lib/booking/api-error";
import { withApiHandler } from "@/lib/api/handler";
import { bookingError, bookingInput, quoteWithTiming, publicBookingQuote } from "@/lib/bookings";
import { enforceRateLimit } from "@/lib/api/rate-limit";
import { clientIp, privateFingerprint } from "@/lib/api/request";
import { apiContext } from "@/lib/api/context";
import { ApiException } from "@/lib/api/errors";
const rawPOST = async function POST(request: Request) { try { const actor = apiContext.actor(); await Promise.all([enforceRateLimit({ bucket: "quote-ip", identifier: privateFingerprint(clientIp(request)), limit: 60, windowSeconds: 60 }), ...(actor ? [enforceRateLimit({ bucket: "quote-user", identifier: actor.uid, limit: 60, windowSeconds: 60 })] : [])]); const result = await quoteWithTiming(bookingInput.parse(await request.json())); if (request.headers.get(CLIENT_HEADER) === MOBILE_CLIENT && result.quote.cancellationPolicy && "version" in result.quote.cancellationPolicy) throw new ApiException("TIERED_POLICY_WEB_REQUIRED", 409, "Review this rate’s cancellation tiers and book on the Helpkey website."); return Response.json({ quote: publicBookingQuote(result.quote), recoveryVersion: 1 }, { headers: { "Server-Timing": `property;dur=${result.timing.property}, room_rate;dur=${result.timing.roomRate}, inventory;dur=${result.timing.inventory}, policy;dur=${result.timing.policy}, total;dur=${result.timing.total}` } }); } catch (error) { if (error instanceof ApiException) throw error; return Response.json(bookingFailure(error, bookingError(error)), { status: 422 }); } }

export const POST = withApiHandler(rawPOST, { route: "/api/bookings/quote", auth: "read", requireAuth: false, cache: "private" });
