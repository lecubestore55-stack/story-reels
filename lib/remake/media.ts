import { spawn } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

function run(cmd: string, args: string[]): Promise<{ out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve({ out, err }) : reject(new Error(`${cmd} failed: ${err.slice(-800)}`))));
  });
}

export async function duration(file: string): Promise<number> {
  const { out } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(out.trim()) || 0;
}

/** Evenly spaced JPEG frames (360 px wide) with their timestamps, as base64 for the brain. */
export async function frames(file: string, count: number, workDir: string, fromSec = 0, toSec?: number) {
  const d = toSec ?? (await duration(file));
  await mkdir(workDir, { recursive: true });
  const out: { t: number; b64: string }[] = [];
  for (let i = 0; i < count; i++) {
    const t = fromSec + ((d - fromSec) * (i + 0.5)) / count;
    const f = path.join(workDir, `f${String(i).padStart(2, "0")}.jpg`);
    await run("ffmpeg", ["-y", "-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "4", f]);
    out.push({ t: Number(t.toFixed(2)), b64: (await readFile(f)).toString("base64") });
  }
  await rm(workDir, { recursive: true, force: true });
  return out;
}

/** Silence ranges, a cheap hint of whether the original has continuous voice/music. */
export async function silences(file: string): Promise<string> {
  const { err } = await run("ffmpeg", ["-i", file, "-af", "silencedetect=n=-35dB:d=0.4", "-f", "null", "-"]).catch((e) => ({ err: String(e), out: "" }));
  const lines = err.split("\n").filter((l) => l.includes("silence_")).map((l) => l.replace(/^\[.*?\]\s*/, "").trim());
  if (/does not contain any stream|matches no streams/i.test(err)) return "no audio track";
  return lines.length ? lines.join("; ") : "no silence: continuous audio (voice or music) through the video";
}

/** Cut the first seconds of a video (background jump fix). */
export async function trimStart(input: string, output: string, seconds: number) {
  await run("ffmpeg", ["-y", "-ss", seconds.toFixed(2), "-i", input, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", output]);
}
