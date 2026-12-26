import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { one } from "@/lib/db";
import { toPostList } from "@/lib/remake/toPost";
import { markLinkDone, markPostedByHand, publishAutoNow, setViewsByHand } from "@/lib/remake/fbAuto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => json(await toPostList(await currentUser(req))));

// { postId, action: "posted", reelUrl } or { postId, action: "link_done" }
export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const b = await req.json();
  const own = await one<{ id: string }>(
    `SELECT x.id FROM remake_posts x JOIN remakes r ON r.id = x.remake_id WHERE x.id::text = $1 AND ($2 = 'admin' OR r.owner_id = $3 OR EXISTS (SELECT 1 FROM fb_pages pg WHERE pg.id = x.page_id AND pg.created_by = $3))`,
    [String(b.postId || ""), u.role, u.uid]);
  if (!own) throw Object.assign(new Error("Not found"), { status: 404 });
  if (b.action === "posted") await markPostedByHand(own.id, b.reelUrl);
  else if (b.action === "views") await setViewsByHand(own.id, b.plays);
  else if (b.action === "auto") await publishAutoNow(own.id);
  else if (b.action === "link_done") await markLinkDone(own.id);
  else throw Object.assign(new Error("Unknown action"), { status: 400 });
  return json(await toPostList(u));
});
