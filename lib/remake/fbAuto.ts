// Automatic Facebook posting for remakes:
//  1. publish the reel at its time slot (spaced out per page),
//  2. post the ingredients comment,
//  3. read the plays every hour for a few days,
//  4. past the page's threshold, edit the comment to add the recipe link (or wait for the admin's OK).
import { one, q } from "@/lib/db";
import { abs } from "@/lib/storage";
import { decrypt, encrypt } from "@/lib/secrets";
import { MetaError, comment, editComment, graph, longLived, managedPages, publishReel, reelPlays, reelState, scrapeUrl, setReelThumbnail, videoIdFromUrl } from "@/lib/meta";
import { getRemake } from "./store";
import { ensureCover } from "./cover";
import { captionComment, captionDescription, captionLinkComment } from "./comment";
import { templateText } from "./commentTemplates";
import { getIntegrations } from "@/lib/settings";

const HOUR = 3600_000;

/** Posting by hand (To post page) until the Meta app is Live: reels and comments made by an app in Development mode stay hidden from the public. */
export const manualMode = async () => (await getIntegrations()).fbMode !== "api";

/**
 * SQL (page alias p): this page is posted by the Meta app. Each page has its own choice (post_mode),
 * else the Settings default; it must also be connected with a working token. Otherwise: by hand.
 */
export const PAGE_AUTO = `(COALESCE(p.post_mode, (SELECT value->>'fbMode' FROM app_settings WHERE key='integrations'), 'manual') = 'api' AND p.token IS NOT NULL AND p.token_error IS NULL)`;
/** Page connected with a working token (the Meta app can post there). */
export const PAGE_CONNECTED = `(p.token IS NOT NULL AND p.token_error IS NULL)`;
/** This post goes out through the Meta app: its page is automatic, or the agent chose "auto" for this one reel. Needs alias x = remake_posts. */
/** Page made by an agent (not one of the admin's own pages). Needs alias p = fb_pages. */
export const AGENT_PAGE = `EXISTS (SELECT 1 FROM users us WHERE us.id::text = p.created_by)`;
/** An agent's page that is not connected yet: nobody posts on it until the admin accepts the invitation and connects it —
 *  unless the page is set to "by hand": then the agent posts it himself and pastes the reel link. */
export const PAGE_LOCKED = `(${AGENT_PAGE} AND NOT ${PAGE_CONNECTED} AND p.post_mode IS DISTINCT FROM 'manual')`;
/** Where the admin is for an agent's page: 'invited' (invitation not accepted), 'accepted' (to connect) or null. */
export const INVITE_STATE = `(CASE WHEN p.admin_accepted_at IS NOT NULL THEN 'accepted' WHEN p.admin_invited_at IS NOT NULL THEN 'invited' ELSE
   (SELECT CASE WHEN e->>'admin_accepted_at' IS NOT NULL THEN 'accepted' WHEN e->>'admin_invited_at' IS NOT NULL THEN 'invited' END
      FROM page_kits k, jsonb_array_elements(k.pages) e WHERE e->>'fb_page_id' = p.id::text LIMIT 1) END)`;
export const LOCKED_MSG = "This page is not connected yet: switch it to \"By hand\" to post it yourself, or wait until the admin connects it";
export const POST_AUTO = `((x.auto_publish OR ${PAGE_AUTO}) AND NOT x.by_hand AND ${PAGE_CONNECTED})`;

