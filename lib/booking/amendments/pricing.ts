import { priceRoomTax, type TaxSnapshot } from "@/lib/finance-settings/booking-tax";
import "server-only";
import { evaluateStay, type StayRequest } from "../domain";
import { withDatePrices } from "../date-prices";
import type { RecordData } from "@/lib/partner/dashboard/domain";
/** Shared staff/customer rate validation; caller-specific permissions and publication checks stay outside. */
export function amendmentRateAvailable(
  b: RecordData,
  property: RecordData,
  room: RecordData,
  rate: RecordData,
  roomTypeId: string,
) {
  return (
    property.inventoryEngine === "interval_v1" &&
    room.propertyId === b.propertyId &&
    room.status === "active" &&
    rate.propertyId === b.propertyId &&
    rate.roomTypeId === roomTypeId &&
    rate.status === "active" &&
    (property.currency ?? "INR") === b.currency
  );
}
export async function priceAmendment(
  tx: FirebaseFirestore.Transaction,
  propertyId: string,
  ratePlanId: string,
  input: StayRequest,
  property: RecordData,
  room: RecordData,
  rate: RecordData,
  booking?: RecordData,
) {
  const datedRate = await withDatePrices(propertyId, ratePlanId, rate, input, tx);
  const stay = evaluateStay(input, property, room, { ...datedRate, taxBasisPoints: 0 });
  const original = (booking?.quoteSnapshot?.roomTaxSnapshot ?? booking?.roomTaxSnapshot) as TaxSnapshot | null | undefined;
  if (!original) return priceRoomTax(stay, datedRate, null, { legacyTaxBasisPoints: booking?.taxBasisPoints ?? booking?.quoteSnapshot?.taxBasisPoints });
  const sameRate = booking?.ratePlan?.id === ratePlanId;
  const facts = (booking?.roomTaxSnapshot as TaxSnapshot | undefined)?.lines[0]?.facts ?? original.lines[0]?.facts;
  return priceRoomTax(stay, datedRate, original.rule, {
    historicalRule: true,
    supplyAt: original.rule.amendmentDateBasis === "original_supply" ? original.supplyAt : stay.startAt,
    classification: sameRate && facts ? { categoryId: facts.categoryId, priceTreatment: facts.priceTreatment } : undefined,
  });
}
