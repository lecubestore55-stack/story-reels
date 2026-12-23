import { isUuid, json, route } from "@/lib/http";
import { canSee, currentUser } from "@/lib/currentUser";
import { getRemake } from "@/lib/remake/store";
import { addPost, postsFor, removePost, updatePost } from "@/lib/remake/posts";
import { addLinkNow, freeSlot, publishAutoNow } from "@/lib/remake/fbAuto";
import { q } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function load(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const u = await currentUser(req);
  const r = isUuid(id) ? await getRemake(id).catch(() => null) : null;
  if (!r || !canSee(u, r.owner_id)) throw Object.assign(new Error("Not found"), { status: 404 });
  return { u, r };
}

// Mark as posted on a page. 409 + warnings when it looks like a duplicate; send force: true to confirm.
export const POST = route(async (req: Request, ctx: Ctx) => {
  const { u, r } = await load(req, ctx);
  const res = await addPost(u, r, await req.json());
  return json({ ...res, posts: await postsFor(r.id) }, 201);
});
// { postId, link: true|false } (link comment posted) or { postId, reelUrl }.
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { r } = await load(req, ctx);
  const b = await req.json();
  const postId = String(b.postId || "");
  const own = (await q(`SELECT id, page_id, status FROM remake_posts WHERE id::text=$1 AND remake_id=$2`, [postId, r.id]))[0];
  if (!own) throw Object.assign(new Error("Not found"), { status: 404 });
  if (b.action === "add_link") await addLinkNow(postId);
  else if (b.action === "retry" && own.status === "failed") {
    const at = await freeSlot(own.page_id, new Date(), postId);
    await q(`UPDATE remake_posts SET status='scheduled', scheduled_at=$2, error=NULL, attempts=0 WHERE id=$1`, [postId, at.toISOString()]);
  } else if (b.action === "now" && own.status === "scheduled") await q(`UPDATE remake_posts SET scheduled_at=now() WHERE id=$1`, [postId]);
  else if (b.action === "auto") await publishAutoNow(postId); // send this one with the Meta app, at its time (or now if past)
  else await updatePost(r.id, postId, b);
  return json(await postsFor(r.id));
});
export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { r } = await load(req, ctx);
  await removePost(r.id, new URL(req.url).searchParams.get("postId") || "");
  return json(await postsFor(r.id));
});
