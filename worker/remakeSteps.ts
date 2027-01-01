// Muse remake pipeline: plan (Claude) -> reference image -> video -> review + caption.
import { pokeSite } from "@/lib/wpSites";
import { imageModel } from "@/lib/ai/imageModels";
import path from "node:path";
import { stat } from "node:fs/promises";
import { getIntegrations, isVoiceId } from "../lib/settings";
import { abs, downloadTo } from "../lib/storage";
import { publicFileUrl } from "../lib/publicFiles";
import { submitGen, waitGen, type ProviderTask } from "../lib/ai/gen";
import { brainJson } from "../lib/remake/brain";
import { duration, frameGrids, silences, trimStart } from "../lib/remake/media";
import {
  MARKETS, REMAKE_CAPTION_SYSTEM, REMAKE_REVIEW_SYSTEM, REMAKE_SYSTEM, STOP_SCROLL_HOOK,
  RemakeCaptionSchema, RemakePlanSchema, RemakeReviewSchema, REMAKE_RECIPE_SYSTEM, WebsiteRecipeSchema, parseRecipeReply,
  VOICE_SCRIPT_SYSTEM, VoiceScriptSchema,
} from "../lib/remake/skill";
import { getRemake, setRemake, type RemakeRow } from "../lib/remake/store";
import { enqueueRemake } from "../lib/jobs";
import { logUsage } from "../lib/remake/usage";
import { fetchRecipe } from "../lib/recipeSource";
import { ALL_VOICES, IMAGE_TIERS, TTS_ENDPOINT, TTS_PRICE_PER_CHAR, config } from "../lib/config";
import { falError, firstImageUrl, run as falRun } from "../lib/ai/fal";
import { addVoiceOver, withHookOpener } from "../lib/remake/media";
import { soundFor } from "../lib/remake/sound";
import { FINAL_H, FINAL_W, buildAss, renderFinal, wordsFromTts } from "../lib/remake/captions";
import { wpPublishPost, wpUploadImage } from "../lib/wordpress";

const tmp = (id: string, name: string) => path.join(abs(`remakes/${id}`), `tmp_${name}_${Date.now()}`);

/** The original recipe as text for the brain: pasted description + what the recipe website says. */
async function recipeContext(r: RemakeRow): Promise<string> {
  let source = r.recipe_source;
  if (r.recipe_url && (!source || source.url !== r.recipe_url)) {
    try {
      const rec = await fetchRecipe(r.recipe_url);
      source = { url: r.recipe_url, text: rec.text.slice(0, 12000) };
    } catch (e: any) {
      source = { url: r.recipe_url, error: e?.message || String(e) };
    }
    await setRemake(r.id, { recipe_source: source });
  }
  const parts = [
    r.recipe_text ? `ORIGINAL RECIPE DESCRIPTION (pasted by the user):\n${r.recipe_text.slice(0, 8000)}` : "",
    source?.text ? `ORIGINAL RECIPE FROM THE WEBSITE (${source.url}):\n${source.text}` : "",
    source?.error ? `(The recipe website could not be read: ${source.error})` : "",
  ].filter(Boolean);
  return parts.length ? parts.join("\n\n") : "No original recipe was given: use realistic suggested quantities and say they are suggestions.";
}

/** A random-looking file name as title gets replaced by the dish name. */
const looksLikeFileName = (t: string) => t.length > 40 && !/\s/.test(t);

/** Plan text of the voice-over, or "" when Claude left it out. */
import { voiceProblems } from "@/lib/remake/voiceCheck";
import { kieSpeech } from "@/lib/ai/kie";
/** kie.ai ElevenLabs list price, about $0.028 per 1000 characters (kie.ai/pricing). */
const KIE_TTS_PRICE_PER_CHAR = 0.000028;
import { mergeTags } from "@/lib/remake/markets";
import { one } from "@/lib/db";
/** The country's big food hashtags: Settings, else the built-in list. */
async function countryTags(market: string) {
  const row = await one<{ hashtags: string[] | null }>(`SELECT hashtags FROM country_settings WHERE market=$1`, [market]).catch(() => null);
  return row?.hashtags?.length ? row.hashtags : ((MARKETS as any)[market]?.topTags || []);
}
const voiceTextOf = (plan: any) => String(plan?.voice_text || (plan?.voice_script || []).map((l: any) => l?.text || "").join(" ")).replace(/\s+/g, " ").trim();

