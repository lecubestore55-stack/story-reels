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

/**
 * Frames packed into grid images (4 columns, read left to right, top to bottom), with their timestamps.
 * One or two grids are far lighter for the brain than 20+ separate images.
 */
export async function frameGrids(file: string, count: number, workDir: string, perGrid = 12, fromSec = 0, toSec?: number) {
  const d = toSec ?? (await duration(file));
  await mkdir(workDir, { recursive: true });
  const times = Array.from({ length: count }, (_, i) => Number((fromSec + ((d - fromSec) * (i + 0.5)) / count).toFixed(2)));
  const grids: { times: number[]; b64: string }[] = [];
  for (let g = 0; g * perGrid < count; g++) {
    const ts = times.slice(g * perGrid, (g + 1) * perGrid);
    const cells: string[] = [];
    for (const [i, t] of ts.entries()) {
      const f = path.join(workDir, `g${g}_${i}.jpg`);
      await run("ffmpeg", ["-y", "-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=300:534:force_original_aspect_ratio=decrease,pad=300:534:(ow-iw)/2:(oh-ih)/2", "-q:v", "4", f]);
      cells.push(f);
    }
    const rows = Math.ceil(cells.length / 4);
    const out = path.join(workDir, `grid${g}.jpg`);
    const inputs = cells.flatMap((c) => ["-i", c]);
    const layout = cells.map((_, i) => `${(i % 4) * 300}_${Math.floor(i / 4) * 534}`).join("|");
    await run("ffmpeg", ["-y", ...inputs, "-filter_complex", `xstack=inputs=${cells.length}:layout=${layout}:fill=black`, "-q:v", "4", out].map(String))
      .catch(async () => {
        // xstack needs 2+ inputs: a single cell is its own grid.
        await run("ffmpeg", ["-y", "-i", cells[0], "-q:v", "4", out]);
      });
    grids.push({ times: ts, b64: (await readFile(out)).toString("base64") });
    void rows;
  }
  await rm(workDir, { recursive: true, force: true });
  return grids;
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
