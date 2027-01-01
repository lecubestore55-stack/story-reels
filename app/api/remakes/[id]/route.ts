import { q } from "@/lib/db";
import { fail, isUuid, json, route } from "@/lib/http";
import { fileUrl } from "@/lib/storage";
import { rm } from "node:fs/promises";
import { abs } from "@/lib/storage";
import { getRemake, setRemake } from "@/lib/remake/store";
import { captionComment, captionLinkComment, captionDescription, description, firstComment } from "@/lib/remake/comment";
import { templateText } from "@/lib/remake/commentTemplates";
import { canSee, currentUser } from "@/lib/currentUser";
import { ALL_VOICES } from "@/lib/config";
import { isMarket } from "@/lib/remake/markets";
import { usableSites } from "@/lib/wpSites";
import { cleanTags, listPages, postsFor, sameVideo } from "@/lib/remake/posts";
import { getIntegrations, isVoiceId } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function load(req: Request, id: string) {
  if (!isUuid(id)) throw Object.assign(new Error("Not found"), { status: 404 });
  const u = await currentUser(req);
  const r = await getRemake(id).catch(() => null);
  if (!r || !canSee(u, r.owner_id)) throw Object.assign(new Error("Not found"), { status: 404 });
  return r;
}

/** Saved voices for this market first (e.g. native Polish voices), then the ElevenLabs presets. */
async function voiceChoices(market: string) {
  const s = await getIntegrations();
  return [
    ...s.voices.filter((v) => v.market === market).map((v) => ({ value: v.id, label: `${v.name} (${market.toUpperCase()})` })),
    ...ALL_VOICES.map((v) => ({ value: v, label: `${v} (preset)` })),
  ];
}

async function view(id: string, viewer?: import("@/lib/currentUser").CurrentUser) {
  const r = await getRemake(id);
  const jobs = await q(`SELECT type, status, error, started_at, created_at, now() AS now FROM jobs WHERE remake_id=$1 AND status IN ('queued','running') ORDER BY id`, [id]);
  const articleUrl = (r.plan as any)?.article_url || "";
  return {
    ...r,
    source_url: fileUrl(r.source_path),
    source_link: r.source_url,
    reference_url: fileUrl(r.reference_path),
    video_url: fileUrl(r.video_path),
    final_url: fileUrl(r.final_path),
    voices: await voiceChoices(r.market),
    // What Settings offers for music / start-end sounds, for the switches on this page.
    viewer_admin: viewer?.role === "admin",
    sound_default: await (async () => { const so = (await getIntegrations()).sound; return { on: so.on, music: so.tracks.length > 0, fx: so.intro !== "none" || (so.outro && so.outro !== "none") }; })(),
    default_voice: (await getIntegrations()).defaultVoice[r.market] || "Jessica",
    wp_sites: (viewer ? usableSites(viewer, (await getIntegrations()).wpSites) : (await getIntegrations()).wpSites)
      .map((w) => ({ id: w.id, name: w.name, url: w.url, status: w.status, forMarket: w.markets.includes(r.market) }))
      .sort((a, b) => Number(b.forMarket) - Number(a.forMarket)),
    jobs,
    posts: await postsFor(id),
    same_video: await sameVideo(id),
    fb_pages: await listPages(viewer || ({ role: r.owner_id === "admin" ? "admin" : "agent", uid: r.owner_id } as any)),
    facebook_text: r.plan?.facebook ? description(r.plan.facebook, r.market) : null,
    first_comment: r.plan?.facebook ? firstComment(r.market, r.plan.facebook.comment_tease, articleUrl) : null,
    // Written after the video is generated: short description + first comment with ingredients.
    reel_description: r.caption ? captionDescription(r.caption) : null,
    reel_description_edited: !!(r.caption as any)?.custom_description,
    reel_comment: r.caption ? captionComment(r.market, { ...r.caption, dish: r.plan?.dish } as any, await templateText("ingredients", r.market)) : null,
    reel_link_comment: r.caption ? captionLinkComment(r.market, { ...r.caption, dish: r.plan?.dish } as any, articleUrl, await templateText("link", r.market)) : null,
  };
}

export const GET = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  await load(req, id);
  return json(await view(id, await currentUser(req)));
});

// Edit settings of the remake, or any text of the plan before generating.
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const r = await load(req, id);
  const b = await req.json();
  const fields: Record<string, unknown> = {};
  if (typeof b.title === "string") fields.title = b.title.slice(0, 120);
  if (isMarket(b.market)) fields.market = b.market;
  if (b.voice_mode === "in_model" || b.voice_mode === "elevenlabs") fields.voice_mode = b.voice_mode;
  if (b.target_seconds !== undefined) fields.target_seconds = b.target_seconds ? Math.min(30, Math.max(3, Number(b.target_seconds))) : null;
  if (typeof b.notes === "string") fields.notes = b.notes;
  if (typeof b.skipped === "boolean") fields.skipped = b.skipped;
  // Autopilot: "start" (let it finish this remake), "resume" (after a stop), "stop".
  if (b.autopilot === "start" || b.autopilot === "resume") Object.assign(fields, { autopilot: "running", auto_tries: {}, auto_note: "starting…", auto_started_at: r.auto_started_at || new Date().toISOString() });
  if (b.autopilot === "stop") Object.assign(fields, { autopilot: "stopped", auto_note: "Stopped by hand" });
  if (b.tags !== undefined) fields.tags = cleanTags(b.tags);
  if (typeof b.captions === "boolean") fields.captions = b.captions;
  if (typeof b.hook_first === "boolean") fields.hook_first = b.hook_first;
  if (typeof b.stop_line === "boolean") fields.stop_line = b.stop_line;
  if (typeof b.sound_music === "boolean") fields.sound_music = b.sound_music;
  if (typeof b.sound_fx === "boolean") fields.sound_fx = b.sound_fx;
  if (b.captions_pos === "top" || b.captions_pos === "middle" || b.captions_pos === "bottom") fields.captions_pos = b.captions_pos;
  if (typeof b.narrator === "string") fields.narrator = ALL_VOICES.includes(b.narrator) || isVoiceId(b.narrator) ? b.narrator : null;
  if (typeof b.recipe_text === "string") fields.recipe_text = b.recipe_text.trim() || null;
  if (typeof b.recipe_url === "string") {
    const url = b.recipe_url.trim();
    if (url && !/^https?:\/\//i.test(url)) return fail("The recipe link must start with http:// or https://");
    fields.recipe_url = url || null;
  }
  // Reel description edited before posting (empty = back to the written one).
  if (typeof b.reel_description === "string" && r.caption) fields.caption = { ...r.caption, custom_description: b.reel_description.trim().slice(0, 2200) || null };
  if (r.plan) {
    const plan: any = { ...r.plan };
    for (const k of ["reference_image_prompt", "video_prompt", "voice_text", "secret", "article_url"]) if (typeof b[k] === "string") plan[k] = b[k];
    if (b.use_fixed_prompt && r.review?.fixed_video_prompt) plan.video_prompt = r.review.fixed_video_prompt;
    if (b.target_seconds) plan.target_seconds = fields.target_seconds;
    if (b.facebook && typeof b.facebook === "object") plan.facebook = { ...plan.facebook, ...b.facebook };
    fields.plan = plan;
  }
  if (Object.keys(fields).length) await setRemake(id, fields);
  return json(await view(id, await currentUser(req)));
});

export const DELETE = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  await load(req, id);
  await q(`DELETE FROM remakes WHERE id=$1`, [id]);
  await rm(abs(`remakes/${id}`), { recursive: true, force: true }).catch(() => {});
  return json({ ok: true });
});
