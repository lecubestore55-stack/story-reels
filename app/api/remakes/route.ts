import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { one, q } from "@/lib/db";
import { enqueueRemake } from "@/lib/jobs";
import { fail, json, route } from "@/lib/http";
import { fileUrl, saveBuffer } from "@/lib/storage";
import { currentUser } from "@/lib/currentUser";
import { isMarket } from "@/lib/remake/markets";
import { getIntegrations } from "@/lib/settings";
import { cleanReelUrl } from "@/lib/remake/importer";
import { canSee as canSeeCampaign, defaultCampaign, getCampaign } from "@/lib/remake/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  if (new URL(req.url).searchParams.get("defaults")) return json({ captions: (await getIntegrations()).captionsDefault });
  const rows = await q(
    `SELECT r.id, r.title, r.status, r.error, r.market, r.source_path, r.video_path, r.reference_path, r.plan->>'dish' AS dish, r.created_at,
            r.owner_id, COALESCE(us.username, CASE WHEN r.owner_id='admin' THEN 'admin' END) AS owner,
            (SELECT json_agg(json_build_object('page', x.page_name, 'status', x.status, 'url', x.reel_url, 'at', COALESCE(x.posted_at, x.scheduled_at), 'plays', x.plays)
                             ORDER BY COALESCE(x.posted_at, x.scheduled_at))
               FROM remake_posts x WHERE x.remake_id = r.id AND x.status NOT IN ('cancelled','removed')) AS posts
       FROM remakes r LEFT JOIN users us ON us.id::text = r.owner_id
      WHERE ($1 = 'admin' OR r.owner_id = $2)
      ORDER BY r.created_at DESC LIMIT 300`,
    [u.role, u.uid],
  );
  return json(rows.map((r) => ({ ...r, source_url: fileUrl(r.source_path), video_url: fileUrl(r.video_path), reference_url: fileUrl(r.reference_path) })));
});

const ALLOWED = new Set([".mp4", ".mov", ".webm", ".m4v"]);

export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const form = await req.formData();
  const videos = form.getAll("video").filter((v): v is File => v instanceof File && v.size > 0);
  // Reel links (one per line): the worker downloads them.
  const lines = String(form.get("urls") || "").split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  const bad = lines.filter((x) => !cleanReelUrl(x));
  if (bad.length) return fail(`Not a Facebook, Instagram, TikTok or YouTube link: ${bad.slice(0, 3).join(", ")}`);
  const urls = [...new Set(lines.map((x) => cleanReelUrl(x)!))];
  if (!videos.length && !urls.length) return fail("Choose a video file or paste a reel link");
  if (videos.length + urls.length > 30) return fail("30 videos at most at once");
  if (videos.length > 30) return fail("30 videos at most at once");
  for (const v of videos) {
    if (v.size > 300 * 1024 * 1024) return fail(`${v.name}: larger than 300 MB`);
    if (!ALLOWED.has((path.extname(v.name) || ".mp4").toLowerCase())) return fail(`${v.name}: upload an MP4, MOV, WEBM or M4V video`);
  }
  // Autopilot: the videos wait in line and the worker makes and posts them, one after another.
  // A campaign chosen: the reels go in its line, in its country. Several videos without a campaign go in the "Default" campaign of the country.
  const camp = form.get("campaign") ? await getCampaign(String(form.get("campaign"))) : null;
  if (form.get("campaign") && (!camp || !canSeeCampaign(u, camp))) return fail("This campaign does not exist any more");
  const auto = !!camp || form.get("autopilot") === "on" || videos.length + urls.length > 1;
  const market = camp ? camp.market : isMarket(form.get("market")) ? String(form.get("market")) : "pl";
  const campaignId = camp ? camp.id : auto ? await defaultCampaign(u.uid, market) : null;
  const secs = Number(form.get("target_seconds") || 0);
  const voice = form.get("voice_mode") === "in_model" ? "in_model" : form.get("voice_mode") === "elevenlabs" || auto ? "elevenlabs" : "in_model";
  const notes = String(form.get("notes") || "").trim() || null;
  // "Stop scrolling!" voice hook: from the campaign, or the checkbox of the form.
  const stopLine = form.get("stop_line") === "on";
  const dupOk = form.get("duplicate") === "on";
  const recipeText = String(form.get("recipe_text") || "").trim() || null;
  const recipeUrl = String(form.get("recipe_url") || "").trim() || null;
  if (recipeUrl && !/^https?:\/\//i.test(recipeUrl)) return fail("The recipe link must start with http:// or https://");
  const cd = (await getIntegrations()).captionsDefault;
  const captions = form.has("captions") ? form.get("captions") === "on" : cd.on;
  const ids: string[] = [];
  for (const video of videos) {
    const id = randomUUID();
    const ext = (path.extname(video.name) || ".mp4").toLowerCase();
    const rel = `remakes/${id}/source${ext === ".m4v" ? ".mp4" : ext}`;
    const buf = Buffer.from(await video.arrayBuffer());
    await saveBuffer(rel, buf);
    const hash = createHash("sha256").update(buf).digest("hex");
    const title = (videos.length === 1 && String(form.get("title") || "").trim()) || video.name.replace(/\.[^.]+$/, "").slice(0, 80);
    await one(
      `INSERT INTO remakes(id, title, source_path, notes, market, target_seconds, voice_mode, owner_id, recipe_text, recipe_url, captions, captions_pos, source_hash, autopilot, campaign_id, stop_line)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [id, title, rel, notes, market, secs > 0 ? Math.min(30, Math.round(secs)) : null, voice, u.uid,
       videos.length === 1 ? recipeText : null, videos.length === 1 ? recipeUrl : null, captions, cd.pos, hash, auto ? "waiting" : null, campaignId, stopLine],
    );
    if (!auto) await enqueueRemake("remake_analyze", id);
    ids.push(id);
  }
  // Links: skip the ones already imported FOR THIS COUNTRY (the same reel can be remade for another country), then queue the downloads.
  const skipped: string[] = [];
  for (const url of urls) {
    // Already in this country: skipped, unless the user chose "make it again" (duplicate = a new remake of the same reel).
    if (!dupOk && await one(`SELECT 1 FROM remakes WHERE source_url=$1 AND market=$2`, [url, market])) { skipped.push(url); continue; }
    const id = randomUUID();
    const single = videos.length === 0 && urls.length === 1;
    await one(
      `INSERT INTO remakes(id, title, source_path, notes, market, target_seconds, voice_mode, owner_id, recipe_text, recipe_url, captions, captions_pos, autopilot, source_url, import_state, status, campaign_id, stop_line)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending','importing',$15,$16) RETURNING id`,
      [id, (single && String(form.get("title") || "").trim()) || `Reel ${url.match(/(\d{6,})/)?.[1] || ids.length + 1}`, `remakes/${id}/source.mp4`, notes, market,
       secs > 0 ? Math.min(30, Math.round(secs)) : null, voice, u.uid, single ? recipeText : null, single ? recipeUrl : null, captions, cd.pos, auto ? "waiting" : null, url, campaignId, stopLine],
    );
    await enqueueRemake("remake_import", id);
    ids.push(id);
  }
  if (!ids.length) return fail("These links were already imported for this country");
  return json({ id: ids[0], ids, autopilot: auto, campaign: campaignId, skipped }, 201);
});
