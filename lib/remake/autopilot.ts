// Autopilot: uploaded viral videos go through every step by themselves and get posted.
//   plan → image → video → AI check → voice → Facebook text → website recipe → WordPress → Facebook page
// Every minute the worker looks at each running remake and starts what is missing (one step at a time),
// and starts new waiting remakes within the limits (hours, reels per day, at the same time, budget).
import { one, q } from "@/lib/db";
import { enqueueRemake } from "@/lib/jobs";
import { getIntegrations, type Integrations } from "@/lib/settings";
import { pokeSite, usableSites } from "@/lib/wpSites";
import { getRemake, setRemake, type RemakeRow } from "./store";
import { PAGE_LOCKED, freeSlot, schedulePost } from "./fbAuto";
import { campaignStats, defaultConfig, getCampaign, nextTimeSlot, reelFields, reelsPerPage, type Campaign, type CampaignConfig } from "./campaigns";

const MAX_TRIES = 3;
/** A page the Autopilot can post on: connected, token working, not paused. */
// A page takes reels unless it is paused. Pages set to automatic but not connected fall back to posting by hand.
const ACTIVE = `p.paused_at IS NULL`;

/** Local hour and the start of the local day, in the autopilot's time zone. */
function localNow(tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { hour: Number(parts.hour) % 24 };
}

const stop = (id: string, note: string) => setRemake(id, { autopilot: "stopped", auto_note: note.slice(0, 400) });

async function busy(id: string) {
  return !!(await one(`SELECT 1 FROM jobs WHERE remake_id=$1 AND status IN ('queued','running') LIMIT 1`, [id]));
}

/** Start one step, counting the tries: after 3 tries of the same step the remake stops for a human check. */
async function attempt(r: RemakeRow, step: string, start: () => Promise<void>) {
  const tries = { ...(r.auto_tries || {}) };
  tries[step] = (tries[step] || 0) + 1;
  if (tries[step] > MAX_TRIES) return stop(r.id, `${step}: failed ${MAX_TRIES} times${r.error ? ` (${r.error})` : ""}`);
  await setRemake(r.id, { auto_tries: tries, auto_note: `${step}…` });
  await start();
}

/** The active page of this country with the fewest reels in the last 24 h, where this video was never posted. */
// A reel goes only on its owner's pages: an agent's own pages, or for the admin's reels the pages no agent owns.
// A campaign with chosen pages posts only on those pages.
async function pickPage(r: { market: string; source_hash: string | null; owner_id?: string | null }, exceptPage?: string, only: string[] = []) {
  return (await eligiblePages(r, exceptPage, only))[0] || null;
}
async function eligiblePages(r: { market: string; source_hash: string | null; owner_id?: string | null }, exceptPage?: string, only: string[] = [], limit = 1) {
  return q<{ id: string; name: string }>(
    `SELECT p.id, p.name FROM fb_pages p
      WHERE p.market = $1 AND ${ACTIVE} AND NOT ${PAGE_LOCKED} AND ($3::uuid IS NULL OR p.id <> $3)
        AND (cardinality($5::text[]) = 0 OR p.id::text = ANY($5::text[]))
        -- admin: his own pages, or exactly the pages chosen in his campaign (agents' pages included)
        AND (CASE WHEN COALESCE($4, 'admin') = 'admin' THEN cardinality($5::text[]) > 0 OR NOT EXISTS (SELECT 1 FROM users us WHERE us.id::text = p.created_by) ELSE p.created_by = $4 END)
        AND NOT EXISTS (SELECT 1 FROM remake_posts x JOIN remakes o ON o.id = x.remake_id
                         WHERE x.page_id = p.id AND $2::text IS NOT NULL AND o.source_hash = $2)
      ORDER BY (SELECT count(*) FROM remake_posts x WHERE x.page_id = p.id AND COALESCE(x.scheduled_at, x.posted_at) > now() - interval '1 day'),
               (SELECT max(COALESCE(x.scheduled_at, x.posted_at)) FROM remake_posts x WHERE x.page_id = p.id) NULLS FIRST
      LIMIT $6`, [r.market, r.source_hash, exceptPage || null, r.owner_id || "admin", only, limit]);
}

/** WordPress site for this country that the remake's owner may use. */
async function pickSite(s: Integrations, r: RemakeRow, chosen?: string | null) {
  const owner = r.owner_id === "admin" ? { role: "admin", uid: "admin" } : { role: "agent", uid: r.owner_id };
  const sites = usableSites(owner as any, s.wpSites);
  // The campaign's site, if it chose one (and the owner may still use it); else the first site of the country.
  return (chosen && sites.find((w) => w.id === chosen)) || sites.find((w) => w.markets.includes(r.market)) || null;
}

