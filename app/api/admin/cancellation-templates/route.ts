import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { withApiHandler } from "@/lib/api/handler";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { readTieredPolicy, tieredCancellationPolicySchema } from "@/lib/booking/cancellation-policy";
import { adminDb } from "@/lib/firebase/admin";

const options = { route: "/api/admin/cancellation-templates", auth: "strict", requireAuth: true, cache: "private" } as const;
const collection = () => adminDb.collection("cancellationPolicyTemplates");
const idSchema = z.string().regex(/^[A-Za-z0-9]{20}$/);
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: idSchema.optional(), policy: tieredCancellationPolicySchema }).strict(),
  z.object({ action: z.literal("archive"), id: idSchema }).strict(),
]);

export const GET = withApiHandler(async () => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  if (!user.isActive || !user.roles.includes("admin")) return Response.json({ error: "FORBIDDEN" }, { status: 403 });
  const snapshot = await collection().where("status", "==", "active").get();
  return Response.json({ templates: snapshot.docs.map(doc => ({ id: doc.id, ...readTieredPolicy(doc.data()) })) });
}, options);

export const POST = withApiHandler(async (request: Request) => {
  const user = await getAuthenticatedUser();
  if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  if (!user.isActive || !user.roles.includes("admin")) return Response.json({ error: "FORBIDDEN" }, { status: 403 });
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 422 });
  const input = parsed.data;
  const ref = input.id ? collection().doc(input.id) : collection().doc();
  const saved = await adminDb.runTransaction(async tx => {
    const current = input.id ? (await tx.get(ref)).data() : null;
    if (input.id && current?.status !== "active") return false;
    const audit = { updatedAt: FieldValue.serverTimestamp(), updatedBy: user.uid };
    if (input.action === "archive") tx.update(ref, { ...audit, status: "archived" });
    else if (input.id) tx.update(ref, { ...audit, ...input.policy });
    else tx.create(ref, { ...audit, ...input.policy, status: "active", createdAt: FieldValue.serverTimestamp(), createdBy: user.uid });
    return true;
  });
  return saved ? Response.json({ id: ref.id }) : Response.json({ error: "Template is no longer active." }, { status: 404 });
}, options);
