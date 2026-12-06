import { z } from "zod";
import { reservationHandler } from "@/lib/partner/reservations/handler";
import { ownerSetupReviews } from "@/lib/partner/setup-reviews";

type Context = { params: Promise<{ propertyId: string }> };
const route = "/api/partner/properties/[propertyId]/setup-reviews";
const input = z.object({ kind: z.enum(["gst", "terms", "payout", "reports"]), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const GET = reservationHandler<Context>(route, false, async (_request, context, uid) => Response.json(await ownerSetupReviews(uid, (await context.params).propertyId)));
export const POST = reservationHandler<Context>(route, true, async (request, context, uid) => Response.json(await ownerSetupReviews(uid, (await context.params).propertyId, input.parse(await request.json()))));