/** Look at one running remake and start what is missing. */
/** The settings this reel follows: its campaign's, or the Settings defaults for a reel started by hand. */
async function configOf(r: RemakeRow): Promise<CampaignConfig> {
  const cid = (r as any).campaign_id as string | null;
  return (cid && (await getCampaign(cid))?.config) || (await defaultConfig());
}

async function advance(s: Integrations, id: string) {
  if (await busy(id)) return;
  const r = await getRemake(id);
  if (r.autopilot !== "running") return;
  const cfg = await configOf(r);
  const p: any = r.plan;

  // A reel link: wait for the download (the import job), stop if it failed.
  if (r.import_state === "pending") return setRemake(id, { auto_note: "downloading the reel…" });
  if (r.import_state === "failed") return stop(id, r.error || "The reel could not be downloaded");
  if (!p) return attempt(r, "plan", async () => { await setRemake(id, { status: "analyzing", error: null }); await enqueueRemake("remake_analyze", id); });
  if (!r.reference_path) return attempt(r, "image", async () => {
    await setRemake(id, { status: "image_generating", error: null, image_attempt: r.image_attempt + 1, provider_task: null });
    await enqueueRemake("remake_image", id);
  });
  if (!r.video_path) return attempt(r, "video", async () => {
    await setRemake(id, { status: "video_generating", error: null, video_attempt: r.video_attempt + 1, provider_task: null });
    await enqueueRemake("remake_video", id);
  });
  if (!r.review) return attempt(r, "check", () => enqueueRemake("remake_review", id).then(() => {}));
  // The AI check found a real problem: one new video with the corrected prompt, then a human decides.
  if (r.review.verdict === "regenerate") {
    if ((r.auto_tries?.redo || 0) >= 1) return stop(id, "The AI check found problems in the video twice: check it, then press Resume or post it by hand.");
    return attempt(r, "redo", async () => {
      await setRemake(id, {
        plan: { ...p, video_prompt: r.review!.fixed_video_prompt || p.video_prompt },
        status: "video_generating", error: null, video_attempt: r.video_attempt + 1, provider_task: null,
      });
      await enqueueRemake("remake_video", id);
    });
  }
  if (r.voice_mode === "elevenlabs" && !r.final_path) return attempt(r, "voice", () => enqueueRemake("remake_voice", id).then(() => {}));
  if (!r.caption) return attempt(r, "facebook text", () => enqueueRemake("remake_caption", id).then(() => {}));
  if (!p.website_recipe) return attempt(r, "website recipe", () => enqueueRemake("remake_recipe", id).then(() => {}));

  if (cfg.website) {
    const site = await pickSite(s, r, cfg.site);
    if (site && r.wp?.state !== "done") {
      if (r.wp?.state === "queued") {
        if (Date.now() - new Date(r.wp.at).getTime() > 2 * 3600_000) return stop(id, `The site ${site.name} did not pick up the recipe for 2 hours: check its plugin.`);
        // Ask the site again every 5 minutes (instant sync, plugin 1.2.0+).
        if (!r.wp.pokedAt || Date.now() - new Date(r.wp.pokedAt).getTime() > 5 * 60_000) {
          await setRemake(id, { wp: { ...r.wp, pokedAt: new Date().toISOString() } });
          pokeSite(site).catch(() => {});
        }
        return setRemake(id, { auto_note: `waiting for ${site.name}…` });
      }
      if (r.wp?.state === "error" && (r.auto_tries?.website || 0) >= MAX_TRIES) return stop(id, `WordPress: ${r.wp.error || "error"}`);
      return attempt(r, "website", () => enqueueRemake("remake_publish", id, { siteId: site.id }).then(() => {}));
    }
  }

  if (!cfg.facebook) return setRemake(id, { autopilot: "done", auto_note: "Ready (Facebook posting is off in this campaign)" });
  const posts = await q(`SELECT 1 FROM remake_posts WHERE remake_id=$1`, [id]);
  if (posts.length) return setRemake(id, { autopilot: "done", auto_note: "Scheduled on Facebook" });
  if (r.source_hash) {
    const dup = await one<{ page_name: string }>(
      `SELECT x.page_name FROM remake_posts x JOIN remakes o ON o.id = x.remake_id WHERE o.source_hash=$1 AND o.id <> $2 LIMIT 1`, [r.source_hash, id]);
    if (dup) return stop(id, `The same original video is already on the page "${dup.page_name}": not posted again.`);
  }
  // Publish times: the first free time of the campaign's pages (today, else the next days).
  if (cfg.times.length) {
    const pages = await eligiblePages(r, undefined, cfg.pages, 500);
    const slot = await nextTimeSlot(cfg, pages.map((p) => p.id));
    if (!slot) return stop(id, `No page of the campaign is free at its publish times (${cfg.times.join(", ")}).`);
    const name = pages.find((p) => p.id === slot.pageId)!.name;
    try {
      await schedulePost(id, slot.pageId, r.owner_id, slot.at.toISOString(), undefined,
        { autoPublish: cfg.posting === "auto", byHand: cfg.posting === "hand", linkViews: cfg.linkViews, exact: true, linkAfterMin: cfg.linkAfterMin, commentTpl: cfg.commentTpl, linkTpl: cfg.linkTpl });
      return setRemake(id, { autopilot: "done", auto_note: `Scheduled on ${name}: ${slot.at.toISOString()}` });
    } catch (e: any) { return stop(id, `Facebook: ${e.message}`); }
  }
  const page = await pickPage(r, undefined, cfg.pages);
  if (!page) return stop(id, cfg.pages.length ? `None of the campaign's pages can take this reel (paused, waiting for the admin, or it already has this video).`
    : `No active Facebook page of yours for this country (${r.market.toUpperCase()}). The admin can give you a page on the Dashboard.`);
  try {
    const at = await schedulePost(id, page.id, r.owner_id, undefined, cfg.perPage,
      { autoPublish: cfg.posting === "auto", byHand: cfg.posting === "hand", linkViews: cfg.linkViews, linkAfterMin: cfg.linkAfterMin, commentTpl: cfg.commentTpl, linkTpl: cfg.linkTpl });
    await setRemake(id, { autopilot: "done", auto_note: `Scheduled on ${page.name}: ${at.toISOString()}` });
  } catch (e: any) {
    await stop(id, `Facebook: ${e.message}`);
  }
}

