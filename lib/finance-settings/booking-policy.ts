import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { taxRuleSchema } from "./taxes";
import { policySchema, resolvePolicy } from "./domain";

/** Read through the caller's transaction for authoritative booking/settings serialization. */
export async function bookingFinancePolicy(propertyId: string, tx?: FirebaseFirestore.Transaction) {
  const refs = ["global", `hotel_${propertyId}`].map(id => adminDb.collection("hotelFinanceSettingsV1").doc(id));
  const [global, hotel] = await Promise.all(refs.map(ref => tx ? tx.get(ref) : ref.get()));
  const previousGst = taxRuleSchema.safeParse(hotel.data()?.gstPreviousRule);
  return {
    previousGst: previousGst.success ? previousGst.data : null,
    ...resolvePolicy(policySchema.parse(global.data()?.settings ?? {}), policySchema.parse(hotel.data()?.settings ?? {})),
    globalRevision: global.data()?.revision ?? 0, hotelRevision: hotel.data()?.revision ?? 0,
  };
}
