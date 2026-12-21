// "To post" list: reels the platform prepared that an agent posts by hand, and link comments to add.
import { q } from "@/lib/db";
import { fileUrl } from "@/lib/storage";
import type { CurrentUser } from "@/lib/currentUser";
import { getRemake } from "./store";
import { captionComment, captionDescription } from "./comment";
import { linkMessage, manualMode } from "./fbAuto";

const mine = `($1 = 'admin' OR r.owner_id = $2)`;

export async function toPostList(u: CurrentUser) {
  const due = await q<any>(
    `SELECT x.id, x.remake_id, x.page_name, x.scheduled_at, x.status, x.error, p.url AS page_url, p.market, p.paused_at, r.title
       FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.status IN ('scheduled','failed') AND x.scheduled_at < now() + interval '2 days'
      ORDER BY x.scheduled_at LIMIT 200`, [u.role, u.uid]);
  const links = await q<any>(
    `SELECT x.id, x.remake_id, x.page_name, x.reel_url, x.plays, p.url AS page_url, r.title
       FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.link_state = 'pending' AND x.link_posted_at IS NULL
      ORDER BY x.plays DESC NULLS LAST LIMIT 100`, [u.role, u.uid]);
  const later = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM remake_posts x JOIN remakes r ON r.id = x.remake_id
      WHERE ${mine} AND x.status = 'scheduled' AND x.scheduled_at >= now() + interval '2 days'`, [u.role, u.uid]);
  const cache = new Map<string, any>();
  const remake = async (id: string) => cache.get(id) || cache.set(id, await getRemake(id).catch(() => null)).get(id);
  return {
    manual: await manualMode(),
    later: later[0]?.n || 0,
    due: await Promise.all(due.map(async (x) => {
      const r = await remake(x.remake_id);
      return {
        ...x,
        video_url: fileUrl(r?.final_path || r?.video_path),
        thumb: fileUrl(r?.reference_path),
        description: r?.caption ? captionDescription(r.caption) : "",
        comment: r?.caption ? captionComment(r.market, r.caption) : "",
      };
    })),
    links: await Promise.all(links.map(async (x) => ({ ...x, message: await linkMessage(x.remake_id).catch(() => null) }))),
  };
}