/**
 * Claude sometimes returns a plan without a voice script: write it on its own (small call), from the
 * scene map, hook and secret, sized to the video. Saves it in the plan and returns the text.
 */
/** The market with its words per second at the voice speed of Settings (a faster voice has room for more words). */
async function paced(market: string) {
  const m = (MARKETS as any)[market] || MARKETS.pl;
  const speed = (await getIntegrations()).voiceSpeed || 1;
  return { ...m, wordsPerSecond: m.wordsPerSecond * speed };
}

export async function ensureVoiceScript(id: string, videoSeconds?: number): Promise<string> {
  const r = await getRemake(id);
  const m = await paced(r.market);
  const secs = Math.round(videoSeconds || r.plan?.target_seconds || r.target_seconds || 15);
  const have = voiceTextOf(r.plan);
  // A script is used only if it passes the check (no stage directions, right language, length, CTA at the end).
  const mustStart = r.stop_line ? m.stop : null;
  let problems = voiceProblems(r.plan?.voice_script, r.plan?.voice_text, m, secs, { mustStart });
  if (have && !problems.length) {
    if (!(r.plan as any)?.voice_check?.ok) await setRemake(id, { plan: { ...r.plan, voice_check: { ok: true, at: new Date().toISOString() } } });
    return have;
  }
  const s = await getIntegrations();
  const words = Math.max(8, Math.round(secs * m.wordsPerSecond));
  const intro = [
    `TARGET LANGUAGE: ${m.language}. Market: ${m.label}.`,
    `Video length: ${secs} s. Word budget: about ${words} words in total, never more.`,
    `CTA to end with: "${m.cta}"`,
    mustStart ? `HOOK LINE: the voice MUST start with exactly "${mustStart}" as its first words, then the rest of the hook line.` : "",
    `Plan: ${JSON.stringify({ dish: r.plan?.dish, hook: r.plan?.hook, secret: r.plan?.secret, summary: r.plan?.summary, scene_map: r.plan?.scene_map })}`,
  ].filter(Boolean).join("\n\n");
  const bad = have ? `\n\nThe current voice-over is WRONG and must be rewritten:\n${have}\nProblems:\n- ${problems.join("\n- ")}` : "";
  for (let i = 0; i < 3; i++) {
    const retry = i ? `\n\nYour last answer was still wrong:\n- ${problems.join("\n- ")}\nFix every point. Only words to be read aloud, in ${m.language}.` : "";
    const { data, usage } = await brainJson(s, { system: VOICE_SCRIPT_SYSTEM, intro: intro + bad + retry, groups: [], maxTokens: 1500, parse: (d) => VoiceScriptSchema.parse(d) });
    await logUsage({ userId: r.owner_id, remakeId: id, kind: "plan", provider: "brain", model: usage.model, costUsd: usage.costUsd });
    const text = voiceTextOf(data);
    problems = voiceProblems(data.voice_script, data.voice_text, m, secs, { mustStart });
    if (text && !problems.length) {
      const fresh = await getRemake(id);
      await setRemake(id, { plan: { ...fresh.plan, voice_script: data.voice_script, voice_text: data.voice_text || text, voice_check: { ok: true, fixed: !!have, at: new Date().toISOString() } } });
      return text;
    }
  }
  const fresh = await getRemake(id);
  await setRemake(id, { plan: { ...fresh.plan, voice_check: { ok: false, problems, at: new Date().toISOString() } } });
  throw new Error(`The voice script did not pass the check: ${problems.join(" ")} Click Re-plan with Claude, or fix the voice text in the plan.`);
}

const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

/**
 * The voice is too long for the video (often: the plan was written for a longer video than the one generated).
 * Claude rewrites it to `maxWords`, keeping the hook, the steps that are on screen, the secret tease and the CTA.
 * Saves it in the plan and returns the new text.
 */
