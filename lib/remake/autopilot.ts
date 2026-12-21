// Autopilot: uploaded viral videos go through every step by themselves and get posted.
//   plan → image → video → AI check → voice → Facebook text → website recipe → WordPress → Facebook page
// Every minute the worker looks at each running remake and starts what is missing (one step at a time),
// and starts new waiting remakes within the limits (hours, reels per day, at the same time, budget).
import { one, q } from "@/lib/db";
import { enqueueRemake } from "@/lib/jobs";
import { getIntegrations, type Integrations } from "@/lib/settings";
import { usableSites } from "@/lib/wpSites";
import { getRemake, setRemake, type RemakeRow } from "./store";
import { schedulePost } from "./fbAuto";

const MAX_TRIES = 3;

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

/** The connected page of this country with the fewest reels in the last 24 h, where this video was never posted. */
async function pickPage(r: RemakeRow) {
  return one<{ id: string; name: string }>(
    `SELECT p.id, p.name FROM fb_pages p
      WHERE p.market = $1 AND p.token IS NOT NULL AND p.token_error IS NULL
        AND NOT EXISTS (SELECT 1 FROM remake_posts x JOIN remakes o ON o.id = x.remake_id
                         WHERE x.page_id = p.id AND $2::text IS NOT NULL AND o.source_hash = $2)
      ORDER BY (SELECT count(*) FROM remake_posts x WHERE x.page_id = p.id AND COALESCE(x.scheduled_at, x.posted_at) > now() - interval '1 day'),
               (SELECT max(COALESCE(x.scheduled_at, x.posted_at)) FROM remake_posts x WHERE x.page_id = p.id) NULLS FIRST
      LIMIT 1`, [r.market, r.source_hash]);
}

/** WordPress site for this country that the remake's owner may use. */
async function pickSite(s: Integrations, r: RemakeRow) {
  const owner = r.owner_id === "admin" ? { role: "admin", uid: "admin" } : { role: "agent", uid: r.owner_id };
  return usableSites(owner as any, s.wpSites).find((w) => w.markets.includes(r.market)) || null;
}

/** Look at one running remake and start what is missing. */
async function advance(s: Integrations, id: string) {
  if (await busy(id)) return;
  const r = await getRemake(id);
  if (r.autopilot !== "running") return;
  const p: any = r.plan;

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

  const a = s.autopilot;
  if (a.website) {
    const site = await pickSite(s, r);
    if (site && r.wp?.state !== "done") {
      if (r.wp?.state === "queued") {
        if (Date.now() - new Date(r.wp.at).getTime() > 2 * 3600_000) return stop(id, `The site ${site.name} did not pick up the recipe for 2 hours: check its plugin.`);
        return setRemake(id, { auto_note: `waiting for ${site.name}…` });
      }
      if (r.wp?.state === "error" && (r.auto_tries?.website || 0) >= MAX_TRIES) return stop(id, `WordPress: ${r.wp.error || "error"}`);
      return attempt(r, "website", () => enqueueRemake("remake_publish", id, { siteId: site.id }).then(() => {}));
    }
  }

  if (!a.facebook) return setRemake(id, { autopilot: "done", auto_note: "Ready (Facebook posting is off in Autopilot settings)" });
  const posts = await q(`SELECT 1 FROM remake_posts WHERE remake_id=$1`, [id]);
  if (posts.length) return setRemake(id, { autopilot: "done", auto_note: "Scheduled on Facebook" });
  if (r.source_hash) {
    const dup = await one<{ page_name: string }>(
      `SELECT x.page_name FROM remake_posts x JOIN remakes o ON o.id = x.remake_id WHERE o.source_hash=$1 AND o.id <> $2 LIMIT 1`, [r.source_hash, id]);
    if (dup) return stop(id, `The same original video is already on the page "${dup.page_name}": not posted again.`);
  }
  const page = await pickPage(r);
  if (!page) return stop(id, `No connected Facebook page for this country (${r.market.toUpperCase()}).`);
  try {
    const at = await schedulePost(id, page.id, r.owner_id);
    await setRemake(id, { autopilot: "done", auto_note: `Scheduled on ${page.name}: ${at.toISOString()}` });
  } catch (e: any) {
    await stop(id, `Facebook: ${e.message}`);
  }
}

/** Start new waiting remakes within the limits. */
async function startNew(s: Integrations) {
  const a = s.autopilot;
  const { hour } = localNow(a.tz);
  const open = a.from < a.to ? hour >= a.from && hour < a.to : hour >= a.from || hour < a.to;
  if (!open) return;
  const st = await one<{ running: number; today: number; cost: number }>(
    `SELECT (SELECT count(*)::int FROM remakes WHERE autopilot='running') AS running,
            (SELECT count(*)::int FROM remakes WHERE auto_started_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS today,
            (SELECT COALESCE(sum(e.cost_usd), 0)::float FROM usage_events e JOIN remakes r ON r.id = e.remake_id
              WHERE r.autopilot IS NOT NULL AND e.created_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS cost`, [a.tz]);
  if (!st) return;
  if (a.budgetUsd > 0 && st.cost >= a.budgetUsd) return;
  let free = Math.min(a.parallel - st.running, a.perDay - st.today);
  while (free-- > 0) {
    const r = await one<{ id: string }>(
      `UPDATE remakes SET autopilot='running', auto_started_at=now(), auto_note='starting…'
        WHERE id = (SELECT id FROM remakes WHERE autopilot='waiting' ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id`);
    if (!r) return;
    console.log(`[autopilot] start ${r.id}`);
  }
}

export async function autopilotTick() {
  const s = await getIntegrations();
  if (s.autopilot.on) await startNew(s).catch((e) => console.error(`[autopilot] start: ${e.message}`));
  // Running remakes keep going even outside the hours (a started reel is finished).
  for (const r of await q<{ id: string }>(`SELECT id FROM remakes WHERE autopilot='running' ORDER BY auto_started_at LIMIT 20`)) {
    await advance(s, r.id).catch((e) => console.error(`[autopilot] ${r.id}: ${e.message}`));
  }
}

/** Numbers for the Dashboard. */
export async function autopilotStatus(tz: string) {
  return one(
    `SELECT (SELECT count(*)::int FROM remakes WHERE autopilot='waiting') AS waiting,
            (SELECT count(*)::int FROM remakes WHERE autopilot='running') AS running,
            (SELECT count(*)::int FROM remakes WHERE autopilot='stopped') AS stopped,
            (SELECT count(*)::int FROM remakes WHERE auto_started_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS today,
            (SELECT COALESCE(sum(e.cost_usd), 0)::float FROM usage_events e JOIN remakes r ON r.id = e.remake_id
              WHERE r.autopilot IS NOT NULL AND e.created_at >= date_trunc('day', now() AT TIME ZONE $1) AT TIME ZONE $1) AS cost`, [tz]);
}