/** Each running campaign starts its waiting reels within its own limits (hours, pages × reels per day, at the same time, budget). */
async function startCampaigns() {
  const cs = await q<Campaign>(`SELECT * FROM campaigns WHERE status='running' AND EXISTS (SELECT 1 FROM remakes r WHERE r.campaign_id = campaigns.id AND r.autopilot IN ('waiting','running'))`);
  for (const raw of cs) {
    const c = (await getCampaign(raw.id))!;
    const note = await startCampaign(c).catch((e) => `error: ${e.message}`);
    if (note !== c.note) await q(`UPDATE campaigns SET note=$2 WHERE id=$1`, [c.id, note]);
  }
}

/** Starts what this campaign may start now; returns why it waits (or null). */
async function startCampaign(c: Campaign): Promise<string | null> {
  const a = c.config;
  if (a.startAt && Date.parse(a.startAt) > Date.now()) return `Starts on ${a.startAt.slice(0, 16).replace("T", " ")}`;
  const { hour } = localNow(a.tz);
  const open = a.from < a.to ? hour >= a.from && hour < a.to : hour >= a.from || hour < a.to;
  const st = (await campaignStats([c.id], a.tz))[c.id];
  if (!st) return null;
  if (a.budgetTotal > 0 && st.cost >= a.budgetTotal) {
    await q(`UPDATE campaigns SET status='paused' WHERE id=$1`, [c.id]);
    return `Paused: total budget reached ($${st.cost.toFixed(2)} of $${a.budgetTotal})`;
  }
  if (a.budgetDay > 0 && st.cost_today >= a.budgetDay) return `Daily budget reached ($${st.cost_today.toFixed(2)}): continues tomorrow`;
  if (!open) return `Outside the hours (${a.from}:00–${a.to}:00)`;
  // Reels a day = active pages of the campaign × reels per page.
  let room = Infinity;
  if (a.facebook) {
    const pages = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM fb_pages p WHERE p.market = $1 AND ${ACTIVE} AND NOT ${PAGE_LOCKED}
          AND (CASE WHEN $2 = 'admin' THEN cardinality($3::text[]) > 0 OR NOT EXISTS (SELECT 1 FROM users us WHERE us.id::text = p.created_by) ELSE p.created_by = $2 END)
          AND (cardinality($3::text[]) = 0 OR p.id::text = ANY($3::text[]))`, [c.market, c.owner_id, a.pages]);
    if (!pages?.n) return "No active Facebook page for this campaign";
    room = pages.n * reelsPerPage(a) - st.today;
    if (room <= 0) return `Today's reels are all started (${pages.n} pages × ${reelsPerPage(a)}): continues tomorrow`;
  }
  let free = Math.min(a.parallel - st.running, room);
  if (free <= 0) return null;
  while (free-- > 0) {
    const r = await one<{ id: string }>(
      `UPDATE remakes SET autopilot='running', auto_started_at=now(), auto_note='starting…'
        WHERE id = (SELECT id FROM remakes WHERE campaign_id=$1 AND autopilot='waiting' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id`, [c.id]);
    if (!r) break;
    await setRemake(r.id, reelFields(a));
    console.log(`[campaign] ${c.name}: start ${r.id}`);
  }
  return null;
}