export async function shortenVoiceScript(id: string, text: string, videoSeconds: number, maxWords: number): Promise<string> {
  const r = await getRemake(id);
  const s = await getIntegrations();
  const m = MARKETS[r.market] || MARKETS.pl;
  const intro = [
    `TARGET LANGUAGE: ${m.language}. Market: ${m.label}.`,
    `The video is only ${Math.round(videoSeconds)} s long and this voice-over is too long for it (${wordCount(text)} words).`,
    `Rewrite it SHORTER: at most ${maxWords} words in total, never more. Keep the hook, only the key steps, the secret tease and end with the CTA "${m.cta}". Same meaning, natural spoken style.`,
    `Voice-over to shorten:\n${text}`,
    `Scene map: ${JSON.stringify(r.plan?.scene_map || [])}`,
  ].join("\n\n");
  for (let i = 0; i < 2; i++) {
    const { data, usage } = await brainJson(s, { system: VOICE_SCRIPT_SYSTEM, intro: i ? `${intro}\n\nYour last answer was still too long or empty. At most ${maxWords} words.` : intro, groups: [], maxTokens: 1500, parse: (d) => VoiceScriptSchema.parse(d) });
    await logUsage({ userId: r.owner_id, remakeId: id, kind: "plan", provider: "brain", model: usage.model, costUsd: usage.costUsd });
    const out = voiceTextOf(data);
    if (out && wordCount(out) <= Math.ceil(maxWords * 1.1)) {
      const fresh = await getRemake(id);
      await setRemake(id, { plan: { ...fresh.plan, voice_script: data.voice_script, voice_text: data.voice_text || out } });
      return out;
    }
  }
  return text; // keep the old one: the note below tells the user
}

export async function remakeAnalyze(id: string) {
  const r = await getRemake(id);
  const s = await getIntegrations();
  await setRemake(id, { status: "analyzing", error: null });
  const src = abs(r.source_path);
  const dur = await duration(src);
  const m = await paced(r.market);
  const target = Math.min(30, Math.max(3, r.target_seconds || Math.round(dur)));
  const words = Math.round(target * m.wordsPerSecond);
  const hookInVideo = r.hook_first !== false;
  const grids = await frameGrids(src, dur > 20 ? 24 : 16, tmp(id, "src"));
  const intro = [
    `Original video duration: ${dur.toFixed(1)} s. Audio: ${await silences(src)}.`,
    `Target market: ${m.label}. Target language for voice, Facebook text and website recipe: ${m.language}.`,
    `Target length of the new clip: ${target} s (one clip, max 30 s).${dur > 30 ? " The original is longer than 30 s: compress it (merge similar scenes) without dropping the hook, the key transformation or the final result." : ""}`,
    `voice_mode: ${r.voice_mode}. Voice script word budget: about ${words} words in total (${m.language}).`,
    `Secret CTA to end the voice with (or close to it): "${m.cta}"`,
    r.notes ? `Notes from the user: ${r.notes}` : "",
    await recipeContext(r),
    // Stop-scroll hook in the video itself (finished dish 0-3 s, then the recipe, then the dish again).
    hookInVideo ? STOP_SCROLL_HOOK : "",
    r.stop_line ? `HOOK LINE: the voice script (voice_script and voice_text) MUST start with exactly "${m.stop}" as its first words over the hook shot.` : "",
    "Frames of the ORIGINAL video follow, as grids.",
  ].filter(Boolean).join("\n\n");
  const { data: plan, usage } = await brainJson(s, { system: REMAKE_SYSTEM, intro, groups: [{ label: "ORIGINAL video", grids }], parse: (d) => RemakePlanSchema.parse(d) });
  plan.target_seconds = target;
  (plan as any).hook_in_video = hookInVideo;
  await logUsage({ userId: r.owner_id, remakeId: id, kind: "plan", provider: "brain", model: usage.model, costUsd: usage.costUsd });
  await setRemake(id, { plan, status: "plan_ready", ...(looksLikeFileName(r.title) ? { title: plan.dish.slice(0, 120) } : {}) });
  // Check the voice script now, BEFORE any image or video is made: empty, stage directions ("(ASMR only, no voice)"),
  // wrong language, wrong length or no CTA → Claude rewrites it. Still bad after 3 tries: the plan step fails
  // (the Autopilot tries the plan again, then stops for a human check) instead of making a reel with a broken voice.
  if (r.voice_mode === "elevenlabs") await ensureVoiceScript(id, target);
  else {
    const problems = voiceProblems(plan.voice_script, plan.voice_text, m, target, { mustStart: r.stop_line ? m.stop : null });
    if (problems.length) {
      await setRemake(id, { status: "failed", error: `The voice in the video prompt did not pass the check: ${problems.join(" ")} Click Re-plan with Claude.` });
      throw new Error(`voice check: ${problems.join(" ")}`);
    }
  }
  // The long website article is written in the background, so the plan shows up fast.
  await enqueueRemake("remake_recipe", id);
}

