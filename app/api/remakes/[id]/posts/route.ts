import { isUuid, json, route } from "@/lib/http";
import { canSee, currentUser } from "@/lib/currentUser";
import { getRemake } from "@/lib/remake/store";
import { addPost, postsFor, removePost, updatePost } from "@/lib/remake/posts";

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
  await addPost(u, r, await req.json());
  return json(await postsFor(r.id), 201);
});
// { postId, link: true|false } (link comment posted) or { postId, reelUrl }.
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { r } = await load(req, ctx);
  const b = await req.json();
  await updatePost(r.id, String(b.postId || ""), b);
  return json(await postsFor(r.id));
});
export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { r } = await load(req, ctx);
  await removePost(r.id, new URL(req.url).searchParams.get("postId") || "");
  return json(await postsFor(r.id));
});
