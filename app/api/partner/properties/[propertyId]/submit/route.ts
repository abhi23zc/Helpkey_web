import { withApiHandler } from "@/lib/api/handler";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { submit } from "@/lib/partner/service";
import { notifyPropertySubmitted } from "@/lib/notifications/service";
const rawPOST = async function POST(request: Request, { params }: RouteContext<"/api/partner/properties/[propertyId]/submit">) { const user = await getAuthenticatedUser(); if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 }); try { const { propertyId } = await params; const body = await request.json().catch(() => ({})); if (body.stage !== undefined && body.stage !== "preliminary" && body.stage !== "final") throw new Error("Invalid submission stage."); const result = await submit(user.uid, propertyId, body.stage ?? "final"); if (result) { await notifyPropertySubmitted({ propertyId, propertyName: result.propertyName, actorId: user.uid, stage: result.stage }).catch((cause) => console.error("notifyPropertySubmitted failed", cause)); } return Response.json({ ok: true }); } catch (error) { return Response.json({ error: error instanceof Error ? error.message : "Unable to submit." }, { status: 422 }); } }

export const POST = withApiHandler(rawPOST, { route: "/api/partner/properties/[propertyId]/submit", auth: "strict", requireAuth: true, cache: "private" });