/** Full website recipe article (separate call: long output, not needed to start the video). */
export async function remakeRecipe(id: string) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  const s = await getIntegrations();
  const m = MARKETS[r.market] || MARKETS.pl;
  const intro = [
    `Target market: ${m.label}. Language: ${m.language}.`,
    `Remake plan: ${JSON.stringify({ dish: r.plan.dish, secret: r.plan.secret, summary: r.plan.summary, scene_map: r.plan.scene_map, ingredients_from_plan: r.plan.facebook.ingredients })}`,
    await recipeContext(r),
  ].join("\n\n");
  const { data, usage } = await brainJson(s, { system: REMAKE_RECIPE_SYSTEM, intro, groups: [], maxTokens: 12000, parse: (d) => WebsiteRecipeSchema.parse(d), parseText: parseRecipeReply });
  await logUsage({ userId: r.owner_id, remakeId: id, kind: "caption", provider: "brain", model: usage.model, costUsd: usage.costUsd });
  const fresh = await getRemake(id);
  if (fresh.plan) await setRemake(id, { plan: { ...fresh.plan, website_recipe: data } });
}

/** Submit (or resume after a worker restart) one provider task, wait, download. */
async function generate(id: string, role: "image" | "video", attempt: number, vars: { prompt: string; image_url?: string; duration?: number }, outRel: string, timeoutMs: number) {
  const s = await getIntegrations();
  const r = await getRemake(id);
  // Reference image: the model picked on the remake (one of the 3 top models, on kie.ai), else the Settings one.
  const pick = role === "image" && s.kieApiKey ? imageModel(r.image_model) : null;
  const override = pick ? { provider: "kie" as const, model: pick.model, template: JSON.stringify(pick.template) } : undefined;
  let task: ProviderTask & { attempt: number };
  if (r.provider_task && r.provider_task.role === role && r.provider_task.attempt === attempt) {
    task = r.provider_task;
  } else {
    task = { ...(await submitGen(s, role, vars, `remake_${id}_${role}_${attempt}`, override)), attempt };
    await setRemake(id, { provider_task: task });
  }
  const url = await waitGen(s, task, timeoutMs);
  await downloadTo(url, outRel);
  await setRemake(id, { provider_task: null });
  return { rel: outRel, provider: task.provider, model: pick?.model || s[role].model, prices: pick ? { ...s.prices, imageUsd: pick.priceUsd } : s.prices };
}

