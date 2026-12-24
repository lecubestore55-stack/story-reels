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

/** Built-in intro effects, synthesized once: snap, whoosh (air rush), impact (whoosh + deep boom), pop (short bright pop). */
const TAK = "anoisesrc=d=0.025:c=white:a=1,highpass=f=1200,lowpass=f=9000,afade=t=out:st=0.001:d=0.022:curve=exp,volume=1.4[n];sine=f=1700:d=0.04,afade=t=out:st=0.001:d=0.035:curve=exp,volume=0.7[t];sine=f=240:d=0.05,afade=t=out:st=0.001:d=0.045:curve=exp,volume=0.6[b];[n][t][b]amix=inputs=3:duration=longest:normalize=0";
const BUILTIN: Record<string, string> = {
  // Tak: one short dry knock, with a tiny bit of room.
  tak: `${TAK},apad=pad_dur=0.25,aecho=0.8:0.35:35:0.25,alimiter=limit=0.9`,
  // Tak + echo: the same knock in an empty room (dense reflections and a tail of about 1.5 s), for the end of the reel.
  tak_echo: `${TAK},apad=pad_dur=1.8,aecho=0.9:0.9:23|37|53|71|97|131:0.6|0.55|0.5|0.42|0.35|0.3,aecho=0.9:0.8:180|330|520:0.45|0.3|0.18,lowpass=f=6500,afade=t=out:st=0.9:d=0.6,areverse,silenceremove=start_periods=1:start_threshold=-55dB,areverse,alimiter=limit=0.9`,
  // Snap: two very short bright clicks and a short airy tail, like the "tch" at the start of many food reels.
  snap: "anoisesrc=d=0.03:c=white:a=1,highpass=f=1800,afade=t=out:st=0.002:d=0.026:curve=exp,volume=1.3[c1];anoisesrc=d=0.03:c=white:a=1:seed=7,highpass=f=2200,afade=t=out:st=0.002:d=0.026:curve=exp,volume=1.0,adelay=20|20[c2];anoisesrc=d=0.5:c=pink:a=0.6:seed=3,bandpass=f=3100:width_type=h:w=900,afade=t=out:st=0.01:d=0.45:curve=exp,volume=0.9,adelay=25|25[tail];sine=f=180:d=0.12,afade=t=out:st=0.005:d=0.11:curve=exp,volume=0.5[thump];[c1][c2][tail][thump]amix=inputs=4:duration=longest:normalize=0,alimiter=limit=0.9",
  whoosh: "anoisesrc=d=0.9:c=pink:a=0.9,highpass=f=250,lowpass=f=6000,afade=t=in:d=0.55:curve=exp,afade=t=out:st=0.55:d=0.35,volume=1.4",
  impact: "anoisesrc=d=0.6:c=pink:a=0.8,highpass=f=300,lowpass=f=5000,afade=t=in:d=0.45:curve=exp,afade=t=out:st=0.45:d=0.15[w];sine=f=52:d=0.9,volume=2.2,afade=t=out:st=0.05:d=0.85,adelay=450|450[b];[w][b]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.9",
  pop: "sine=f=1100:d=0.14,afade=t=out:st=0.005:d=0.13:curve=exp,volume=1.2[a];sine=f=550:d=0.14,afade=t=out:st=0.005:d=0.12,volume=0.8[b];[a][b]amix=inputs=2:normalize=0",
};

export async function builtinSfx(kind: string) {
  if (!BUILTIN[kind]) return null;
  const rel = `audio/builtin_${kind}_v2.m4a`;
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
export async function soundFor(s: SoundSettings, remakeId: string, market: string, pick?: { music?: boolean | null; fx?: boolean | null }) {
  // The reel's own choice wins; otherwise the Settings switch.
  const wantMusic = pick?.music ?? s.on, wantFx = pick?.fx ?? s.on;
  if (!wantMusic && !wantFx) return null;
  const intro = !wantFx ? null : s.intro === "custom" ? (s.introFile && (await exists(s.introFile)) ? s.introFile : null) : s.intro === "none" ? null : await builtinSfx(s.intro).catch(() => null);
  const outro = !wantFx ? null : s.outro === "custom" ? (s.outroFile && (await exists(s.outroFile)) ? s.outroFile : null) : !s.outro || s.outro === "none" ? null : await builtinSfx(s.outro).catch(() => null);
  const track = wantMusic ? pickTrack(s, remakeId, market) : null;
  const music = track && (await exists(track.file)) ? track.file : null;
  if (!intro && !music && !outro) return null;
  const label = (k: string, file: string | null) => !file ? null : k === "custom" ? "my file" : k;
  return { names: { music: music ? track!.name : null, intro: label(s.intro, intro), outro: label(s.outro, outro) }, outro: outro ? abs(outro) : null, outroVolume: Math.min(1.5, Math.max(0, s.outroVolume ?? 0.9)), intro: intro ? abs(intro) : null, introVolume: Math.min(1.5, Math.max(0, s.introVolume ?? 0.8)), music: music ? abs(music) : null, musicVolume: Math.min(1, Math.max(0, s.musicVolume ?? 0.18)), track: track?.name || null };
}

/** Saves an uploaded sound as 48 kHz stereo AAC (any mp3/wav/m4a works). Music is cut to 3 minutes. */
export async function saveSound(kind: "intro" | "outro" | "music", id: string, input: string, cut?: { start?: number; length?: number }) {
  await ensureDir("audio");
  const rel = `audio/${kind}_${id}.m4a`;
  // A video works too: its sound is taken. For an intro, cut the part you want (e.g. the first 0.35 s, before the voice starts).
  const start = Math.max(0, Number(cut?.start) || 0);
  const len = kind !== "music" ? Math.min(4, Math.max(0.1, Number(cut?.length) || 4)) : 180;
  const fadeOut = kind !== "music" ? ["-af", `afade=t=out:st=${Math.max(0, len - Math.min(0.08, len / 3)).toFixed(3)}:d=${Math.min(0.08, len / 3).toFixed(3)}`] : [];
  await ff(["-ss", start.toFixed(3), "-i", input, "-vn", "-t", String(len), ...fadeOut, "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "160k", abs(rel)])
    .catch(() => { throw Object.assign(new Error("This file is not a sound (use MP3, WAV or M4A)"), { status: 400 }); });
  return rel;
}
