// Facebook pages, "posted on" records, and the duplicate checks that keep one reel on one page.
import { one, q } from "@/lib/db";
import type { CurrentUser } from "@/lib/currentUser";
import { isMarket } from "./markets";
import { INVITE_STATE, LOCKED_MSG, PAGE_AUTO, PAGE_CONNECTED, PAGE_LOCKED, POST_AUTO, linkManualPost, schedulePost, syncProfiles } from "./fbAuto";
import { decrypt } from "@/lib/secrets";
import { deleteVideo } from "@/lib/meta";
import { getIntegrations } from "@/lib/settings";

const err = (message: string, status = 400, extra?: object) => Object.assign(new Error(message), { status, ...extra });

/** The work stage, derived from what was done (no manual bookkeeping). */
export const STAGE_SQL = `CASE
  WHEN r.skipped THEN 'skipped'
  WHEN EXISTS (SELECT 1 FROM remake_posts x WHERE x.remake_id = r.id AND x.link_posted_at IS NOT NULL) THEN 'viral'
  WHEN EXISTS (SELECT 1 FROM remake_posts x WHERE x.remake_id = r.id AND x.status IN ('manual','published')) THEN 'posted'
  WHEN EXISTS (SELECT 1 FROM remake_posts x WHERE x.remake_id = r.id AND x.status IN ('scheduled','publishing','processing')) THEN 'scheduled'
  WHEN r.final_path IS NOT NULL OR (r.voice_mode = 'in_model' AND r.video_path IS NOT NULL) THEN 'ready'
  ELSE 'progress' END`;

/** Pages: the admin sees all of them, an agent only the pages he owns (created_by). */
export const listPages = async (u?: CurrentUser) => {
  const tz = (await getIntegrations()).autopilot?.tz || "Africa/Casablanca";
  return q(`SELECT p.id, p.name, p.market, p.url, p.created_by, p.created_at, p.fb_page_id, (p.token IS NOT NULL) AS connected, p.connected_at, p.connected_by, p.admin_profile, p.post_mode, ${PAGE_AUTO} AS auto_on, ${PAGE_LOCKED} AS locked, ${INVITE_STATE} AS invite_state, p.token_error, p.paused_at, p.paused_reason,
            (SELECT round(avg(plays))::int FROM (SELECT x.plays FROM remake_posts x WHERE x.page_id = p.id AND x.plays IS NOT NULL ORDER BY x.posted_at DESC LIMIT 5) t) AS avg_views,
            p.auto_link, p.threshold, p.link_after_min, p.max_per_day, p.gap_minutes, p.track_days,
            (SELECT count(*)::int FROM remake_posts x WHERE x.page_id = p.id AND x.status = 'scheduled') AS scheduled,
            (SELECT count(*)::int FROM remake_posts x WHERE x.page_id = p.id) AS posts,
            (SELECT count(*)::int FROM remake_posts x WHERE x.page_id = p.id AND x.link_posted_at IS NOT NULL) AS viral,
            -- Reels on this page today (posted, or planned for today), in the Autopilot's time zone: to pick a fresh page.
            (SELECT count(*)::int FROM remake_posts x WHERE x.page_id = p.id AND x.status <> 'failed'
               AND (COALESCE(x.posted_at, x.scheduled_at) AT TIME ZONE $3)::date = (now() AT TIME ZONE $3)::date) AS today
       FROM fb_pages p WHERE ($1 = 'admin' OR p.created_by = $2) ORDER BY p.market, p.name`, [u?.role || "admin", u?.uid || "", tz]);
};