export async function remakeImage(id: string) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  const outRel = `remakes/${id}/reference_${r.image_attempt}.png`;
  try {
    const g = await generate(id, "image", r.image_attempt, { prompt: r.plan.reference_image_prompt }, outRel, 10 * 60_000);
    await logUsage({ userId: r.owner_id, remakeId: id, kind: "image", provider: g.provider, model: g.model, costUsd: g.prices.imageUsd });
    await setRemake(id, { reference_path: g.rel, status: "image_ready" });
    return;
  } catch (e: any) {
    // The main image service failed (wrong key, no credits, down): try fal.ai before giving up.
    const first = String(e?.message || e);
    await setRemake(id, { provider_task: null });
    if (!config.falKey) throw new Error(friendlyImageError(first));
    const errors = [first];
    for (const tierId of ["standard", "seedream"] as const) {
      const tier = IMAGE_TIERS[tierId];
      try {
        const out = await falRun(tier.textToImage, tier.buildInput({ prompt: r.plan.reference_image_prompt, aspect: "9:16" }));
        await downloadTo(firstImageUrl(out), outRel);
        await logUsage({ userId: r.owner_id, remakeId: id, kind: "image", provider: "fal", model: tier.textToImage, costUsd: tier.priceUsd });
        await setRemake(id, { reference_path: outRel, status: "image_ready" });
        console.log(`[image] ${id}: main service failed (${first.slice(0, 80)}), made with fal ${tier.textToImage}`);
        return;
      } catch (fe: any) {
        errors.push(`fal ${tier.id}: ${falError(fe)}`);
      }
    }
    throw new Error(friendlyImageError(errors.join(" | ")));
  }
}

/** Plain words for the usual image failures. */
function friendlyImageError(m: string) {
  if (/401|unauthori[sz]ed|authentication failed|invalid api key/i.test(m)) return `The image service refused the key (401): the admin must check the kie.ai key in Settings (and FAL_KEY). Details: ${m.slice(0, 200)}`;
  if (/402|credit|balance|insufficient/i.test(m)) return `No credits left on the image service: top up kie.ai or fal.ai. Details: ${m.slice(0, 200)}`;
  return m.slice(0, 400);
}

export async function remakeVideo(id: string) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  if (!r.reference_path) throw new Error("Make or upload the reference image first");
  const s = await getIntegrations();
  const secs = r.plan.target_seconds;
  const g = await generate(
    id, "video", r.video_attempt,
    { prompt: r.plan.video_prompt, image_url: publicFileUrl(s.publicBaseUrl, r.reference_path), duration: secs },
    `remakes/${id}/video_${r.video_attempt}.mp4`, 30 * 60_000,
  );
  await logUsage({ userId: r.owner_id, remakeId: id, kind: "video", provider: g.provider, model: g.model, units: secs, costUsd: secs * g.prices.videoPerSecondUsd });
  await setRemake(id, { video_path: g.rel, review: null, final_path: null, voice_path: null, status: "video_ready" });
  // Text for Facebook first (cheap, needed to post), then the visual review.
  await enqueueRemake("remake_caption", id);
  await enqueueRemake("remake_review", id);
}

export async function remakeReview(id: string) {
  const r = await getRemake(id);
  if (!r.plan || !r.video_path) throw new Error("No generated video to review");
  await setRemake(id, { status: "reviewing", error: null });
  const s = await getIntegrations();
  const file = abs(r.video_path);
  const dur = await duration(file);
  const main = await frameGrids(file, dur > 20 ? 20 : 12, tmp(id, "rev"));
  const start = await frameGrids(file, 4, tmp(id, "start"), 12, 0, Math.min(0.5, dur));
  const intro = [
    `Generated video duration: ${dur.toFixed(1)} s (planned ${r.plan.target_seconds} s).`,
    `Plan scene map: ${JSON.stringify(r.plan.scene_map)}`,
    `Video prompt that was used:\n${r.plan.video_prompt}`,
  ].join("\n\n");
  const { data: review, usage } = await brainJson(s, {
    system: REMAKE_REVIEW_SYSTEM, intro, maxTokens: 8000,
    groups: [{ label: "GENERATED video", grids: main }, { label: "FIRST HALF SECOND of the generated video", grids: start }],
    parse: (d) => RemakeReviewSchema.parse(d),
  });
  await logUsage({ userId: r.owner_id, remakeId: id, kind: "review", provider: "brain", model: usage.model, costUsd: usage.costUsd });
  let videoPath = r.video_path;
  let trimmedFrom: string | undefined;
  if (review.first_frames_jump && review.trim_start_seconds > 0 && review.trim_start_seconds <= 1.5) {
    const out = r.video_path.replace(/\.mp4$/, "_trimmed.mp4");
    await trimStart(file, abs(out), review.trim_start_seconds);
    trimmedFrom = r.video_path;
    videoPath = out;
  }
  await setRemake(id, { review: { ...review, trimmed_from: trimmedFrom }, video_path: videoPath, status: "reviewed" });
  if (r.voice_mode === "elevenlabs") await enqueueRemake("remake_voice", id);
}

