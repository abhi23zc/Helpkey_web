import type { Firestore } from "firebase-admin/firestore";
import { policySchema, resolvePolicy, sellerTaxIdentitySchema, type Policy } from "./domain";

export function financeContext(property: FirebaseFirestore.DocumentData | undefined, local: Policy, invoice: unknown) {
  const saved = invoice && typeof invoice === "object" && "accountantConfirmed" in invoice &&
    invoice.accountantConfirmed === true && "legalName" in invoice && "registration" in invoice && "gstin" in invoice
    ? sellerTaxIdentitySchema.safeParse({ legalName: invoice.legalName, registration: invoice.registration, gstin: invoice.gstin })
    : null;
  return {
    approvedPartner: property?.approvalStatus === "approved" && property.status === "active" &&
      Boolean(property.ownerId || property.partnerId),
    seller: local.sellerTaxIdentity ?? saved?.data ?? null,
  };
}

export async function resolveStoredFinance(
  db: Firestore,
  propertyId: string,
  property: FirebaseFirestore.DocumentData | undefined,
  global: FirebaseFirestore.DocumentSnapshot,
  hotel: FirebaseFirestore.DocumentSnapshot,
  tx?: FirebaseFirestore.Transaction,
) {
  const defaults = policySchema.parse(global.data()?.settings ?? {});
  const local = policySchema.parse(hotel.data()?.settings ?? {});
  let invoice: unknown;
  if (defaults.globalGstEnabled && local.hotelGstEnabled === undefined && !local.sellerTaxIdentity) {
    const invoiceRef = db.collection("properties").doc(propertyId).collection("invoiceConfiguration").doc("current");
    invoice = (await (tx ? tx.get(invoiceRef) : invoiceRef.get())).get("settings");
  }
  const context = financeContext(property, local, invoice);
  return {
    ...resolvePolicy(defaults, local, context),
    defaults,
    local,
    context,
  };
}

