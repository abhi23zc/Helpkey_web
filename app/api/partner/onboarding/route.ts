import { actorFromRequest, withApiHandler } from "@/lib/api/handler";
import { ApiException } from "@/lib/api/errors";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { beginOnboarding, startPropertyDraft } from "@/lib/partner/service";
import { loadPartnerShell } from "@/lib/services/partner-shell";

const rawGET = async function GET() {
  const user = actorFromRequest();
  if (!user.isActive || user.accountStatus !== "active") {
    throw new ApiException("FORBIDDEN", 403, "An active account is required.");
  }
  if (!user.roles.includes("partner")) return Response.json({ properties: [] });
  const { properties } = await loadPartnerShell(user);
  return Response.json({ properties });
};

const rawPOST = async function POST(request: Request) {
  const user = await getAuthenticatedUser(); if (!user) return Response.json({ error: "Unauthenticated." }, { status: 401 });
  try {
    const body = await request.json();
    const city = typeof body.city === "string" && body.city.trim() ? body.city.trim() : undefined;
    const result = body.startDraft
      ? await startPropertyDraft(user.uid, String(body.name ?? "").trim(), { propertyType: body.propertyType, city, countryCode: body.countryCode })
      : await beginOnboarding(user.uid, body);
    return Response.json(result, { status: 201 });
  }
  catch (error) { const message = error instanceof Error ? error.message : "Unable to start onboarding."; return Response.json({ error: message }, { status: message === "FORBIDDEN" ? 403 : 422 }); }
}

export const POST = withApiHandler(rawPOST, { route: "/api/partner/onboarding", auth: "strict", requireAuth: true, cache: "private" });
export const GET = withApiHandler(rawGET, { route: "/api/partner/onboarding", auth: "strict", requireAuth: true, cache: "private" });