/** Save the pages a person manages (with their page tokens). Existing pages are matched by Facebook id, then by name. */
export async function importPages(userToken: string, alreadyLong = false) {
  const token = alreadyLong ? userToken : await longLived(userToken).catch(() => userToken);
  const me = await graph("GET", "/me", { fields: "id,name", access_token: token }).catch(() => ({ id: "", name: "" }));
  // Keep the profile's token: new pages it gets later are connected by themselves (syncProfiles).
  if (me.id) await q(`INSERT INTO fb_profiles(fb_user_id, name, token) VALUES ($1,$2,$3)
    ON CONFLICT (fb_user_id) DO UPDATE SET name=EXCLUDED.name, token=EXCLUDED.token, connected_at=now(), error=NULL`, [me.id, me.name || null, encrypt(token)]);
  const pages = await managedPages(token);
  if (!pages.length) throw new MetaError("No Facebook page found for this account. Make sure you chose your pages in the Facebook window.");
  let added = 0, updated = 0;
  for (const p of pages) {
    const hit = await one<{ id: string }>(`SELECT id FROM fb_pages WHERE fb_page_id=$1 OR (fb_page_id IS NULL AND lower(name)=lower($2)) ORDER BY (fb_page_id=$1) DESC NULLS LAST LIMIT 1`, [p.id, p.name]);
    if (hit) {
      await q(`UPDATE fb_pages SET fb_page_id=$2, token=$3, connected_at=now(), connected_by=$4, token_error=NULL WHERE id=$1`, [hit.id, p.id, encrypt(p.access_token), me.name || null]);
      updated++;
    } else {
      await q(`INSERT INTO fb_pages(name, market, url, created_by, fb_page_id, token, connected_at, connected_by) VALUES ($1,'us',$2,'admin',$3,$4,now(),$5)`,
        [p.name, `https://www.facebook.com/${p.id}`, p.id, encrypt(p.access_token), me.name || null]);
      added++;
    }
  }
  return { added, updated, profile: me.name || "", pages: pages.map((p) => p.name) };
}

/**
 * Pages added later to a connected profile (an agent's new page, once the invitation is accepted):
 * read each saved profile's pages again and connect the new ones. No Facebook login needed.
 * Runs every 10 minutes, and right after the admin presses Accepted. Returns the newly connected pages.
 */
export async function syncProfiles(force = false) {
  const profiles = await q<any>(`SELECT * FROM fb_profiles WHERE error IS NULL ${force ? "" : "AND (synced_at IS NULL OR synced_at < now() - interval '10 minutes')"}`);
  // Only worth it while an accepted page waits to be connected (invitation accepted, page still without token):
  // a page whose invitation is not accepted yet is not on the profile, so asking Facebook would be a wasted call.
  if (!force && !(await one(`SELECT 1 FROM fb_pages p WHERE p.token IS NULL AND ${INVITE_STATE} = 'accepted' LIMIT 1`))) return [];
  const connected: string[] = [];
  for (const pr of profiles) {
    await q(`UPDATE fb_profiles SET synced_at=now() WHERE fb_user_id=$1`, [pr.fb_user_id]);
    try {
      const before = await q<{ fb_page_id: string }>(`SELECT fb_page_id FROM fb_pages WHERE token IS NOT NULL AND fb_page_id IS NOT NULL`);
      const known = new Set(before.map((x) => x.fb_page_id));
      const token = decrypt(pr.token);
      const pages = await managedPages(token);
      for (const p of pages.filter((x) => !known.has(x.id))) {
        // Same name already used by another connected page: leave it (the admin sorts it out with Connect).
        if (await one(`SELECT 1 FROM fb_pages WHERE lower(name)=lower($1) AND fb_page_id IS NOT NULL AND fb_page_id<>$2 AND token IS NOT NULL`, [p.name, p.id])) continue;
        const hit = await one<{ id: string }>(`SELECT id FROM fb_pages WHERE fb_page_id=$1 OR (fb_page_id IS NULL AND lower(name)=lower($2)) ORDER BY (fb_page_id=$1) DESC NULLS LAST LIMIT 1`, [p.id, p.name]);
        if (hit) await q(`UPDATE fb_pages SET fb_page_id=$2, token=$3, connected_at=now(), connected_by=$4, token_error=NULL WHERE id=$1`, [hit.id, p.id, encrypt(p.access_token), pr.name]);
        else await q(`INSERT INTO fb_pages(name, market, url, created_by, fb_page_id, token, connected_at, connected_by) VALUES ($1,'us',$2,'admin',$3,$4,now(),$5)`,
          [p.name, `https://www.facebook.com/${p.id}`, p.id, encrypt(p.access_token), pr.name]);
        connected.push(p.name);
      }
    } catch (e: any) {
      // 190: the profile's token expired (about 60 days) or was removed: the admin presses Connect once again.
      if (e instanceof MetaError && (e.code === 190 || e.code === 102)) await q(`UPDATE fb_profiles SET error=$2 WHERE fb_user_id=$1`, [pr.fb_user_id, String(e.message).slice(0, 300)]);
      console.error(`[fb] sync ${pr.name}: ${e.message}`);
    }
  }
  if (connected.length) console.log(`[fb] new pages connected by themselves: ${connected.join(", ")}`);
  return connected;
}

