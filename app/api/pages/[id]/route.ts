import { isUuid, json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { listPages, removePage, updatePage } from "@/lib/remake/posts";
import { requireAdmin } from "@/lib/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  if (!isUuid(id)) throw Object.assign(new Error("Not found"), { status: 404 });
  const u = await currentUser(req);
  await removePage(u, id);
  return json(await listPages(u));
});

export const PATCH = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const u = await currentUser(req);
  requireAdmin(u);
  await updatePage(id, await req.json());
  return json(await listPages(u));
});
