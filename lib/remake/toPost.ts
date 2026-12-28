// "To post" list: reels the platform prepared that an agent posts by hand, and link comments to add.
import { q } from "@/lib/db";
import { fileUrl } from "@/lib/storage";
import type { CurrentUser } from "@/lib/currentUser";
import { getRemake } from "./store";
import { ensureCover } from "./cover";
import { adminInvites } from "./pageKit";
import { captionComment, captionDescription } from "./comment";
import { templateText } from "./commentTemplates";
import { AGENT_PAGE, INVITE_STATE, PAGE_CONNECTED, PAGE_LOCKED, POST_AUTO, linkMessage, viewsProfile } from "./fbAuto";

const mine = `($1 = 'admin' OR r.owner_id = $2 OR EXISTS (SELECT 1 FROM fb_pages pg WHERE pg.id = x.page_id AND pg.created_by = $2))`;

export async function toPostList(u: CurrentUser) {
  const due = await q<any>(
    `SELECT x.id, x.remake_id, x.page_name, x.scheduled_at, x.status, x.error, x.auto_publish, COALESCE(${PAGE_CONNECTED}, false) AS can_auto, COALESCE(${PAGE_LOCKED}, false) AS locked, ${INVITE_STATE} AS invite_state, p.url AS page_url, p.market, p.paused_at, r.title
       FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.status IN ('scheduled','failed') AND x.scheduled_at < now() + interval '2 days'
        AND (x.status = 'failed' OR p.id IS NULL OR NOT ${POST_AUTO})
      ORDER BY x.scheduled_at LIMIT 200`, [u.role, u.uid]);
  // Reels the Meta app will post by itself (pages set to automatic).
  const auto = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM remake_posts x JOIN remakes r ON r.id = x.remake_id JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.status IN ('scheduled','publishing','processing') AND ${POST_AUTO}`, [u.role, u.uid]);
  const links = await q<any>(
    `SELECT x.id, x.remake_id, x.link_tpl, x.page_name, x.reel_url, x.plays, p.url AS page_url, p.market, r.title
       FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.link_state = 'pending' AND x.link_posted_at IS NULL
      ORDER BY x.plays DESC NULLS LAST LIMIT 100`, [u.role, u.uid]);
  const posted = await q<any>(
    `SELECT x.id, x.remake_id, x.page_name, x.reel_url, x.plays, x.plays_checked_at, x.posted_at, r.title, p.market,
            COALESCE(x.link_views, p.threshold, 10000) AS threshold, (p.token IS NOT NULL AND p.token_error IS NULL) AS connected
       FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.status IN ('published','manual') AND x.link_posted_at IS NULL AND x.link_state IS DISTINCT FROM 'pending'
        AND x.posted_at > now() - make_interval(days => COALESCE(p.track_days, 3))
      ORDER BY x.posted_at DESC LIMIT 100`, [u.role, u.uid]);
  const later = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM remake_posts x JOIN remakes r ON r.id = x.remake_id
      LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.status = 'scheduled' AND x.scheduled_at >= now() + interval '2 days' AND (p.id IS NULL OR NOT ${POST_AUTO})`, [u.role, u.uid]);
  const cache = new Map<string, any>();
  const remake = async (id: string) => cache.get(id) || cache.set(id, await getRemake(id).catch(() => null)).get(id);
  return {
    manual: true,
    auto: auto[0]?.n || 0,
    viewsProfile: await viewsProfile(),
    later: later[0]?.n || 0,
    due: await Promise.all(due.map(async (x) => {
      const r = await remake(x.remake_id);
      return {
        ...x,
        video_url: fileUrl(r?.final_path || r?.video_path),
        thumb: fileUrl(r?.reference_path),
        cover_url: r ? fileUrl(await ensureCover(r).catch(() => null)) : null,
        description: r?.caption ? captionDescription(r.caption) : "",
        comment: r?.caption ? captionComment(r.market, { ...r.caption, dish: r.plan?.dish } as any, await templateText("ingredients", r.market, x.comment_tpl)) : "",
      };
    })),
    posted,
    links: await Promise.all(links.map(async (x) => ({ ...x, message: await linkMessage(x.remake_id, x.link_tpl).catch(() => null) }))),
  };
}

/** Light list for the alert shown on every page: reels to post now and link comments to add. */
export async function toPostAlerts(u: CurrentUser) {
  const posts = await q<any>(
    `SELECT x.id, x.page_name, r.title, p.market FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.status = 'scheduled' AND x.scheduled_at <= now() AND (p.id IS NULL OR NOT ${POST_AUTO}) ORDER BY x.scheduled_at LIMIT 20`, [u.role, u.uid]);
  const links = await q<any>(
    `SELECT x.id, x.page_name, x.plays, r.title, p.market FROM remake_posts x JOIN remakes r ON r.id = x.remake_id LEFT JOIN fb_pages p ON p.id = x.page_id
      WHERE ${mine} AND x.link_state = 'pending' AND x.link_posted_at IS NULL ORDER BY x.plays DESC NULLS LAST LIMIT 20`, [u.role, u.uid]);
  // Agents' pages the admin still has to connect (invitation accepted, or added without a kit).
  const toConnect = u.role === "admin" ? await q<any>(
    `SELECT p.id, p.name AS page_name, p.market, p.admin_profile, COALESCE(us.username, p.created_by) AS agent FROM fb_pages p
       LEFT JOIN users us ON us.id::text = p.created_by
      WHERE ${AGENT_PAGE} AND p.token IS NULL AND ${INVITE_STATE} = 'accepted' ORDER BY p.created_at NULLS LAST LIMIT 30`) : [];
  return { manual: true, posts, links, invites: u.role === "admin" ? await adminInvites() : [], toConnect };
}
