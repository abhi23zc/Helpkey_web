import { cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { offeringSchema, offeringCategory } from "../lib/stay/contracts";
import { offeringTemplates } from "../lib/stay/templates";

const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");
initializeApp(clientEmail && privateKey ? { credential: cert({ projectId, clientEmail, privateKey }) } : { projectId });
const db = getFirestore();
const propertyId = "hELP0SUCT4hxgLXxEcAY";
const templates = db.collection("stayOfferingTemplates");
const source = db.collection("properties").doc(propertyId);
const initMarker = db.collection("systemSettings").doc("stayOfferingTemplatesInitialization");
const importMarker = db.collection("systemSettings").doc(`stayTemplateImport_${propertyId}`);

async function main() {
  const result = await db.runTransaction(async tx => {
    const [initialized, imported, property, extras] = await Promise.all([tx.get(initMarker), tx.get(importMarker), tx.get(source), tx.get(source.collection("stayCustomizations"))]);
    if (imported.exists) return { alreadyImported: true, imported: 0 };
    if (!property.exists) throw new Error("Grand Venice not found.");
    const drafts = extras.docs.filter(doc => !doc.get("deletedAt")).map(doc => {
      const raw = doc.data();
      const fields = Object.fromEntries(Object.keys(offeringSchema.shape).filter(key => raw[key] !== undefined).map(key => [key, raw[key]]));
      const item = offeringSchema.parse(fields);
      const { imageId: _image, roomTypeIds: _rooms, addOnGst: _tax, gstClassification: _classification, ...rest } = item;
      return { id: doc.id, draft: { ...rest, category: offeringCategory(item), formType: rest.formType ?? (rest.variants.length ? "variants" : rest.maxQuantity > 1 ? "quantity" : "simple"), imageId: null, roomTypeIds: [] } };
    });
    if (!initialized.exists) {
      for (const template of offeringTemplates) tx.create(templates.doc(template.id), { ...template, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      tx.create(initMarker, { initializedAt: FieldValue.serverTimestamp() });
    }
    for (const item of drafts) tx.create(templates.doc(`import-${propertyId}-${item.id}`), { draft: item.draft, keywords: item.draft.name.toLowerCase(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), createdBy: "grand-venice-template-import" });
    tx.create(importMarker, { importedAt: FieldValue.serverTimestamp(), count: drafts.length });
    return { imported: drafts.length, alreadyImported: false };
  });
  console.log(JSON.stringify(result));
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
