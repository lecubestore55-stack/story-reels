import { json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { removeSite, setSiteOwner, updateSite } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const u = await currentUser(req);
  const b = await req.json();
  if (typeof b.owner === "string") { requireAdmin(u); await setSiteOwner((await params).id, b.owner); }
  await updateSite(u, (await params).id, b);
  return json({ ok: true });
});

export const DELETE = route(async (req: Request, { params }: Ctx) => {
  const u = await currentUser(req);
  await removeSite(u, (await params).id);
  return json({ ok: true });
});
