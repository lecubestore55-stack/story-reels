import { json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { syncProfiles } from "@/lib/remake/fbAuto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin: look now for new pages on the saved Facebook profiles (no Facebook login).
export const POST = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  return json({ connected: await syncProfiles(true) });
});