/** Short Facebook description (no emoji) + first comment with the ingredients. */
export async function remakeCaption(id: string) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  const s = await getIntegrations();
  const m = MARKETS[r.market] || MARKETS.pl;
  const top = await countryTags(r.market);
  const intro = [
    `Target market: ${m.label}. Language: ${m.language}.`,
    `Remake plan: ${JSON.stringify({ dish: r.plan.dish, secret: r.plan.secret, hook: r.plan.hook, scene_map: r.plan.scene_map, voice: r.plan.voice_text, ingredients_from_plan: r.plan.facebook.ingredients })}`,
    await recipeContext(r),
  ].join("\n\n");
  const { data: caption, usage } = await brainJson(s, { system: REMAKE_CAPTION_SYSTEM, intro: `${intro}\n\nThese big food hashtags of the country are added by themselves after yours: ${top.join(" ")}. Do not repeat them: write 4-6 hashtags for THIS dish.`, groups: [], maxTokens: 3000, parse: (d) => RemakeCaptionSchema.parse(d) });
  await logUsage({ userId: r.owner_id, remakeId: id, kind: "caption", provider: "brain", model: usage.model, costUsd: usage.costUsd });
  // The dish's own hashtags + the country's high-audience food hashtags.
  caption.hashtags = mergeTags(caption.hashtags, top);
  await setRemake(id, { caption });
}

// ---------------------------------------------------------------- ElevenLabs voice-over

export const DEFAULT_NARRATOR = "Jessica";
const PRESETS = ["Aria", "Roger", "Sarah", "Laura", "Charlie", "George", "Callum", "River", "Liam", "Charlotte", "Alice", "Matilda", "Will", "Jessica", "Eric", "Chris", "Brian", "Daniel", "Lily", "Rachel", "Bill", "Adam"];

/**
 * Read the voice script with ElevenLabs (through fal, your FAL_KEY), mix it into the generated video,
 * and burn CapCut-style captions timed on the voice. payload.reuse = keep the existing voice (only
 * re-render, e.g. captions switched on/off), no new ElevenLabs call.
 */
