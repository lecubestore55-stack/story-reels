import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  return json({ uid: u.uid, role: u.role, username: u.username, name: u.name });
});
