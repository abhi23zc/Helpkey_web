import type { Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { ApiException } from "../api/errors";
import { hash } from "../accounting/domain";
import { policySchema } from "../finance-settings/domain";
import { financeContext } from "../finance-settings/property-policy";
import { settingsSchema } from "../partner/invoices/domain";
import {
  businessComplete,
  commercialTerms,
  type Business,
  type MaskedBank,
} from "./domain";

export const bankCollection = "hotelPrivateBanksV1";
export const reviewCollection = "hotelPayoutReadinessV1";

export const invoiceIdentitySchema = z
  .object({
    legalName: settingsSchema.shape.legalName,
    address: settingsSchema.shape.address,
    contact: settingsSchema.shape.contact,
    state: settingsSchema.shape.state,
    stateCode: settingsSchema.shape.stateCode,
    registration: settingsSchema.shape.registration,
    gstin: settingsSchema.shape.gstin,
  })
  .strict();

/** Pure Firestore snapshot reader without `server-only`, usable by workers and services. */
export async function readinessSnapshotFromDb(
  db: Firestore,
  tx: FirebaseFirestore.Transaction,
  propertyId: string,
) {
  const property = await tx.get(db.collection("properties").doc(propertyId));
  if (!property.exists) throw new ApiException("NOT_FOUND", 404);
  const ownerId = String(
    property.get("ownerId") || property.get("partnerId") || "",
  );
  const [profile, invoice, bank, reviews, global, local] = await Promise.all([
    ownerId
      ? tx.get(db.collection("partnerProfiles").doc(ownerId))
      : Promise.resolve(null),
    tx.get(property.ref.collection("invoiceConfiguration").doc("current")),
    tx.get(db.collection(bankCollection).doc(propertyId)),
    tx.get(db.collection(reviewCollection).doc(propertyId)),
    tx.get(db.collection("hotelFinanceSettingsV1").doc("global")),
    tx.get(db.collection("hotelFinanceSettingsV1").doc(`hotel_${propertyId}`)),
  ]);
  const i = invoice.get("settings"),
    b = profile?.data() ?? {};
  const business: Business = i
    ? {
        source: "invoice",
        country: i.country ?? null,
        businessName: i.legalName ?? "",
        address: i.address ?? "",
        contact: i.contact ?? "",
        registration: i.registration ?? null,
        gstin: i.gstin ?? null,
        pan: null,
        state: i.state ?? null,
        stateCode: i.stateCode ?? null,
      }
    : {
        source: "profile",
        country: b.businessAddress?.countryCode ?? null,
        businessName: b.businessName ?? "",
        address: b.businessAddress ?? null,
        contact: [b.businessEmail, b.businessPhone].filter(Boolean).join(" · "),
        gstin: b.gstin ?? null,
        pan: b.pan ?? null,
        registration: null,
        state: null,
        stateCode: null,
      };
  const bankVersion = hash([propertyId, ownerId, bank.get("version") ?? 0]);
  const masked: MaskedBank | null =
    bank.get("ownerId") === ownerId && bank.exists
      ? {
          holderName: bank.get("holderName"),
          maskedAccount: bank.get("maskedAccount"),
          ifsc: bank.get("ifsc"),
          bankName: bank.get("bankName"),
          version: bankVersion,
        }
      : null;
  const localPolicy = policySchema.parse(local.get("settings") ?? {});
  const commercial = commercialTerms(
    policySchema.parse(global.get("settings") ?? {}),
    localPolicy,
    financeContext(property.data(), localPolicy, i),
  );
  const fingerprints = {
    business: hash([ownerId, business]),
    bank: bankVersion,
    commercial: hash([ownerId, commercial.fingerprintInput]),
  };
  const complete = {
    business:
      businessComplete(business) &&
      (!i ||
        invoiceIdentitySchema.safeParse(
          Object.fromEntries(
            Object.keys(invoiceIdentitySchema.shape).map((k) => [k, i[k]]),
          ),
        ).success),
    bank: !!masked,
    commercial: commercial.complete,
  };
  const reviewData = reviews.data() ?? {};
  const reviewed = {
    business: reviewData.business?.fingerprint === fingerprints.business,
    bank: !!masked && reviewData.bank?.fingerprint === fingerprints.bank,
    commercial: reviewData.commercial?.fingerprint === fingerprints.commercial,
  };
  const version = hash([fingerprints, reviewData]);
  return {
    ownerId,
    property,
    profile,
    invoice,
    bank,
    reviews,
    business,
    masked,
    commercial,
    fingerprints,
    complete,
    reviewed,
    version,
    bankVersion,
  };
}
