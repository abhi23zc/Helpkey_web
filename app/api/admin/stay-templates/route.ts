import { getAuthenticatedUser } from "@/lib/auth/session";
import { requireAdmin } from "@/lib/admin/data";
import { deleteStayTemplate, listStayTemplates, saveStayTemplate } from "@/lib/stay/template-store";

async function authorize() {
  const user = await getAuthenticatedUser("strict");
  if (!user) throw new Error("UNAUTHENTICATED");
  await requireAdmin(user.uid);
  return user;
}
function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Unable to manage templates.";
  return Response.json({ error: message }, { status: message === "UNAUTHENTICATED" ? 401 : message === "FORBIDDEN" ? 403 : 400 });
}
export async function GET() {
  try { await authorize(); return Response.json({ templates: await listStayTemplates() }, { headers: { "Cache-Control": "private, no-store" } }); }
  catch (error) { return errorResponse(error); }
}
export async function POST(request: Request) {
  try { const user = await authorize(); await saveStayTemplate(user.uid, await request.json()); return Response.json({ ok: true }); }
  catch (error) { return errorResponse(error); }
}
export async function DELETE(request: Request) {
  try { await authorize(); const body = await request.json(); await deleteStayTemplate(body.id); return Response.json({ ok: true }); }
  catch (error) { return errorResponse(error); }
}