/** Per country: active pages, reels a day they can take, reels started today, and what is left. */
export async function capacity(tz: string, perPage: number) {
  const rows = await q<{ market: string; pages: number; started: number }>(
    `SELECT m.market,
            (SELECT count(*)::int FROM fb_pages p WHERE p.market = m.market AND ${ACTIVE}) AS pages,
            (SELECT count(*)::int FROM remakes r WHERE r.market = m.market AND r.auto_started_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS started
       FROM (SELECT DISTINCT market FROM fb_pages UNION SELECT DISTINCT market FROM remakes WHERE autopilot IS NOT NULL) m`, [tz]);
  return rows.map((c) => ({ ...c, perDay: c.pages * perPage, left: c.pages * perPage - c.started }));
}

/**
 * Low views (possible shadow ban): when the last N reels of a page, all older than 24 h, stayed under the
 * views minimum, the page is paused and its scheduled reels move to another active page of the country.
 */
async function pageHealth(s: Integrations) {
  const { healthReels: n, healthViews: min, perPage } = s.autopilot;
  if (!n || !min) return;
  const pages = await q<{ id: string; name: string; market: string; best: number; cnt: number }>(
    `SELECT p.id, p.name, p.market, max(t.plays)::int AS best, count(*)::int AS cnt
       FROM fb_pages p
       JOIN LATERAL (SELECT x.plays FROM remake_posts x
                      WHERE x.page_id = p.id AND x.plays IS NOT NULL AND x.posted_at < now() - interval '24 hours'
                        AND x.posted_at > COALESCE(p.resumed_at, '-infinity')
                      ORDER BY x.posted_at DESC LIMIT $1) t ON true
      WHERE ${ACTIVE}
      GROUP BY p.id HAVING count(*) >= $1 AND max(t.plays) < $2`, [n, min]);
  for (const p of pages) {
    const reason = `last ${p.cnt} reels under ${min} views (best ${p.best}): possible shadow ban`;
    await q(`UPDATE fb_pages SET paused_at=now(), paused_reason=$2 WHERE id=$1`, [p.id, reason]);
    console.log(`[health] paused ${p.name}: ${reason}`);
    const waiting = await q<{ id: string; remake_id: string; market: string; source_hash: string | null; owner_id: string }>(
      `SELECT x.id, x.remake_id, r.market, r.source_hash, r.owner_id FROM remake_posts x JOIN remakes r ON r.id = x.remake_id
        WHERE x.page_id=$1 AND x.status='scheduled'`, [p.id]);
    for (const w of waiting) {
      const other = await pickPage(w, p.id);
      if (!other) {
        await q(`UPDATE remake_posts SET status='failed', error=$2 WHERE id=$1`, [w.id, `The page ${p.name} was paused (low views) and there is no other active page for this country.`]);
        continue;
      }
      const at = await freeSlot(other.id, new Date(), w.id, perPage);
      await q(`UPDATE remake_posts SET page_id=$2, page_name=$3, scheduled_at=$4, error=$5 WHERE id=$1`,
        [w.id, other.id, other.name, at.toISOString(), `Moved from ${p.name} (paused: low views)`]);
    }
  }
}

export async function autopilotTick() {
  const s = await getIntegrations();
  await pageHealth(s).catch((e) => console.error(`[health] ${e.message}`));
  await startCampaigns().catch((e) => console.error(`[campaigns] start: ${e.message}`));
  // Running remakes keep going even outside the hours (a started reel is finished).
  for (const r of await q<{ id: string }>(`SELECT id FROM remakes WHERE autopilot='running' ORDER BY auto_started_at LIMIT 20`)) {
    await advance(s, r.id).catch((e) => console.error(`[autopilot] ${r.id}: ${e.message}`));
  }
}

/** Numbers for the Dashboard. */
export async function autopilotStatus(tz: string, perPage = 2) {
  const st = await one<any>(
    `SELECT (SELECT count(*)::int FROM remakes WHERE autopilot='waiting') AS waiting,
            (SELECT count(*)::int FROM remakes WHERE autopilot='running') AS running,
            (SELECT count(*)::int FROM remakes WHERE autopilot='stopped') AS stopped,
            (SELECT count(*)::int FROM remakes WHERE auto_started_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS today,
            (SELECT COALESCE(sum(e.cost_usd), 0)::float FROM usage_events e JOIN remakes r ON r.id = e.remake_id
              WHERE r.autopilot IS NOT NULL AND e.created_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS cost`, [tz]);
  return { ...st, markets: await capacity(tz, perPage) };
}
