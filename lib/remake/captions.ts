// CapCut-style captions burned into the video, timed on the ElevenLabs voice word by word:
// 2-3 words at a time, big bold white text with a black outline, the spoken word in yellow,
// a small "pop" when each group appears.
import { writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";

export interface Word { text: string; start: number; end: number }

const num = (v: any) => (typeof v === "number" && isFinite(v) ? v : Number(v));

/** Word timings from fal's ElevenLabs output, whatever shape it has; even split as a fallback. */
export function wordsFromTts(out: any, text: string, speechSeconds: number): { words: Word[]; timed: boolean } {
  // 1) a list of words with times
  const list = out?.timestamps || out?.words || out?.word_timestamps;
  if (Array.isArray(list) && list.length) {
    const words = list
      .map((w: any) => ({ text: String(w.text ?? w.word ?? "").trim(), start: num(w.start ?? w.start_time ?? w.start_s), end: num(w.end ?? w.end_time ?? w.end_s) }))
      .filter((w: Word) => w.text && isFinite(w.start) && isFinite(w.end));
    if (words.length) return { words, timed: true };
  }
  // 2) ElevenLabs character alignment
  const al = out?.alignment || out?.normalized_alignment || out?.timestamps?.alignment;
  if (al?.characters?.length && al.character_start_times_seconds?.length) {
    const words: Word[] = [];
    let cur: Word | null = null;
    al.characters.forEach((ch: string, i: number) => {
      const st = num(al.character_start_times_seconds[i]);
      const en = num(al.character_end_times_seconds?.[i] ?? st);
      if (/\s/.test(ch)) { if (cur) words.push(cur); cur = null; return; }
      if (!cur) cur = { text: ch, start: st, end: en };
      else { cur.text += ch; cur.end = en; }
    });
    if (cur) words.push(cur);
    if (words.length) return { words, timed: true };
  }
  // 3) fallback: spread the words over the speech by their length
  const tokens = text.split(/\s+/).filter(Boolean);
  const weight = tokens.map((t) => t.length + 2);
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  let t = 0;
  const words = tokens.map((tok, i) => {
    const d = (speechSeconds * weight[i]) / total;
    const w = { text: tok, start: t, end: t + d };
    t += d;
    return w;
  });
  return { words, timed: false };
}

const ts = (s: number) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), sec = Math.floor((cs % 6000) / 100), c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
};
const clean = (s: string) => s.replace(/\\/g, "/").replace(/[{}]/g, (m) => (m === "{" ? "(" : ")"));

/** Group words into short captions: max 3 words / ~18 characters, a new group after . ! ? */
function chunks(words: Word[]): Word[][] {
  const out: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    const len = cur.reduce((a, x) => a + x.text.length + 1, 0) + w.text.length;
    if (cur.length && (cur.length >= 3 || len > 18)) { out.push(cur); cur = []; }
    cur.push(w);
    if (/[.!?…:]$/.test(w.text)) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * ASS subtitle file. `delay` and `tempo` map voice times to video times (the voice is started
 * after a short pause and may be sped up to fit the clip).
 */
export type CaptionPos = "top" | "middle" | "bottom";

export function buildAss(words: Word[], o: { width: number; height: number; delay: number; tempo: number; videoSeconds: number; rtl?: boolean; pos?: CaptionPos }): string {
  const map = (t: number) => o.delay + t / o.tempo;
  const W = o.width, H = o.height;
  const size = Math.round(H * 0.052);
  // top: over the background, above the food; bottom stays above Facebook's name/description overlay.
  const pos = o.pos || "top";
  const align = pos === "top" ? 8 : pos === "middle" ? 5 : 2;
  const marginV = Math.round(H * (pos === "top" ? 0.13 : pos === "middle" ? 0 : 0.3));
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,DejaVu Sans,${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(H * 0.0055))},${Math.max(1, Math.round(H * 0.002))},${align},${Math.round(W * 0.07)},${Math.round(W * 0.07)},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const groups = chunks(words);
  const lines: string[] = [];
  groups.forEach((g, gi) => {
    const gStart = map(g[0].start);
    const next = groups[gi + 1];
    let gEnd = map(g[g.length - 1].end);
    if (next && map(next[0].start) - gEnd < 0.35) gEnd = map(next[0].start); // no flicker between groups
    gEnd = Math.min(gEnd + (next ? 0 : 0.4), o.videoSeconds);
    if (o.rtl) {
      // Right-to-left (Hebrew…): an inline colour tag breaks the word order in libass, so the whole
      // group is shown in one colour, with the same pop.
      lines.push(`Dialogue: 0,${ts(gStart)},${ts(gEnd)},Cap,,0,0,0,,{\\fscx112\\fscy112\\t(0,90,\\fscx100\\fscy100)}${clean(g.map((x) => x.text).join(" "))}`);
      return;
    }
    g.forEach((w, wi) => {
      const st = wi === 0 ? gStart : map(w.start);
      const en = wi < g.length - 1 ? map(g[wi + 1].start) : gEnd;
      if (en <= st) return;
      const text = g.map((x, xi) => (xi === wi ? `{\\c&H00D7FF&}${clean(x.text)}{\\c&HFFFFFF&}` : clean(x.text))).join(" ");
      const pop = wi === 0 ? "{\\fscx112\\fscy112\\t(0,90,\\fscx100\\fscy100)}" : "";
      lines.push(`Dialogue: 0,${ts(st)},${ts(en)},Cap,,0,0,0,,${pop}${text}`);
    });
  });
  return head + lines.join("\n") + "\n";
}