export async function remakeVoice(id: string, payload: { reuse?: boolean } = {}) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  if (!r.video_path) throw new Error("Generate the video first");
  // Hook opener (on by default): the finished dish first, then the whole video. The voice is read over this.
  let base = r.video_path;
  // A plan with the stop-scroll hook already opens on the finished dish: no borrowed ending in front.
  if (r.hook_first !== false && !(r.plan as any).hook_in_video) {
    const hooked = `remakes/${id}/hooked_${path.basename(r.video_path, ".mp4")}.mp4`;
    const have = await stat(abs(hooked)).then((x) => x.size > 0, () => false);
    if (have || (await withHookOpener(abs(r.video_path), abs(hooked)).catch(() => false))) base = hooked;
  }
  // The full text, or else the timed lines of the script put together; Claude writes it if the plan has none.
  const videoSecs = await duration(abs(base));
  // Checked again here (the text may have been edited by hand): a bad script is rewritten before ElevenLabs.
  let text = await ensureVoiceScript(id, videoSecs);
  // Too many words for this video (the plan may have been made for a longer one): shorten before ElevenLabs.
  const wps = (await paced(r.market)).wordsPerSecond;
  const speed = (await getIntegrations()).voiceSpeed || 1;
  const budget = Math.max(8, Math.round((videoSecs - 0.6) * wps));
  if (!payload.reuse && wordCount(text) > budget * 1.15) text = await shortenVoiceScript(id, text, videoSecs, budget).catch(() => text);
  const n = Date.now().toString(36);
  let voiceRel = r.voice_path;
  let words = r.voice_words;

  for (let attempt = 0; !payload.reuse || !voiceRel || !words; attempt++) {
    const s = await getIntegrations();
    const ok = (v?: string | null) => !!v && (ALL_VOICES.includes(v) || PRESETS.includes(v) || isVoiceId(v));
    const voice = [r.narrator, s.defaultVoice[r.market]].find(ok) || DEFAULT_NARRATOR;
    const code = MARKETS[r.market]?.code || "en";
    // If one ElevenLabs model refuses or fails, the next one usually works.
    const engines: { endpoint: string; input: Record<string, unknown> }[] = [
      { endpoint: TTS_ENDPOINT, input: { text, voice, language_code: code, stability: 0.5, timestamps: true } },
      { endpoint: "fal-ai/elevenlabs/tts/multilingual-v2", input: { text, voice, stability: 0.5, timestamps: true } },
    ];
    let out: any;
    let last = "";
    let via = "fal";
    // kie.ai first (cheaper), fal.ai as the backup — or the other way round, as chosen in Settings.
    const viaKie = async () => {
      const url = await kieSpeech(s.kieApiKey, s.kieTtsModel, { text, voice, stability: 0.5, similarity_boost: 0.75, language_code: code });
      return { audio: { url } };
    };
    const viaFal = async () => {
      for (const e of engines) {
        try { return await falRun(e.endpoint, e.input); } catch (err) { last = falError(err); }
      }
      return null;
    };
    const order = s.ttsProvider === "fal" || !s.kieApiKey ? ["fal", "kie"] : ["kie", "fal"];
    for (const p of order) {
      if (p === "kie" && !s.kieApiKey) continue;
      if (p === "fal" && !config.falKey) continue;
      try { out = p === "kie" ? await viaKie() : await viaFal(); } catch (err: any) { last = `${p}: ${err?.message || err}`; out = null; }
      if (out?.audio?.url || out?.audio_url) { via = p; break; }
      console.warn(`[voice] ${id}: ${p} failed (${last.slice(0, 120)}), trying the other one`);
    }
    if (!out && isVoiceId(voice)) last = `voice ID ${voice} was refused (check it in ElevenLabs, or pick another voice). ${last}`;
    const audioUrl = out?.audio?.url || out?.audio_url;
    if (!audioUrl) throw new Error(`ElevenLabs failed (kie.ai and fal.ai): ${last.slice(0, 400) || "no audio returned"}`);
    voiceRel = await downloadTo(audioUrl, `remakes/${id}/voice_${n}${attempt ? "b" : ""}.mp3`);
    // kie returns only the audio (no word timings): the captions are then timed from the audio length.
    words = wordsFromTts(out, text, await duration(abs(voiceRel)));
    await logUsage({ userId: r.owner_id, remakeId: id, kind: "voice", provider: via, model: via === "kie" ? s.kieTtsModel : "elevenlabs", units: text.length, costUsd: text.length * (via === "kie" ? KIE_TTS_PRICE_PER_CHAR : TTS_PRICE_PER_CHAR) });
    await setRemake(id, { voice_path: voiceRel, voice_words: words });
    // Still longer than the video even sped up 1.15x: shorten to fit what was measured and read it again (once).
    const spoken = await duration(abs(voiceRel));
    const room = Math.max(1, videoSecs - 0.4) * Math.max(1.15, speed + 0.1);
    if (attempt > 0 || spoken <= room) break;
    const fewer = Math.max(8, Math.floor(wordCount(text) * (room / spoken) * 0.9));
    const shorter = await shortenVoiceScript(id, text, videoSecs, fewer).catch(() => text);
    if (shorter === text) break;
    text = shorter;
  }

  const mixed = `remakes/${id}/mixed_${n}.mp4`;
  const fit = await addVoiceOver(abs(base), abs(voiceRel), abs(mixed), 0.25, speed);
  // Always one final encode at 1080x1920 (full HD), with the captions burned in when they are on.
  const finalRel = `remakes/${id}/final_${n}.mp4`;
  const withCaptions = r.captions && words?.words.length;
  const ass = withCaptions
    ? buildAss(words!.words, { width: FINAL_W, height: FINAL_H, delay: 0.2, tempo: fit.tempo, videoSeconds: fit.videoSeconds, rtl: !!(MARKETS[r.market] as any)?.rtl, pos: r.captions_pos || "top" })
    : null;
  // Music and intro sound from Settings (if on).
  const sound = await soundFor((await getIntegrations()).sound, id, r.market, { music: r.sound_music, fx: r.sound_fx }).catch(() => null);
  await renderFinal(abs(mixed), abs(finalRel), ass ? { assFile: abs(`remakes/${id}/captions_${n}.ass`), ass } : undefined, sound);
  await setRemake(id, { final_sound: sound?.names || { music: null, intro: null, outro: null } } as any);
  const notes = [
    fit.tooLong ? `the voice (${fit.speechSeconds.toFixed(1)} s) is still longer than the video (${fit.videoSeconds.toFixed(1)} s) after shortening it; make the voice text shorter in the plan and add the voice again` : "",
    r.captions && words && !words.timed ? "captions timed approximately (the voice came without word timings)" : "",
  ].filter(Boolean);
  await setRemake(id, { final_path: finalRel, error: notes.length ? `voice: ${notes.join("; ")}.` : null });
}

