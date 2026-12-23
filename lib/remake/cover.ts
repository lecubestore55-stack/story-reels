// Cover (thumbnail) of a reel: always the first image of the video (the hook), full HD 1080x1920, no captions.
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { abs, ensureDir } from "@/lib/storage";
import { FINAL_H, FINAL_W } from "./captions";

const exists = (rel: string) => stat(abs(rel)).then((s) => s.size > 0, () => false);

function ffmpeg(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`cover failed: ${err.slice(-300)}`))));
  });
}

/**
 * Makes remakes/<id>/cover.jpg once and returns its path: the reference image (the first frame the video was made from),
 * or the first frame of the video when there is no reference image.
 */
export async function ensureCover(r: { id: string; reference_path?: string | null; final_path?: string | null; video_path?: string | null }) {
  const rel = `remakes/${r.id}/cover.jpg`;
  if (await exists(rel)) return rel;
  const fit = `scale=${FINAL_W}:${FINAL_H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${FINAL_W}:${FINAL_H},setsar=1`;
  await ensureDir(`remakes/${r.id}`);
  if (r.reference_path && (await exists(r.reference_path))) {
    await ffmpeg(["-i", abs(r.reference_path), "-vf", fit, "-frames:v", "1", "-q:v", "2", abs(rel)]);
    return rel;
  }
  // No reference image: the raw video's first frame (before captions are burned in), else the final one.
  const video = [r.video_path, r.final_path].find(Boolean);
  if (!video || !(await exists(video))) return null;
  await ffmpeg(["-i", abs(video), "-vf", fit, "-frames:v", "1", "-q:v", "2", abs(rel)]);
  return rel;
}

/**
 * Wide picture for the link preview on Facebook (1200x630, the size Facebook shows as a big card):
 * the reference image cut to the middle of the dish. remakes/<id>/og.jpg, made once.
 */
export async function ensureOgImage(r: { id: string; reference_path?: string | null }) {
  if (!r.reference_path || !(await exists(r.reference_path))) return null;
  const rel = `remakes/${r.id}/og.jpg`;
  if (await exists(rel)) return rel;
  await ffmpeg(["-i", abs(r.reference_path), "-vf", "scale=1200:630:force_original_aspect_ratio=increase:flags=lanczos,crop=1200:630,setsar=1", "-frames:v", "1", "-q:v", "3", abs(rel)]);
  return rel;
}
