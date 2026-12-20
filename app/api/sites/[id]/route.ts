import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { removeSite, updateSite } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const u = await currentUser(req);
  await updateSite(u, (await params).id, await req.json());
  return json({ ok: true });
});

export const DELETE = route(async (req: Request, { params }: Ctx) => {
  const u = await currentUser(req);
  await removeSite(u, (await params).id);
  return json({ ok: true });
});
