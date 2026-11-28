import { reservationHandler } from "@/lib/partner/reservations/handler";
import { readPayouts } from "@/lib/payouts/service";
import {
  accountantCsvResponse,
  settlementResponse,
  settlementStatement,
} from "@/lib/payouts/statement";

export const GET = reservationHandler(
  "/api/partner/properties/[propertyId]/payouts/[payoutId]/statement",
  false,
  async (
    request: Request,
    context: { params: Promise<{ propertyId: string; payoutId: string }> },
    uid,
  ) => {
    const p = await context.params;
    const view = await readPayouts(uid, p.propertyId, true, p.payoutId);
    if (new URL(request.url).searchParams.get("format") === "csv") return accountantCsvResponse(view.payouts[0]);
    return settlementResponse(settlementStatement(view.payouts[0]));
  },
);
