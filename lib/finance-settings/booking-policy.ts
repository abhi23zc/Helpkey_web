import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { taxRuleSchema } from "./taxes";
import { resolveStoredFinance } from "./property-policy";

/** Read through the caller's transaction for authoritative booking/settings serialization. */
export async function bookingFinancePolicy(propertyId: string, tx?: FirebaseFirestore.Transaction, property?: FirebaseFirestore.DocumentData) {
  const refs = ["global", `hotel_${propertyId}`].map(id => adminDb.collection("hotelFinanceSettingsV1").doc(id));
  const [global, hotel] = await Promise.all(refs.map(ref => tx ? tx.get(ref) : ref.get()));
  if (!property) {
    const ref = adminDb.collection("properties").doc(propertyId);
    property = (await (tx ? tx.get(ref) : ref.get())).data();
  }
  const previousGst = taxRuleSchema.safeParse(hotel.data()?.gstPreviousRule);
  return {
    previousGst: previousGst.success ? previousGst.data : null,
    ...await resolveStoredFinance(adminDb, propertyId, property, global, hotel, tx),
    globalRevision: global.data()?.revision ?? 0, hotelRevision: hotel.data()?.revision ?? 0,
  };
}