/** Facebook error 190 = the page token no longer works (password changed, app removed, profile blocked…). */
async function tokenBroken(pageId: string | null, e: any) {
  if (pageId && e instanceof MetaError && (e.code === 190 || e.code === 102)) {
    await q(`UPDATE fb_pages SET token_error=$2 WHERE id=$1`, [pageId, String(e.message).slice(0, 300)]);
    return true;
  }
  return false;
}

async function pageOf(id: string) {
  const p = await one<any>(`SELECT * FROM fb_pages WHERE id::text=$1`, [id]);
  if (!p) throw new MetaError("Page not found", undefined, 404);
  return { ...p, token: decrypt(p.token) };
}

/** First free time at or after `wanted` that keeps the page's gap and its maximum per 24 hours. */
export async function freeSlot(pageId: string, wanted: Date, excludePostId?: string, maxPerDay?: number) {
  const p = await pageOf(pageId);
  const rows = await q<{ t: Date }>(
    `SELECT COALESCE(scheduled_at, posted_at) AS t FROM remake_posts
      WHERE page_id=$1 AND status IN ('scheduled','publishing','processing','published','manual') AND ($2::text IS NULL OR id::text <> $2)
        AND COALESCE(scheduled_at, posted_at) > $3::timestamptz - interval '1 day'`,
    [pageId, excludePostId || null, wanted.toISOString()],
  );
  const times = rows.map((r) => new Date(r.t).getTime()).sort((a, b) => a - b);
  const gap = Math.max(10, p.gap_minutes) * 60_000;
  const max = Math.min(30, Math.max(1, p.max_per_day), maxPerDay || 30); // Meta allows 30 API reels per page per 24 h
  let t = Math.max(wanted.getTime(), Date.now());
  for (let i = 0; i < 500; i++) {
    const near = times.filter((x) => Math.abs(x - t) < gap);
    if (near.length) { t = Math.max(...near) + gap; continue; }
    const inDay = times.filter((x) => x > t - 24 * HOUR && x <= t);
    if (inDay.length >= max) { t = inDay[0] + 24 * HOUR + 60_000; continue; }
    break;
  }
  return new Date(t);
}

/** Schedule an automatic post. Returns the time it will go out. */
export async function schedulePost(remakeId: string, pageId: string, uid: string, wanted?: string, maxPerDay?: number,
  opts: { autoPublish?: boolean; byHand?: boolean; linkViews?: number | null; exact?: boolean; linkAfterMin?: number | null; commentTpl?: string | null; linkTpl?: string | null } = {}) {
  const p = await pageOf(pageId);
  if (p.paused_at) throw new MetaError(`The page "${p.name}" is paused (${p.paused_reason || "low views"}). Choose another page or resume it on the Dashboard.`);
  const r = await getRemake(remakeId);
  if (!r.final_path && !r.video_path) throw new MetaError("Make the video first");
  if (!r.caption) throw new MetaError("The Facebook description is not written yet");
  // exact: a campaign publish time already checked free (no move for the page's gap).
  const at = opts.exact && wanted ? new Date(wanted) : await freeSlot(pageId, wanted ? new Date(wanted) : new Date(), undefined, maxPerDay);
  await q(`INSERT INTO remake_posts(remake_id, page_id, page_name, posted_by, status, scheduled_at, auto_publish, by_hand, link_views, link_after_min, comment_tpl, link_tpl)
            VALUES ($1,$2,$3,$4,'scheduled',$5,$6,$7,$8,$9,$10,$11)`,
    [remakeId, pageId, p.name, uid, at.toISOString(), !!opts.autoPublish, !!opts.byHand, opts.linkViews ?? null, opts.linkAfterMin ?? null, opts.commentTpl || null, opts.linkTpl || null]);
  return at;
}

