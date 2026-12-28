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

export async function hasAudio(file: string): Promise<boolean> {
  const { out } = await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
  return out.trim().length > 0;
}

/**
 * Put the voice-over on the video: the voice starts after a short pause, is sped up a little (max 1.15x)
 * if it is longer than the video, and the video's own natural sounds stay underneath at a low volume.
 */
export async function addVoiceOver(video: string, voice: string, output: string, natureVolume = 0.25, speed = 1) {
  const vDur = await duration(video);
  const sDur = await duration(voice);
  const room = Math.max(1, vDur - 0.4);
  // The voice is read at `speed` (fast like viral reels), and a bit faster still if it does not fit.
  const maxTempo = Math.max(1.15, speed + 0.1);
  const tempo = Math.min(maxTempo, Math.max(speed, sDur / room));
  const voiceChain = `[1:a]aresample=44100,${tempo > 1.001 ? `atempo=${tempo.toFixed(3)},` : ""}adelay=200|200,apad[v]`;
  const args = ["-y", "-i", video, "-i", voice];
  const keepSounds = await hasAudio(video);
  const filter = keepSounds
    ? `${voiceChain};[0:a]aresample=44100,volume=${natureVolume}[n];[v][n]amix=inputs=2:duration=first:normalize=0[out]`
    : `${voiceChain};[v]anull[out]`;
  args.push("-filter_complex", filter, "-map", "0:v", "-map", "[out]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", vDur.toFixed(2), output);
  await run("ffmpeg", args);
  return { videoSeconds: vDur, speechSeconds: sDur, tempo, tooLong: sDur / maxTempo > room };
}

/**
 * Hook opener: the reel starts on the finished dish (its best last seconds), then plays the whole video.
 * People decide in the first second; a reel that opens on raw ingredients loses them.
 */
export async function withHookOpener(video: string, output: string, secs = 2) {
  const d = await duration(video);
  if (d < secs + 3) return false; // too short to borrow its ending
  const from = Math.max(0, d - secs - 0.25);
  const a = await hasAudio(video);
  const v = `[0:v]trim=start=${from.toFixed(2)}:duration=${secs},setpts=PTS-STARTPTS[hv];[0:v]setpts=PTS-STARTPTS[mv]`;
  const filter = a
    ? `${v};[0:a]atrim=start=${from.toFixed(2)}:duration=${secs},asetpts=PTS-STARTPTS[ha];[0:a]asetpts=PTS-STARTPTS[ma];[hv][ha][mv][ma]concat=n=2:v=1:a=1[ov][oa]`
    : `${v};[hv][mv]concat=n=2:v=1:a=0[ov]`;
  await run("ffmpeg", ["-y", "-i", video, "-filter_complex", filter, "-map", "[ov]", ...(a ? ["-map", "[oa]", "-c:a", "aac", "-b:a", "160k"] : []),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", output]);
  return true;
}
