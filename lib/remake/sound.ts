// Music and intro sound for the final reel: built-in effects made here (no one's copyright), plus the admin's own files.
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { abs, ensureDir } from "@/lib/storage";
import type { SoundSettings } from "@/lib/settings";

const exists = (rel: string) => stat(abs(rel)).then((s) => s.size > 0, () => false);

function ff(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`sound: ${err.slice(-300)}`))));
  });
}

/** Built-in intro effects, synthesized once: whoosh (air rush), impact (whoosh + deep boom), pop (short bright pop). */
const BUILTIN: Record<string, string> = {
  whoosh: "anoisesrc=d=0.9:c=pink:a=0.9,highpass=f=250,lowpass=f=6000,afade=t=in:d=0.55:curve=exp,afade=t=out:st=0.55:d=0.35,volume=1.4",
  impact: "anoisesrc=d=0.6:c=pink:a=0.8,highpass=f=300,lowpass=f=5000,afade=t=in:d=0.45:curve=exp,afade=t=out:st=0.45:d=0.15[w];sine=f=52:d=0.9,volume=2.2,afade=t=out:st=0.05:d=0.85,adelay=450|450[b];[w][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.9",
  pop: "sine=f=1100:d=0.14,afade=t=out:st=0.005:d=0.13:curve=exp,volume=1.2[a];sine=f=550:d=0.14,afade=t=out:st=0.005:d=0.12,volume=0.8[b];[a][b]amix=inputs=2:normalize=0",
};

export async function builtinSfx(kind: string) {
  if (!BUILTIN[kind]) return null;
  const rel = `audio/builtin_${kind}_v1.m4a`;
  if (await exists(rel)) return rel;
  await ensureDir("audio");
  const g = BUILTIN[kind];
  await ff(g.includes("[") ? ["-filter_complex", `${g}[o]`, "-map", "[o]", "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "160k", abs(rel)]
    : ["-f", "lavfi", "-i", g, "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "160k", abs(rel)]);
  return rel;
}

/** Same reel → same track every time; tracks of the reel's country first, then tracks without a country. */
export function pickTrack(s: SoundSettings, remakeId: string, market: string) {
  const fit = s.tracks.filter((t) => t.markets?.includes(market));
  const pool = fit.length ? fit : s.tracks.filter((t) => !t.markets?.length);
  if (!pool.length) return null;
  let h = 0;
  for (const c of remakeId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return pool[h % pool.length];
}

/** What renderFinal mixes in: the intro effect and/or the music bed, with their volumes. */
export async function soundFor(s: SoundSettings, remakeId: string, market: string) {
  if (!s.on) return null;
  const intro = s.intro === "custom" ? (s.introFile && (await exists(s.introFile)) ? s.introFile : null) : s.intro === "none" ? null : await builtinSfx(s.intro).catch(() => null);
  const track = pickTrack(s, remakeId, market);
  const music = track && (await exists(track.file)) ? track.file : null;
  if (!intro && !music) return null;
  return { intro: intro ? abs(intro) : null, introVolume: Math.min(1.5, Math.max(0, s.introVolume ?? 0.8)), music: music ? abs(music) : null, musicVolume: Math.min(1, Math.max(0, s.musicVolume ?? 0.18)), track: track?.name || null };
}

/** Saves an uploaded sound as 48 kHz stereo AAC (any mp3/wav/m4a works). Music is cut to 3 minutes. */
export async function saveSound(kind: "intro" | "music", id: string, input: string) {
  await ensureDir("audio");
  const rel = `audio/${kind}_${id}.m4a`;
  await ff(["-i", input, "-vn", ...(kind === "intro" ? ["-t", "4"] : ["-t", "180"]), "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "160k", abs(rel)])
    .catch(() => { throw Object.assign(new Error("This file is not a sound (use MP3, WAV or M4A)"), { status: 400 }); });
  return rel;
}
