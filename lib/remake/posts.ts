// Facebook pages, "posted on" records, and the duplicate checks that keep one reel on one page.
import { one, q } from "@/lib/db";
import type { CurrentUser } from "@/lib/currentUser";
import { isMarket } from "./markets";

const err = (message: string, status = 400, extra?: object) => Object.assign(new Error(message), { status, ...extra });

/** The work stage, derived from what was done (no manual bookkeeping). */
export const STAGE_SQL = `CASE
  WHEN r.skipped THEN 'skipped'
  WHEN EXISTS (SELECT 1 FROM remake_posts x WHERE x.remake_id = r.id AND x.link_posted_at IS NOT NULL) THEN 'viral'
  WHEN EXISTS (SELECT 1 FROM remake_posts x WHERE x.remake_id = r.id) THEN 'posted'
  WHEN r.final_path IS NOT NULL OR (r.voice_mode = 'in_model' AND r.video_path IS NOT NULL) THEN 'ready'
  ELSE 'progress' END`;

export const listPages = () =>
  q(`SELECT p.id, p.name, p.market, p.url, p.created_by,
            (SELECT count(*)::int FROM remake_posts x WHERE x.page_id = p.id) AS posts,
            (SELECT count(*)::int FROM remake_posts x WHERE x.page_id = p.id AND x.link_posted_at IS NOT NULL) AS viral
       FROM fb_pages p ORDER BY p.market, p.name`);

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
export async function addPost(u: CurrentUser, remake: { id: string; market: string }, b: { pageId?: string; reelUrl?: string; force?: boolean }) {
  const page = await one<{ id: string; name: string; market: string }>(`SELECT id, name, market FROM fb_pages WHERE id::text = $1`, [String(b.pageId || "")]);
  if (!page) throw err("Choose the Facebook page");
  const reelUrl = String(b.reelUrl || "").trim() || null;
  if (reelUrl && !/^https?:\/\//i.test(reelUrl)) throw err("The reel link must start with https://");
  const posts = await postsFor(remake.id);
  if (posts.some((x: any) => x.page_id === page.id)) throw err(`Already marked as posted on ${page.name}`, 400);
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
  await q(`INSERT INTO remake_posts(remake_id, page_id, page_name, reel_url, posted_by) VALUES ($1,$2,$3,$4,$5)`, [remake.id, page.id, page.name, reelUrl, u.uid]);
}

export async function updatePost(remakeId: string, postId: string, b: { link?: boolean; reelUrl?: string }) {
  if (typeof b.link === "boolean") await q(`UPDATE remake_posts SET link_posted_at = CASE WHEN $3 THEN now() END WHERE id::text=$1 AND remake_id=$2`, [postId, remakeId, b.link]);
  if (typeof b.reelUrl === "string") {
    const url = b.reelUrl.trim() || null;
    if (url && !/^https?:\/\//i.test(url)) throw err("The reel link must start with https://");
    await q(`UPDATE remake_posts SET reel_url=$3 WHERE id::text=$1 AND remake_id=$2`, [postId, remakeId, url]);
  }
}

export const removePost = (remakeId: string, postId: string) => q(`DELETE FROM remake_posts WHERE id::text=$1 AND remake_id=$2`, [postId, remakeId]);

export const cleanTags = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map((t) => String(t).trim().toLowerCase().replace(/^#/, "").slice(0, 30)).filter(Boolean))].slice(0, 12) : [];
