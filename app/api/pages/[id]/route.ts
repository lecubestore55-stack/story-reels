import { isUuid, json, route } from "@/lib/http";
import { one } from "@/lib/db";
import { currentUser } from "@/lib/currentUser";
import { listPages, removePage, updatePage } from "@/lib/remake/posts";
import { requireAdmin } from "@/lib/currentUser";
import { viewsProfile } from "@/lib/remake/fbAuto";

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
    // An agent may only choose how his own pages are posted, and say he sent the admin invitation.
    if (!own || Object.keys(b).some((k) => !["post_mode", "invite"].includes(k))) requireAdmin(u);
    const admin = b.invite === true ? (await viewsProfile())?.name : undefined;
    await updatePage(id, { post_mode: b.post_mode, invite: b.invite, adminName: admin });
  } else await updatePage(id, b);
  return json(await listPages(u));
});
