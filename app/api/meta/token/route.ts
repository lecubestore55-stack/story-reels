import { json, fail, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { importPages } from "@/lib/remake/fbAuto";
import { redirectUri } from "@/lib/metaState";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Fallback: paste a user token from the Graph API Explorer instead of the login window.
export const POST = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const { token } = await req.json();
  if (!token || String(token).length < 50) return fail("Paste the full access token");
  return json(await importPages(String(token).trim()));
});
// The address to paste in the Meta app (Facebook Login → Valid OAuth Redirect URIs).
export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  return json({ redirectUri: await redirectUri(req) });
});
