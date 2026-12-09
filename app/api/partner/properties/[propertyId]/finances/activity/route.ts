import { reservationHandler } from "@/lib/partner/reservations/handler";
import { listOwnerFinanceActivity, readOwnerPaymentSummary } from "@/lib/finances/service";

export const GET = reservationHandler(
  "/api/partner/properties/[propertyId]/finances/activity",
  false,
  async (
    request: Request,
    context: { params: Promise<{ propertyId: string }> },
    uid,
  ) => {
    const { propertyId } = await context.params;
    const query = Object.fromEntries(new URL(request.url).searchParams.entries());
    if (query.summary === "true") return Response.json(await readOwnerPaymentSummary(uid, propertyId, query.from, query.to));
    return Response.json(await listOwnerFinanceActivity(uid, propertyId, query));
  },
);
