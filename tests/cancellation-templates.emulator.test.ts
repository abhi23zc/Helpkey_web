import { afterAll, beforeAll, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ uid: "template_admin" }));
vi.mock("@/lib/auth/session", async importOriginal => ({
  ...await importOriginal<object>(),
  getAuthenticatedUser: async () => ({ uid: session.uid, isActive: true, roles: [session.uid === "template_admin" ? "admin" : "partner"] }),
}));
vi.mock("@/lib/api/cache", () => ({ invalidatePublic: vi.fn() }));

const local = /^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? "");
let db: typeof import("@/lib/firebase/admin").adminDb;
const propertyId = "cancellation_template_test_property";
const owner = "template_owner";
const admin = "template_admin";
const documentIds: { collection: string; id: string }[] = [];

beforeAll(async () => {
  if (!local) return;
  process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-helpkey-cancellation-templates";
  db = (await import("@/lib/firebase/admin")).adminDb;
  await db.collection("properties").doc(propertyId).set({ ownerId: owner });
  await db.collection("users").doc(admin).set({ roles: ["admin"], accountStatus: "active" });
  await db.collection("users").doc(owner).set({ roles: ["partner"], accountStatus: "active" });
  await db.collection("propertyMemberships").doc(`${propertyId}_${owner}`).set({ status: "active", role: "owner", userId: owner, propertyId });
}, 30000);

afterAll(async () => {
  if (!db) return;
  for (const { collection, id } of documentIds) await db.collection(collection).doc(id).delete();
  for (const doc of (await db.collection("projectionOutbox").where("entityId", "==", propertyId).get()).docs) await doc.ref.delete();
  await db.collection("properties").doc(propertyId).delete();
  await db.collection("users").doc(admin).delete();
  await db.collection("users").doc(owner).delete();
  await db.collection("propertyMemberships").doc(`${propertyId}_${owner}`).delete();
  await db.terminate();
}, 30000);

it.skipIf(!local)("copies an admin template into a property policy that survives template edits and archive", async () => {
  const template = await import("@/app/api/admin/cancellation-templates/route");
  const partner = await import("@/app/api/partner/properties/[propertyId]/cancellation-policies/route");
  const request = (path: string, body?: object) => new Request(`http://localhost${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const context = { params: Promise.resolve({ propertyId }) };
  const templatePath = "/api/admin/cancellation-templates";
  const partnerPath = `/api/partner/properties/${propertyId}/cancellation-policies`;
  const policy = { version: 2, name: "Flexible template", boundariesHours: [24], charges: [{ type: "percent", value: 0 }, { type: "fixed", value: 25000 }] };

  const created = await template.POST(request(templatePath, { action: "save", policy }), {});
  expect(created.status).toBe(200);
  const { id: templateId } = await created.json();
  documentIds.push({ collection: "cancellationPolicyTemplates", id: templateId });

  session.uid = owner;
  expect((await template.POST(request(templatePath, { action: "archive", id: templateId }), {})).status).toBe(403);
  const catalog = await partner.GET(request(partnerPath), context);
  expect(catalog.status).toBe(200);
  expect((await catalog.json()).templates).toEqual(expect.arrayContaining([expect.objectContaining({ id: templateId })]));
  const copied = await partner.POST(request(partnerPath, { templateId }), context);
  expect(copied.status).toBe(201);
  const { cancellationPolicyId } = await copied.json();
  documentIds.push({ collection: "cancellationPolicies", id: cancellationPolicyId });

  session.uid = admin;
  expect((await template.POST(request(templatePath, { action: "save", id: templateId, policy: { ...policy, boundariesHours: [48] } }), {})).status).toBe(200);
  expect((await template.POST(request(templatePath, { action: "archive", id: templateId }), {})).status).toBe(200);
  const saved = (await db.collection("cancellationPolicies").doc(cancellationPolicyId).get()).data();
  expect(saved).toMatchObject({ propertyId, sourceTemplateId: templateId, status: "active", ...policy });
  session.uid = owner;
  expect((await partner.POST(request(partnerPath, { templateId }), context)).status).toBe(422);
}, 30000);