// ---------------------------------------------------------------- WordPress
/**
 * Publish the website recipe to a WordPress site: the reference image becomes the featured image
 * (uploaded once, re-uploaded only if it changed), the post is created or updated, and its link is
 * put into the first comment.
 */
export async function remakePublish(id: string, payload: { siteId?: string } = {}) {
  const r = await getRemake(id);
  const rec = r.plan?.website_recipe;
  if (!r.plan || !rec) throw new Error("Write the website recipe first");
  const s = await getIntegrations();
  const site = s.wpSites.find((w) => w.id === (payload.siteId || r.wp?.siteId));
  if (!site) throw new Error("Choose a WordPress site (Settings → WordPress sites)");
  const same = r.wp && r.wp.siteId === site.id;
  if (site.mode === "plugin") {
    // The site's Story Reels Connector plugin picks it up (every 5 minutes, or "Sync now").
    await setRemake(id, {
      wp: { siteId: site.id, postId: same ? r.wp!.postId : null, link: same ? r.wp!.link : null, status: same ? r.wp!.status : null,
            mediaId: same ? r.wp!.mediaId : null, mediaPath: same ? r.wp!.mediaPath : null, at: new Date().toISOString(), state: "queued", pokedAt: new Date().toISOString() },
      error: null,
    });
    // Tell the site to sync now (plugin 1.2.0+); older plugins still pick it up within their 5-minute check.
    const poke = await pokeSite(site);
    if (!poke.ok) console.log(`[wp] ${site.name}: instant sync not available (${poke.status || poke.error}); waiting for its cron`);
    return;
  }
  let mediaId = same ? r.wp!.mediaId : null;
  let imageUrl = "";
  if (r.reference_path && (!same || r.wp!.mediaPath !== r.reference_path || !mediaId)) {
    const m = await wpUploadImage(site, abs(r.reference_path), rec.title, r.plan.dish);
    mediaId = m.id;
    imageUrl = m.url;
  }
  let html = rec.html;
  if (site.imageInContent && imageUrl) html = `<figure class="wp-block-image size-large"><img src="${imageUrl}" alt="${r.plan.dish.replace(/"/g, "&quot;")}"/></figure>\n${html}`;
  const post = await wpPublishPost(site, {
    title: rec.title, html, slug: rec.slug, excerpt: rec.meta_description, mediaId,
    postId: same ? r.wp!.postId : null,
  });
  const fresh = await getRemake(id);
  await setRemake(id, {
    wp: { siteId: site.id, postId: post.id, link: post.link, status: post.status, mediaId, mediaPath: r.reference_path, at: new Date().toISOString(), state: "done" },
    ...(fresh.plan ? { plan: { ...fresh.plan, article_url: post.link } } : {}),
    error: null,
  });
}
