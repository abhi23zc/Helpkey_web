import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { invalidatePublic } from "@/lib/api/cache";
import { withApiHandler } from "@/lib/api/handler";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { readTieredPolicy, tieredCancellationPolicySchema } from "@/lib/booking/cancellation-policy";
import { adminDb } from "@/lib/firebase/admin";
import { cancellationPolicySchema, propertyOwner } from "@/lib/partner/service";
import { enqueueProjection } from "@/lib/projections";

const route = "/api/partner/properties/[propertyId]/cancellation-policies" as const;
const options = { route, auth: "strict", requireAuth: true, cache: "private" } as const;
type Context = { params: Promise<{ propertyId: string }> };
const templateInput = z.object({ templateId: z.string().regex(/^[A-Za-z0-9]{20}$/) }).strict();
const templates = () => adminDb.collection("cancellationPolicyTemplates");

export const GET = withApiHandler(async (_request: Request, { params }: Context) => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  await propertyOwner(user.uid, (await params).propertyId);
  const snapshot = await templates().where("status", "==", "active").get();
  return Response.json({ templates: snapshot.docs.map(doc => ({ id: doc.id, ...readTieredPolicy(doc.data()) })) });
}, options);

export const POST = withApiHandler(async (request: Request, { params }: Context) => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const { propertyId } = await params;
    const property = await propertyOwner(user.uid, propertyId);
    const raw = await request.json();
    const copy = templateInput.safeParse(raw);
    const custom = copy.success ? null : raw?.version === 2
      ? tieredCancellationPolicySchema.parse(raw)
      : cancellationPolicySchema.parse(raw);
    const ref = adminDb.collection("cancellationPolicies").doc();
    const input = await adminDb.runTransaction(async tx => {
      let policy = custom;
      if (copy.success) {
        const template = (await tx.get(templates().doc(copy.data.templateId))).data();
        policy = template?.status === "active" ? readTieredPolicy(template) : null;
        if (!policy) throw new Error("Template is no longer available.");
      }
      const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
      tx.create(ref, { propertyId, ...policy, status: "active", ...audit, createdAt: FieldValue.serverTimestamp(), createdBy: user.uid,
        ...(copy.success ? { sourceTemplateId: copy.data.templateId } : {}) });
      tx.update(property, { cancellationPolicyIds: FieldValue.arrayUnion(ref.id), ...audit });
      enqueueProjection(tx, "property_search", propertyId, 1, { components: ["identity"] });
      return policy;
    });
    await invalidatePublic("home", "search:*", "property:*", "bookable:*");
    return Response.json({ cancellationPolicyId: ref.id, policy: { id: ref.id, ...input } }, { status: 201 });
  } catch (error) {
    return Response.json({ error: error instanceof z.ZodError ? error.issues[0].message : error instanceof Error ? error.message : "Unable to add policy." }, { status: 422 });
  }
}, options);
