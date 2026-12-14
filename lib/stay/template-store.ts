import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { offeringSchema } from "./contracts";
import { offeringTemplates, type OfferingTemplate } from "./templates";

const draftSchema = z.object(offeringSchema.shape).partial().required({ name: true, description: true, category: true, formType: true }).strict().refine(draft => !draft.imageId && !(draft.roomTypeIds?.length), "Templates cannot use hotel-specific images or room types.").superRefine((draft, ctx) => {
  const complete = offeringSchema.safeParse({ kind: "item", travelerCategories: [], roomTypeIds: [], bookingModes: ["overnight", "hourly"], unitPricePaise: 0, maxQuantity: 1, advanceNoticeMinutes: 0, confirmation: "approval", variants: [], status: "active", pricingUnit: "item", ...draft });
  if (!complete.success) for (const issue of complete.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
});
const inputSchema = z.object({ keywords: z.string().trim().max(500), draft: draftSchema }).strict();
const collection = () => adminDb.collection("stayOfferingTemplates");
const marker = () => adminDb.collection("systemSettings").doc("stayOfferingTemplatesInitialization");

async function initialize() {
  await adminDb.runTransaction(async tx => {
    if ((await tx.get(marker())).exists) return;
    for (const template of offeringTemplates) tx.create(collection().doc(template.id), { ...template, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.create(marker(), { initializedAt: FieldValue.serverTimestamp() });
  });
}
export async function listStayTemplates(): Promise<OfferingTemplate[]> {
  await initialize();
  const snapshot = await collection().get();
  return snapshot.docs.flatMap(doc => {
    const parsed = inputSchema.safeParse({ keywords: doc.get("keywords"), draft: doc.get("draft") });
    return parsed.success ? [{ id: doc.id, ...parsed.data }] : [];
  }).sort((a, b) => a.draft.name.localeCompare(b.draft.name));
}
export async function saveStayTemplate(uid: string, raw: unknown) {
  await initialize();
  const body = z.object({ id: z.string().regex(/^[^/]{1,180}$/).optional(), keywords: z.string().trim().max(500), draft: draftSchema }).strict().parse(raw);
  const ref = body.id ? collection().doc(body.id) : collection().doc();
  await adminDb.runTransaction(async tx => {
    const old = await tx.get(ref);
    if (body.id && !old.exists) throw new Error("Template no longer exists.");
    const fields = { keywords: body.keywords, draft: body.draft, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid };
    if (old.exists) tx.update(ref, fields);
    else tx.create(ref, { ...fields, createdAt: FieldValue.serverTimestamp(), createdBy: uid });
  });
}
export async function deleteStayTemplate(id: string) {
  if (typeof id !== "string" || !/^[^/]{1,180}$/.test(id)) throw new Error("Invalid template.");
  await initialize();
  await collection().doc(id).delete();
}