/** The link comment (tease + link + like line) above the ingredients. */
export async function linkMessage(remakeId: string, tplId?: string | null) {
  const r = await getRemake(remakeId);
  const url = (r.plan as any)?.article_url;
  if (!url || !r.caption) return null;
  // Only the secret and the link: it replaces the ingredients comment (the full recipe is on the website).
  return captionLinkComment(r.market, { ...r.caption, dish: r.plan?.dish } as any, url, await templateText("link", r.market, tplId));
}

/** Add the recipe link now: edit the platform's comment, or post a new comment when there is none (manual posts). */
export async function addLinkNow(postId: string) {
  const x = await one<any>(`SELECT * FROM remake_posts WHERE id::text=$1`, [postId]);
  if (!x) throw new MetaError("Not found", undefined, 404);
  const p = x.page_id ? await pageOf(x.page_id) : null;
  if (!p?.token) throw new MetaError("This page is not connected to Facebook: add the link comment by hand, then tick the box.");
  const msg = await linkMessage(x.remake_id, x.link_tpl);
  if (!msg) {
    await q(`UPDATE remake_posts SET link_state='no_link' WHERE id=$1`, [x.id]);
    throw new MetaError("No website link yet: publish the recipe on the website first.");
  }
  if (!x.fb_video_id) throw new MetaError("The reel link is missing: paste the reel link on the post first.");
  // Facebook reads the recipe page again first, so the preview shows its picture and title.
  const url = ((await getRemake(x.remake_id)).plan as any)?.article_url;
  if (url) await scrapeUrl(url, p.token);
  // Edit the ingredients comment: it becomes the secret + link comment (no second comment).
  if (x.fb_comment_id) await editComment(x.fb_comment_id, p.token, msg);
  else await q(`UPDATE remake_posts SET fb_comment_id=$2 WHERE id=$1`, [x.id, await comment(x.fb_video_id, p.token, msg)]);
  await q(`UPDATE remake_posts SET link_posted_at=now(), link_state='posted' WHERE id=$1`, [x.id]);
}

/** A manual post with a reel link on a connected page gets its views tracked too. */
export async function linkManualPost(postId: string, reelUrl: string | null) {
  const id = videoIdFromUrl(reelUrl);
  await q(`UPDATE remake_posts SET fb_video_id=$2 WHERE id::text=$1 AND status='manual'`, [postId, id]);
}

/** The Facebook profile that reads the views: the page admin set in Settings, else the profile that connected most pages. */
export async function viewsProfile(): Promise<{ name: string; url: string } | null> {
  const st = await getIntegrations();
  const a = st.pageAdmins[0] || st.pageAdmin;
  if (a?.name) return { name: a.name, url: a.url || "" };
  const r = await one<{ connected_by: string }>(
    `SELECT connected_by FROM fb_pages WHERE connected_by IS NOT NULL AND token IS NOT NULL AND token_error IS NULL GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`);
  return r ? { name: r.connected_by, url: "" } : null;
}

