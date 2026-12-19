// Muse remake pipeline: analyze (Claude plans the remake) -> reference image -> video -> review.
import path from "node:path";
import { getIntegrations } from "../lib/settings";
import { abs, downloadTo } from "../lib/storage";
import { publicFileUrl } from "../lib/publicFiles";
import { submitGen, waitGen, type ProviderTask } from "../lib/ai/gen";
import { brainJson } from "../lib/remake/brain";
import { duration, frames, silences, trimStart } from "../lib/remake/media";
import { MARKETS, REMAKE_REVIEW_SYSTEM, REMAKE_SYSTEM, RemakePlanSchema, RemakeReviewSchema } from "../lib/remake/skill";
import { getRemake, setRemake } from "../lib/remake/store";
import { enqueueRemake } from "../lib/jobs";

const tmp = (id: string, name: string) => path.join(abs(`remakes/${id}`), `tmp_${name}_${Date.now()}`);

export async function remakeAnalyze(id: string) {
  const r = await getRemake(id);
  const s = await getIntegrations();
  await setRemake(id, { status: "analyzing", error: null });
  const src = abs(r.source_path);
  const dur = await duration(src);
  const m = MARKETS[r.market] || MARKETS.pl;
  const target = Math.min(30, Math.max(3, r.target_seconds || Math.round(dur)));
  const words = Math.round(target * m.wordsPerSecond);
  const shots = await frames(src, dur > 20 ? 24 : 16, tmp(id, "src"));
  const intro = [
    `Original video duration: ${dur.toFixed(1)} s. Audio: ${await silences(src)}.`,
    `Target market: ${m.label}. Target language for voice, Facebook text and website recipe: ${m.language}.`,
    `Target length of the new clip: ${target} s (one clip, max 30 s).${dur > 30 ? " The original is longer than 30 s: compress it (merge similar scenes) without dropping the hook, the key transformation or the final result." : ""}`,
    `voice_mode: ${r.voice_mode}. Voice script word budget: about ${words} words in total (${m.language}).`,
    `Secret CTA to end the voice with (or close to it): "${m.cta}"`,
    r.notes ? `Notes from the user: ${r.notes}` : "",
    "Frames of the ORIGINAL video follow, in time order.",
  ].filter(Boolean).join("\n");
  const plan = await brainJson(s, { system: REMAKE_SYSTEM, intro, groups: [{ label: "ORIGINAL video frames:", frames: shots }], parse: (d) => RemakePlanSchema.parse(d) });
  plan.target_seconds = target;
  await setRemake(id, { plan, status: "plan_ready" });
}

/** Submit (or resume after a worker restart) one provider task, wait, download. */
async function generate(id: string, role: "image" | "video", attempt: number, vars: { prompt: string; image_url?: string; duration?: number }, outRel: string, timeoutMs: number) {
  const s = await getIntegrations();
  const r = await getRemake(id);
  let task: ProviderTask & { attempt: number };
  if (r.provider_task && r.provider_task.role === role && r.provider_task.attempt === attempt) {
    task = r.provider_task;
  } else {
    task = { ...(await submitGen(s, role, vars, `remake_${id}_${role}_${attempt}`)), attempt };
    await setRemake(id, { provider_task: task });
  }
  const url = await waitGen(s, task, timeoutMs);
  await downloadTo(url, outRel);
  await setRemake(id, { provider_task: null });
  return outRel;
}

export async function remakeImage(id: string) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  const rel = await generate(id, "image", r.image_attempt, { prompt: r.plan.reference_image_prompt }, `remakes/${id}/reference_${r.image_attempt}.png`, 10 * 60_000);
  await setRemake(id, { reference_path: rel, status: "image_ready" });
}

export async function remakeVideo(id: string) {
  const r = await getRemake(id);
  if (!r.plan) throw new Error("Analyze the video first");
  if (!r.reference_path) throw new Error("Make or upload the reference image first");
  const s = await getIntegrations();
  const rel = await generate(
    id, "video", r.video_attempt,
    { prompt: r.plan.video_prompt, image_url: publicFileUrl(s.publicBaseUrl, r.reference_path), duration: r.plan.target_seconds },
    `remakes/${id}/video_${r.video_attempt}.mp4`, 30 * 60_000,
  );
  await setRemake(id, { video_path: rel, review: null, status: "video_ready" });
  await enqueueRemake("remake_review", id);
}

export async function remakeReview(id: string) {
  const r = await getRemake(id);
  if (!r.plan || !r.video_path) throw new Error("No generated video to review");
  await setRemake(id, { status: "reviewing", error: null });
  const s = await getIntegrations();
  const file = abs(r.video_path);
  const dur = await duration(file);
  const main = await frames(file, dur > 20 ? 20 : 14, tmp(id, "rev"));
  const start = await frames(file, 6, tmp(id, "start"), 0, Math.min(0.5, dur));
  const intro = [
    `Generated video duration: ${dur.toFixed(1)} s (planned ${r.plan.target_seconds} s).`,
    `Plan scene map: ${JSON.stringify(r.plan.scene_map)}`,
    `Video prompt that was used:\n${r.plan.video_prompt}`,
  ].join("\n\n");
  const review = await brainJson(s, {
    system: REMAKE_REVIEW_SYSTEM, intro, maxTokens: 8000,
    groups: [{ label: "GENERATED video frames:", frames: main }, { label: "FIRST HALF SECOND of the generated video:", frames: start }],
    parse: (d) => RemakeReviewSchema.parse(d),
  });
  let videoPath = r.video_path;
  let trimmedFrom: string | undefined;
  if (review.first_frames_jump && review.trim_start_seconds > 0 && review.trim_start_seconds <= 1.5) {
    const out = r.video_path.replace(/\.mp4$/, "_trimmed.mp4");
    await trimStart(file, abs(out), review.trim_start_seconds);
    trimmedFrom = r.video_path;
    videoPath = out;
  }
  await setRemake(id, { review: { ...review, trimmed_from: trimmedFrom }, video_path: videoPath, status: "reviewed" });
}
