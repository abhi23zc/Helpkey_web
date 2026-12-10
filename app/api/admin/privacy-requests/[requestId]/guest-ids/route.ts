import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/data";
import { ApiException } from "@/lib/api/errors";
import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { adminDb } from "@/lib/firebase/admin";
import { guestIdReference } from "@/lib/guest-ids/contracts";
import { guestIdCollection } from "@/lib/guest-ids/lifecycle";

const route = "/api/admin/privacy-requests/[requestId]/guest-ids";
type Context = { params: Promise<{ requestId: string }> };
const accountId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
async function authorized(context: Context) {
  const { uid } = actorFromRequest();
  await requireAdmin(uid);
  const { requestId } = await context.params;
  const request = adminDb.collection("privacyRequests").doc(requestId);
  if (!(await request.get()).exists) throw new ApiException("NOT_FOUND", 404);
  return { uid, request };
}

export const GET = withApiHandler<Context>(async (http, context) => {
  const { request } = await authorized(context);
  const uid = accountId.parse(new URL(http.url).searchParams.get("uid"));
  const [pairs, deletions] = await Promise.all([
    adminDb.collection(guestIdCollection).where("uid", "==", uid).get(),
    request.collection("guestIdDeletions").get(),
  ]);
  return Response.json({
    guests: pairs.docs.filter(doc => doc.get("status") === "ready").map(doc => ({ id: doc.id, name: doc.get("name"), saved: doc.get("saved") === true })),
    deletions: deletions.docs.filter(doc => doc.get("accountId") === uid).map(doc => ({ id: doc.id, deleted: !!doc.get("deletedAt"), acknowledged: !!doc.get("acknowledgedAt") })),
  });
}, { route, auth: "strict", requireAuth: true });

export const POST = withApiHandler<Context>(async (http, context) => {
  const { uid, request } = await authorized(context);
  const input = z.object({ uid: accountId, id: guestIdReference, action: z.enum(["revoke", "acknowledge"]), verified: z.literal(true) }).strict().parse(await http.json());
  const record = request.collection("guestIdDeletions").doc(input.id);
  await adminDb.runTransaction(async tx => {
    if (input.action === "acknowledge") {
      const row = await tx.get(record);
      if (row.get("accountId") !== input.uid || !row.get("deletedAt")) throw new ApiException("NOT_FOUND", 404);
      tx.update(record, { acknowledgedAt: FieldValue.serverTimestamp(), acknowledgedBy: uid });
      return;
    }
    const pair = await tx.get(adminDb.collection(guestIdCollection).doc(input.id));
    if (pair.get("uid") !== input.uid || pair.get("status") !== "ready") throw new ApiException("NOT_FOUND", 404);
    tx.update(pair.ref, { status: "deleting", saved: false, shares: {}, nextSweepAt: Date.now(), privacyRequestId: request.id });
    tx.create(record, { accountId: input.uid, requestedAt: FieldValue.serverTimestamp(), requestedBy: uid });
  });
  return new Response(null, { status: 204 });
}, { route, auth: "strict", requireAuth: true });