/** Final reel size: Facebook Reels full HD, vertical. */
export const FINAL_W = 1080, FINAL_H = 1920;

/**
 * Final encode at 1080x1920: upscale (lanczos), pad to 9:16 if needed, burn the captions when an .ass is given.
 * Only this step re-encodes, so the generated video is never compressed twice.
 */
export interface FinalSound { intro: string | null; introVolume: number; music: string | null; musicVolume: number; outro?: string | null; outroVolume?: number }

export async function renderFinal(video: string, output: string, captions?: { assFile: string; ass: string }, sound?: FinalSound | null) {
  const filters = [`scale=${FINAL_W}:${FINAL_H}:force_original_aspect_ratio=decrease:flags=lanczos`, `pad=${FINAL_W}:${FINAL_H}:(ow-iw)/2:(oh-ih)/2:color=black`, "setsar=1"];
  if (captions) {
    await writeFile(captions.assFile, captions.ass, "utf8");
    const esc = captions.assFile.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
    filters.push(`subtitles='${esc}'`);
  }
  // Music (looped, lowered while the voice speaks) and the intro effect at 0 s, mixed with the reel's own sound.
  const inputs = ["-i", video];
  let audioMap: string[] = [];
  let complex = "";
  if (sound && (sound.music || sound.intro || sound.outro)) {
    const parts: string[] = ["[0:a]aresample=48000,asplit=2[main][key]"];
    const mixIn = ["[main]"];
    let n = 1;
    if (sound.music) {
      inputs.push("-stream_loop", "-1", "-i", sound.music);
      parts.push(`[${n}:a]aresample=48000,volume=${sound.musicVolume.toFixed(2)}[mus]`, `[mus][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[duck]`);
      mixIn.push("[duck]"); n++;
    } else parts[0] = "[0:a]aresample=48000[main]";
    if (sound.intro) {
      inputs.push("-i", sound.intro);
      parts.push(`[${n}:a]aresample=48000,volume=${sound.introVolume.toFixed(2)}[fx]`);
      mixIn.push("[fx]"); n++;
    }
    if (sound.outro) {
      // Placed so that its tail ends with the reel.
      const [vd, od] = await Promise.all([probeSecs(video), probeSecs(sound.outro)]);
      const at = Math.max(0, vd - od - 0.05);
      inputs.push("-i", sound.outro);
      parts.push(`[${n}:a]aresample=48000,volume=${(sound.outroVolume ?? 0.9).toFixed(2)},adelay=${Math.round(at * 1000)}|${Math.round(at * 1000)}[ox]`);
      mixIn.push("[ox]"); n++;
    }
    parts.push(`${mixIn.join("")}amix=inputs=${mixIn.length}:duration=first:normalize=0,alimiter=limit=0.95[aout]`);
    complex = parts.join(";");
    audioMap = ["-map", "0:v", "-map", "[aout]"];
  }
  await new Promise<void>((resolve, reject) => {
    const p = spawn("ffmpeg", ["-y", ...inputs, ...(complex ? ["-filter_complex", complex] : []), ...audioMap, "-vf", filters.join(","), "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-maxrate", "16M", "-bufsize", "32M", "-profile:v", "high", "-level", "4.2", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", output], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error(`final render failed: ${err.slice(-600)}`))));
  });
}

/** Kept for callers that only burn captions. */
export async function burnCaptions(video: string, assFile: string, output: string, ass: string) {
  await renderFinal(video, output, { assFile, ass });
}

function probeSecs(file: string) {
  return new Promise<number>((resolve) => {
    const p = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", () => resolve(Number(out.trim()) || 0));
    p.on("error", () => resolve(0));
  });
}
