import { isUuid, json, route } from "@/lib/http";
import { one } from "@/lib/db";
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
  const b = await req.json();
  if (u.role !== "admin") {
    // An agent may only choose how his own pages are posted (by hand or by the Meta app).
    const own = await one(`SELECT 1 FROM fb_pages WHERE id::text=$1 AND created_by=$2`, [id, u.uid]);
    if (!own || Object.keys(b).some((k) => k !== "post_mode")) requireAdmin(u);
    await updatePage(id, { post_mode: b.post_mode });
  } else await updatePage(id, b);
  return json(await listPages(u));
});