/** Posted by hand: the agent pasted the reel link. Views are then tracked like any reel. */
export async function markPostedByHand(postId: string, reelUrl: string) {
  const url = String(reelUrl || "").trim();
  if (!/^https?:\/\/([a-z0-9-]+\.)*(facebook\.com|fb\.watch)\//i.test(url)) throw new MetaError("Paste the reel link from Facebook (https://www.facebook.com/reel/…)", undefined, 400);
  const lock = await one<{ locked: boolean }>(`SELECT ${PAGE_LOCKED} AS locked FROM remake_posts x JOIN fb_pages p ON p.id = x.page_id WHERE x.id::text=$1`, [postId]);
  if (lock?.locked) throw new MetaError(LOCKED_MSG, undefined, 409);
  const r = await one<any>(
    `UPDATE remake_posts SET status='manual', posted_at=now(), reel_url=$2, fb_video_id=$3, error=NULL
      WHERE id::text=$1 AND status IN ('scheduled','failed') RETURNING id`, [postId, url, videoIdFromUrl(url)]);
  if (!r) throw new MetaError("This reel is not waiting to be posted any more", undefined, 409);
}

/** Views typed by the agent (pages not connected to the API). Past the page goal, the reel asks for its link comment. */
export async function setViewsByHand(postId: string, plays: number) {
  const n = Math.round(Number(plays));
  if (!Number.isFinite(n) || n < 0 || n > 2_000_000_000) throw new MetaError("Type the number of views", undefined, 400);
  await q(
    `UPDATE remake_posts x SET plays=$2, plays_checked_at=now(),
            link_state = CASE WHEN x.link_posted_at IS NULL AND $2 >= COALESCE(x.link_views, p.threshold, 10000) THEN 'pending' ELSE x.link_state END
       FROM fb_pages p WHERE x.id::text=$1 AND p.id = x.page_id AND x.status IN ('published','manual')`, [postId, n]);
}

/** The agent added the link comment by hand. */
/** The agent sends this one reel with the Meta app now, instead of posting it by hand. */
export async function publishAutoNow(postId: string) {
  const ok = await one<{ id: string }>(
    `UPDATE remake_posts x SET auto_publish=true, by_hand=false, status='scheduled', scheduled_at=GREATEST(x.scheduled_at, now()), attempts=0, error=NULL
       FROM fb_pages p WHERE p.id = x.page_id AND x.id::text=$1 AND x.status IN ('scheduled','failed') AND ${PAGE_CONNECTED} RETURNING x.id`, [postId]);
  if (!ok) throw Object.assign(new Error("Connect this page to Facebook first (Dashboard → Facebook pages)"), { status: 400 });
}

export async function markLinkDone(postId: string) {
  await q(`UPDATE remake_posts SET link_posted_at=now(), link_state='posted' WHERE id::text=$1`, [postId]);
}

// ---------------------------------------------------------------- worker tick (every minute)

/** Reels go up this many minutes before their time, and Facebook publishes them on the dot (needs at least 10 min ahead). */
const AHEAD_MIN = 30;
const EARLY_MIN = 12;

async function publishDue() {
  for (let i = 0; i < 3; i++) {
    const x = await one<any>(
      `UPDATE remake_posts SET status='publishing', attempts=attempts+1, error=NULL
        WHERE id = (SELECT x.id FROM remake_posts x JOIN fb_pages p ON p.id = x.page_id WHERE x.status='scheduled'
          AND (x.scheduled_at <= now() OR (NOT x.no_early AND x.scheduled_at BETWEEN now() + interval '${EARLY_MIN} minutes' AND now() + interval '${AHEAD_MIN} minutes')) AND (p.paused_at IS NULL OR x.auto_publish) AND ${POST_AUTO} ORDER BY x.scheduled_at FOR UPDATE OF x SKIP LOCKED LIMIT 1)
        RETURNING *`,
    );
    if (!x) return;
    try {
      const p = await pageOf(x.page_id);
      const r = await getRemake(x.remake_id);
      const file = r.final_path || r.video_path;
      if (!p.token || !p.fb_page_id) throw new MetaError("The page is not connected to Facebook");
      if (!file || !r.caption) throw new MetaError("The video or the Facebook description is missing");
      // Still ahead of its time: upload now and let Facebook publish it exactly at the planned time.
      const at = new Date(x.scheduled_at);
      const ahead = at.getTime() - Date.now() > (EARLY_MIN - 2) * 60_000 ? at : undefined;
      const { videoId, aiLabel } = await publishReel(p.fb_page_id, p.token, abs(file), captionDescription(r.caption), ahead);
      await q(`UPDATE remake_posts SET status='processing', fb_video_id=$2, error=$3, uploaded_at=now(), fb_scheduled_for=$4 WHERE id=$1`,
        [x.id, videoId, aiLabel === true ? null : `The AI info label could not be added (${String(aiLabel).slice(0, 200)}): add it on Facebook (edit the reel)`, ahead?.toISOString() || null]);
      console.log(`[fb] reel ${videoId} sent to ${p.name}${ahead ? ` (Facebook publishes it at ${ahead.toISOString()})` : ""}`);
    } catch (e: any) {
      if (String(e.message).startsWith("SCHEDULE_REFUSED")) {
        // Facebook would not schedule it: post it at the planned time instead.
        await q(`UPDATE remake_posts SET status='scheduled', no_early=true, attempts=GREATEST(attempts-1, 0), error=NULL WHERE id=$1`, [x.id]);
        console.warn(`[fb] scheduling refused, will post at the time: ${e.message}`);
        continue;
      }
      if (await tokenBroken(x.page_id, e)) {
        await q(`UPDATE remake_posts SET status='scheduled', scheduled_at=now() + interval '1 hour', error=$2 WHERE id=$1`, [x.id, "The page must be reconnected (Dashboard → Facebook pages)"]);
        continue;
      }
      const retry = x.attempts < 3 && !(e instanceof MetaError && /not connected|missing/.test(e.message));
      await q(`UPDATE remake_posts SET status=$2, error=$3, scheduled_at=CASE WHEN $2='scheduled' THEN now() + interval '15 minutes' ELSE scheduled_at END WHERE id=$1`,
        [x.id, retry ? "scheduled" : "failed", String(e.message).slice(0, 500)]);
      console.error(`[fb] publish failed: ${e.message}`);
    }
  }
}

async function finishProcessing() {
  const rows = await q<any>(`SELECT x.*, p.token FROM remake_posts x JOIN fb_pages p ON p.id = x.page_id WHERE x.status='processing' LIMIT 10`);
  for (const x of rows) {
    const token = decrypt(x.token);
    // Scheduled on Facebook: nothing to check (no comment, no cover) before its time.
    if (x.fb_scheduled_for && new Date(x.fb_scheduled_for).getTime() > Date.now()) continue;
    try {
      const state = await reelState(x.fb_video_id, token);
      if (state === "processing") {
        if (Date.now() - new Date(x.fb_scheduled_for || x.scheduled_at || x.posted_at).getTime() > 2 * HOUR) throw new MetaError("Facebook is still processing the reel after 2 hours");
        continue;
      }
      if (state.startsWith("error")) throw new MetaError(`Facebook: ${state.slice(7)}`);
      const r = await getRemake(x.remake_id);
      // Cover = the first image of the video, so the page grid never shows a random frame with a caption.
      const cover = await ensureCover(r).catch(() => null);
      const coverErr = cover ? await setReelThumbnail(x.fb_video_id, token, abs(cover)).then(() => null, (e: any) => `The cover could not be set (${String(e.message).slice(0, 160)}): change it on Facebook`) : null;
      let commentId: string | null = null;
      if (r.caption) commentId = await comment(x.fb_video_id, token, captionComment(r.market, { ...r.caption, dish: r.plan?.dish } as any, await templateText("ingredients", r.market, x.comment_tpl))).catch((e) => { console.error(`[fb] comment failed: ${e.message}`); return null; });
      await q(`UPDATE remake_posts SET status='published', posted_at=now(), fb_comment_id=$2, reel_url=COALESCE(reel_url, $3), error=$4 WHERE id=$1`,
        [x.id, commentId, `https://www.facebook.com/reel/${x.fb_video_id}`,
          [!commentId && "Posted, but the ingredients comment failed: add it by hand", coverErr, x.error].filter(Boolean).join(" · ") || null]);
      console.log(`[fb] reel ${x.fb_video_id} published`);
    } catch (e: any) {
      await q(`UPDATE remake_posts SET status='failed', error=$2 WHERE id=$1`, [x.id, String(e.message).slice(0, 500)]);
    }
  }
}

async function trackViews() {
  const rows = await q<any>(
    `UPDATE remake_posts x SET plays_checked_at=now()
       FROM fb_pages p
      WHERE x.id IN (
        SELECT x2.id FROM remake_posts x2 JOIN fb_pages p2 ON p2.id = x2.page_id
         WHERE x2.fb_video_id IS NOT NULL AND p2.token IS NOT NULL AND p2.token_error IS NULL AND x2.status IN ('published','manual')
           AND x2.posted_at > now() - make_interval(days => p2.track_days)
           AND (x2.plays_checked_at IS NULL OR x2.plays_checked_at < now() - interval '55 minutes')
         ORDER BY x2.plays_checked_at NULLS FIRST LIMIT 25 FOR UPDATE OF x2 SKIP LOCKED)
        AND p.id = x.page_id
      RETURNING x.*, p.token, COALESCE(x.link_views, p.threshold, 10000) AS threshold, COALESCE(x.link_after_min, p.link_after_min) AS after_min, p.auto_link, ${POST_AUTO} AS page_auto`,
  );
  for (const x of rows) {
    try {
      const plays = await reelPlays(x.fb_video_id, decrypt(x.token));
      if (plays === null) continue;
      await q(`UPDATE remake_posts SET plays=$2 WHERE id=$1`, [x.id, plays]);
      if (x.after_min != null) continue; // link by time (linkByTime), not by views
      if (plays < x.threshold || x.link_posted_at) continue;
      if (x.link_state === "pending" && !(x.auto_link && x.page_auto)) continue; // waits for an OK by hand
      if (x.auto_link && x.page_auto) {
        await addLinkNow(x.id).then(() => console.log(`[fb] link added on ${x.page_name} (${plays} plays)`))
          .catch(async (e) => { await q(`UPDATE remake_posts SET link_state=COALESCE(link_state,'pending'), error=$2 WHERE id=$1`, [x.id, e.message]); });
      } else {
        await q(`UPDATE remake_posts SET link_state='pending' WHERE id=$1`, [x.id]);
      }
    } catch (e: any) {
      await tokenBroken(x.page_id, e);
      console.error(`[fb] views failed for ${x.fb_video_id}: ${e.message}`);
    }
  }
}

/** Link by time: X minutes after the reel is posted, the link comment goes up (or waits for the agent on a page posted by hand). */
async function linkByTime() {
  const rows = await q<any>(
    `SELECT x.id, x.page_name, x.fb_video_id, p.auto_link, (p.token IS NOT NULL AND p.token_error IS NULL) AS connected, ${POST_AUTO} AS page_auto
       FROM remake_posts x JOIN fb_pages p ON p.id = x.page_id
      WHERE x.status IN ('published','manual') AND x.link_posted_at IS NULL AND x.link_state IS DISTINCT FROM 'pending' AND x.link_state IS DISTINCT FROM 'no_link'
        AND COALESCE(x.link_after_min, p.link_after_min) IS NOT NULL
        AND x.posted_at <= now() - make_interval(mins => COALESCE(x.link_after_min, p.link_after_min))
        AND x.posted_at > now() - interval '3 days'
      ORDER BY x.posted_at LIMIT 25`);
  for (const x of rows) {
    // Posted by the Meta app on a connected page set to add the link automatically: the platform adds it itself.
    if (x.connected && x.page_auto && x.auto_link && x.fb_video_id) {
      await addLinkNow(x.id).then(() => console.log(`[fb] link added on ${x.page_name} (by time)`))
        .catch(async (e) => { await q(`UPDATE remake_posts SET link_state='pending', error=$2 WHERE id=$1`, [x.id, String(e.message).slice(0, 300)]); });
    } else {
      // Posted by hand: it shows in the agent's To post → add the link.
      await q(`UPDATE remake_posts SET link_state='pending' WHERE id=$1`, [x.id]);
    }
  }
}

export async function fbTick() {
  for (const step of [() => syncProfiles(), publishDue, finishProcessing, linkByTime, trackViews]) {
    await step().catch((e) => console.error(`[fb] ${step.name}: ${e.message}`));
  }
}