export async function addPage(u: CurrentUser, b: { name?: string; market?: string; url?: string }) {
  const name = String(b.name || "").trim().slice(0, 120);
  if (!name) throw err("Give the page a name");
  const url = String(b.url || "").trim() || null;
  if (url && !/^https?:\/\//i.test(url)) throw err("The page link must start with https://");
  const dup = await one(`SELECT id FROM fb_pages WHERE lower(name) = lower($1)`, [name]);
  if (dup) throw err("This page already exists");
  return one(`INSERT INTO fb_pages(name, market, url, created_by) VALUES ($1,$2,$3,$4) RETURNING id`, [name, isMarket(b.market) ? b.market : "pl", url, u.uid]);
}

export async function removePage(u: CurrentUser, id: string) {
  const p = await one<{ created_by: string; posts: number }>(`SELECT created_by, (SELECT count(*)::int FROM remake_posts WHERE page_id=$1) AS posts FROM fb_pages WHERE id=$1`, [id]);
  if (!p) throw err("Not found", 404);
  if (u.role !== "admin" && p.created_by !== u.uid) throw err("Only the admin can remove this page", 403);
  await q(`DELETE FROM fb_pages WHERE id=$1`, [id]);
}

export const postsFor = (remakeId: string) =>
  q(`SELECT x.id, x.page_id, x.page_name, x.reel_url, x.posted_at, x.link_posted_at, p.market AS page_market,
            x.status, x.scheduled_at, x.fb_scheduled_for, x.plays, x.plays_checked_at, x.error, x.link_state, x.fb_video_id, (p.token IS NOT NULL) AS connected, COALESCE(x.link_views, p.threshold) AS threshold,
            COALESCE(${POST_AUTO}, false) AS post_auto, COALESCE(${PAGE_CONNECTED}, false) AS can_auto, COALESCE(${PAGE_LOCKED}, false) AS locked,
            COALESCE(us.username, x.posted_by) AS posted_by
       FROM remake_posts x LEFT JOIN fb_pages p ON p.id = x.page_id LEFT JOIN users us ON us.id::text = x.posted_by
      WHERE x.remake_id = $1 ORDER BY x.posted_at`, [remakeId]);

/** Other remakes made from the same original video, and where they were posted. */
export async function sameVideo(remakeId: string) {
  return q(`SELECT o.id, o.title, o.market, o.created_at, COALESCE(us.username, o.owner_id) AS owner,
                   COALESCE((SELECT json_agg(x.page_name ORDER BY x.posted_at) FROM remake_posts x WHERE x.remake_id = o.id), '[]') AS pages
              FROM remakes r JOIN remakes o ON o.source_hash = r.source_hash AND o.id <> r.id
              LEFT JOIN users us ON us.id::text = o.owner_id
             WHERE r.id = $1 AND r.source_hash IS NOT NULL ORDER BY o.created_at`, [remakeId]);
}

/** Mark a reel as posted on a page. Duplicates need force: true (the agent confirmed). */
export async function addPost(u: CurrentUser, remake: { id: string; market: string }, b: { pageId?: string; reelUrl?: string; force?: boolean; auto?: boolean; at?: string }) {
  const page = await one<{ id: string; name: string; market: string; created_by: string; locked: boolean }>(`SELECT p.id, p.name, p.market, p.created_by, ${PAGE_LOCKED} AS locked FROM fb_pages p WHERE p.id::text = $1`, [String(b.pageId || "")]);
  if (!page) throw err("Choose the Facebook page");
  if (page.locked) throw err(LOCKED_MSG, 409);
  if (u.role !== "admin" && page.created_by !== u.uid) throw err("This page is not one of your pages", 403);
  const reelUrl = String(b.reelUrl || "").trim() || null;
  if (reelUrl && !/^https?:\/\//i.test(reelUrl)) throw err("The reel link must start with https://");
  const posts = await postsFor(remake.id);
  if (posts.some((x: any) => x.page_id === page.id)) throw err(`Already marked as posted on ${page.name}`, 400);
  // An agent puts a reel on ONE page only (the same reel on 2 pages hurts both pages). Only the admin can add a second page.
  if (u.role !== "admin" && posts.length) throw err(`This reel is already on the page "${posts[0].page_name}". One reel = one page: you can't put it on a second page.`, 403);
  if (!b.force) {
    const warnings: { t: string; v: Record<string, string> }[] = [];
    for (const x of posts) warnings.push({ t: "This reel is already on the page \"{page}\" ({by}, {date}).", v: { page: x.page_name, by: x.posted_by, date: new Date(x.posted_at).toISOString().slice(0, 10) } });
    for (const o of await sameVideo(remake.id)) {
      const pages = o.pages as string[];
      if (pages.includes(page.name)) warnings.push({ t: "The same original video was already remade by {by} and posted on \"{page}\".", v: { by: o.owner, page: page.name } });
      else if (pages.length) warnings.push({ t: "The same original video was already remade by {by} and posted on: {pages}.", v: { by: o.owner, pages: pages.join(", ") } });
    }
    if (page.market !== remake.market) warnings.push({ t: "The page \"{page}\" is for another country ({pm}), this reel is {rm}.", v: { page: page.name, pm: page.market.toUpperCase(), rm: remake.market.toUpperCase() } });
    if (warnings.length) throw err("Possible duplicate", 409, { warnings });
  }
  if (b.auto) {
    if (b.at && Number.isNaN(Date.parse(b.at))) throw err("Choose a valid date and time");
    return { scheduledAt: await schedulePost(remake.id, page.id, u.uid, b.at) };
  }
  const row = await one<{ id: string }>(`INSERT INTO remake_posts(remake_id, page_id, page_name, reel_url, posted_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [remake.id, page.id, page.name, reelUrl, u.uid]);
  if (reelUrl) await linkManualPost(row!.id, reelUrl);
  return {};
}

export async function updatePost(remakeId: string, postId: string, b: { link?: boolean; reelUrl?: string }) {
  if (typeof b.link === "boolean") await q(`UPDATE remake_posts SET link_posted_at = CASE WHEN $3 THEN now() END WHERE id::text=$1 AND remake_id=$2`, [postId, remakeId, b.link]);
  if (typeof b.reelUrl === "string") {
    const url = b.reelUrl.trim() || null;
    if (url && !/^https?:\/\//i.test(url)) throw err("The reel link must start with https://");
    await q(`UPDATE remake_posts SET reel_url=$3 WHERE id::text=$1 AND remake_id=$2`, [postId, remakeId, url]);
    await linkManualPost(postId, url);
  }
}

/** Remove a post record. A scheduled post is cancelled; a reel already on Facebook stays there (delete it on Facebook). */
export async function removePost(remakeId: string, postId: string) {
  const x = await one<{ status: string; fb_video_id: string | null; fb_scheduled_for: string | null; token: string | null }>(
    `SELECT x.status, x.fb_video_id, x.fb_scheduled_for, p.token FROM remake_posts x LEFT JOIN fb_pages p ON p.id = x.page_id WHERE x.id::text=$1 AND x.remake_id=$2`, [postId, remakeId]);
  const waitingOnFb = x?.status === "processing" && x.fb_scheduled_for && new Date(x.fb_scheduled_for).getTime() > Date.now() + 60_000;
  if (x && ["publishing", "processing"].includes(x.status) && !waitingOnFb) throw err("This reel is being sent to Facebook right now. Wait a minute.");
  // Uploaded and waiting for its time on Facebook: cancel it there too, or it would still go out.
  if (waitingOnFb && x!.fb_video_id && x!.token) await deleteVideo(x!.fb_video_id, decrypt(x!.token)).catch((e) => { throw err(`Facebook did not cancel the reel: ${e.message}`); });
  await q(`DELETE FROM remake_posts WHERE id::text=$1 AND remake_id=$2`, [postId, remakeId]);
}

/** Pages: country and automation rules (admin). */
export async function updatePage(id: string, b: any) {
  const n = (v: any, min: number, max: number) => (v === undefined || v === "" ? undefined : Math.min(max, Math.max(min, Math.round(Number(v)))));
  const fields: Record<string, unknown> = {
    market: isMarket(b.market) ? b.market : undefined,
    auto_link: typeof b.auto_link === "boolean" ? b.auto_link : undefined,
    threshold: n(b.threshold, 100, 100_000_000),
    max_per_day: n(b.max_per_day, 1, 30),
    gap_minutes: n(b.gap_minutes, 10, 1440),
    track_days: n(b.track_days, 1, 14),
    link_after_min: b.link_after_min === "" || b.link_after_min === null ? null : n(b.link_after_min, 1, 1440),
    token: b.disconnect ? null : undefined,
    paused_at: b.pause === true ? new Date().toISOString() : undefined,
    paused_reason: b.pause === true ? "paused by hand" : undefined,
    // Owner: the agent whose reels go on this page ("admin" = the admin's own reels).
    created_by: typeof b.owner === "string" && b.owner ? b.owner : undefined,
    post_mode: b.post_mode === "api" || b.post_mode === "manual" ? b.post_mode : undefined,
  };
  // Admin invitation: the agent says he sent it (invite: true / false), the admin says he accepted it.
  if (b.invite === true) await q(`UPDATE fb_pages SET admin_invited_at=now(), admin_accepted_at=NULL, admin_profile=COALESCE(admin_profile, $2) WHERE id::text=$1 AND token IS NULL`, [id, b.adminName || null]);
  if (b.invite === false) await q(`UPDATE fb_pages SET admin_invited_at=NULL, admin_accepted_at=NULL WHERE id::text=$1`, [id]);
  if (b.invite_accepted === true) await q(`UPDATE fb_pages SET admin_accepted_at=now(), admin_invited_at=COALESCE(admin_invited_at, now()) WHERE id::text=$1`, [id]);
  // Accepted on Facebook: the page is now on the admin's profile, so it can be connected right away.
  if (b.invite_accepted === true) await syncProfiles(true).catch(() => []);
  if (b.post_mode === "default") await q(`UPDATE fb_pages SET post_mode=NULL WHERE id::text=$1`, [id]);
  if (fields.created_by && fields.created_by !== "admin" && !(await one(`SELECT 1 FROM users WHERE id::text = $1`, [fields.created_by]))) throw err("Unknown agent");
  // Resume: views are counted again only from now on.
  if (b.pause === false) await q(`UPDATE fb_pages SET paused_at=NULL, paused_reason=NULL, resumed_at=now() WHERE id::text=$1`, [id]);
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined || (k === "token" && b.disconnect) || (k === "link_after_min" && (b.link_after_min === "" || b.link_after_min === null)));
  if (!keys.length) return;
  await q(`UPDATE fb_pages SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(", ")} WHERE id::text=$1`, [id, ...keys.map((k) => fields[k] ?? null)]);
}

export const cleanTags = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map((t) => String(t).trim().toLowerCase().replace(/^#/, "").slice(0, 30)).filter(Boolean))].slice(0, 12) : [];
