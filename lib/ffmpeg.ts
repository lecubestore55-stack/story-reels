import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config";

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code, signal) => {
      if (code === 0) return resolve(out);
      const why = signal ? `killed by ${signal}${signal === "SIGKILL" ? " — probably out of memory" : ""}` : `exit code ${code}`;
      reject(new Error(`${cmd} failed (${why}): ${err.slice(-1500)}`));
    });
  });
}

export async function probe(file: string): Promise<{ duration: number; hasAudio: boolean }> {
  const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file]);
  const j = JSON.parse(out);
  return {
    duration: Number(j.format?.duration || 0),
    hasAudio: (j.streams || []).some((s: any) => s.codec_type === "audio"),
  };
}

/** The burn-in font has no emoji: turn pointing emoji into arrows and drop the rest. */
export function plainText(text: string): string {
  return text
    .replace(/👇|⬇️?/gu, "↓").replace(/👉|➡️?/gu, "→").replace(/👆|⬆️?/gu, "↑")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Break hook text into short lines so it fits a 1080 px wide reel. */
export function wrapText(text: string, maxChars = 24, maxLines = 4): string[] {
  const words = plainText(text).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars && line) {
      lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/[.,!?]*$/, "") + "…";
    return kept;
  }
  return lines;
}

// Paths inside a filtergraph need ':' and '\' and quotes escaped.
const esc = (p: string) => p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");

type RenderOpts = {
  clips: string[];          // absolute paths, in order
  output: string;           // absolute path
  hookText?: string | null;
  music?: string | null;    // absolute path
  workDir: string;          // absolute temp dir for text files
  subtitles?: (string | null)[]; // one line of dialogue per clip (null = none), shown while that clip plays
  shotSeconds?: number;     // keep only the first N seconds of each clip (0/undefined = whole clip)
  shotList?: number[] | null; // per-clip length (copies a reference's rhythm); overrides shotSeconds
  endText?: string | null;  // curiosity card shown over the last seconds ("Full story in the comments 👇")
  voiceover?: string | null; // absolute path: narration over the whole reel (scene sound is lowered under it)
  voiceoverText?: string | null; // its words, shown as captions in short chunks (most people watch muted)
};

/**
 * Render the reel at 1080x1920. If the container kills ffmpeg (low memory on small cloud
 * plans), try again at 720x1280 with a single thread, which needs far less memory.
 */
export async function renderReel(opts: RenderOpts) {
  try {
    return await renderAt(opts, 1080, Number(process.env.FFMPEG_THREADS || 2));
  } catch (e: any) {
    if (!/killed by|out of memory|Cannot allocate/i.test(String(e?.message))) throw e;
    console.warn("ffmpeg was killed, retrying at 720x1280 with 1 thread");
    return renderAt(opts, 720, 1);
  }
}

async function renderAt(opts: RenderOpts, width: number, threads: number) {
  const W = width, H = Math.round((width * 16) / 9);
  const k = width / 1080; // scale text with the frame
  if (!opts.clips.length) throw new Error("No clips to render");
  await mkdir(opts.workDir, { recursive: true });
  await mkdir(path.dirname(opts.output), { recursive: true });

  const cutAll = opts.shotSeconds && opts.shotSeconds > 0 ? opts.shotSeconds : 0;
  const cutOf = (i: number) => (opts.shotList?.length === opts.clips.length ? opts.shotList[i] : cutAll) || 0;
  const raw = await Promise.all(opts.clips.map(probe));
  // A trimmed shot skips the first ~0.4 s when there is room: video models start almost still (the start frame),
  // so a 1-second cut taken from the very beginning shows nothing happening.
  const startOf = (i: number) => {
    const c = cutOf(i);
    return c && raw[i].duration - c > 0.6 ? Math.min(0.4, raw[i].duration - c - 0.2) : 0;
  };
  // Copying a reference shot by shot: when a clip holds more action than the shot's length (models act slowly),
  // play it faster (up to 1.3×) instead of cutting the end — the reference's fast, punchy movement, nothing lost.
  const speedOf = (i: number) => {
    if (opts.shotList?.length !== opts.clips.length || !cutOf(i)) return 1;
    const sp = (raw[i].duration - 0.2) / cutOf(i);
    return sp > 1.05 ? Math.min(1.3, sp) : 1;
  };
  const infos = raw.map((info, i) => (cutOf(i) ? { ...info, duration: Math.min(info.duration - startOf(i), cutOf(i)) } : info));
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error", "-filter_complex_threads", "1"];
  opts.clips.forEach((c, i) => {
    if (speedOf(i) > 1) args.push("-ss", "0.2", "-i", c);
    else args.push(...(startOf(i) ? ["-ss", startOf(i).toFixed(2)] : []), ...(cutOf(i) ? ["-t", cutOf(i).toFixed(2)] : []), "-i", c);
  });
  const musicIndex = opts.music ? opts.clips.length : -1;
  if (opts.music) args.push("-stream_loop", "-1", "-i", opts.music);
  const voIndex = opts.voiceover ? opts.clips.length + (opts.music ? 1 : 0) : -1;
  if (opts.voiceover) args.push("-i", opts.voiceover);

  const f: string[] = [];
  const concatInputs: string[] = [];
  infos.forEach((info, i) => {
    const sp = speedOf(i);
    const vfast = sp > 1 ? `setpts=(PTS-STARTPTS)/${sp.toFixed(3)},trim=duration=${info.duration.toFixed(3)},setpts=PTS-STARTPTS,` : "";
    const afast = sp > 1 ? `atempo=${sp.toFixed(3)},atrim=duration=${info.duration.toFixed(3)},asetpts=PTS-STARTPTS,` : "";
    f.push(`[${i}:v]${vfast}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,setsar=1,format=yuv420p[v${i}]`);
    if (info.hasAudio) f.push(`[${i}:a]${afast}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${info.duration.toFixed(3)}[a${i}]`);
    else f.push(`aevalsrc=0:channel_layout=stereo:sample_rate=44100:d=${info.duration.toFixed(3)},aformat=sample_fmts=fltp[a${i}]`);
    concatInputs.push(`[v${i}][a${i}]`);
  });
  f.push(`${concatInputs.join("")}concat=n=${infos.length}:v=1:a=1[vc][ac]`);

  // ---- Text overlays: hook (top), subtitles (bottom), end card (centre, last seconds).
  const total = infos.reduce((a, b) => a + b.duration, 0);
  const endDur = opts.endText ? Math.min(3, Math.max(1.5, (infos.at(-1)?.duration || 3) * 0.5)) : 0;
  const endAt = Math.max(0, total - endDur);
  const font = `fontfile='${esc(config.fontFile)}'`;
  const chain: string[] = [];
  let n = 0;
  const textFile = async (text: string) => {
    const tf = path.join(opts.workDir, `t_${n++}.txt`);
    await writeFile(tf, text, "utf8");
    return `textfile='${esc(tf)}'`;
  };
  const when = (a: number, b: number) => `enable='between(t,${a.toFixed(2)},${b.toFixed(2)})'`;

  // Hook text: white box, black bold text (classic story-reel look). Hidden while the end card shows.
  const hook = opts.hookText ? wrapText(opts.hookText) : [];
  for (let i = 0; i < hook.length; i++) {
    chain.push(
      `drawtext=${font}:${await textFile(hook[i])}:fontsize=${Math.round(62 * k)}:fontcolor=black:` +
        `box=1:boxcolor=white@0.96:boxborderw=${Math.round(18 * k)}:x=(w-text_w)/2:y=${Math.round((210 + i * 92) * k)}` +
        (endDur ? `:${when(0, endAt)}` : ""),
    );
  }

  // Subtitles: each clip's dialogue, low on the screen but above Facebook's caption area.
  let t0 = 0;
  for (let c = 0; c < infos.length; c++) {
    const d = infos[c].duration;
    const line = opts.subtitles?.[c]?.trim();
    if (line) {
      const sub = wrapText(`“${line.replace(/^["“]|["”]$/g, "")}”`, 30, 3);
      const from = t0 + 0.2, to = Math.min(t0 + d - 0.1, endDur ? endAt : t0 + d);
      const base = Math.round(1330 * k) - (sub.length - 1) * Math.round(70 * k);
      for (let i = 0; i < sub.length; i++) {
        chain.push(
          `drawtext=${font}:${await textFile(sub[i])}:fontsize=${Math.round(50 * k)}:fontcolor=white:` +
            `borderw=${Math.round(4 * k)}:bordercolor=black@0.9:box=1:boxcolor=black@0.45:boxborderw=${Math.round(10 * k)}:` +
            `x=(w-text_w)/2:y=${base + i * Math.round(70 * k)}:${when(from, to)}`,
        );
      }
    }
    t0 += d;
  }

  // Voice-over captions: short chunks timed by word count over the narration's length.
  if (opts.voiceoverText && opts.voiceover && !opts.subtitles?.some((x) => x?.trim())) {
    const words = opts.voiceoverText.replace(/\s+/g, " ").trim().split(" ");
    const chunks: string[] = [];
    let cur: string[] = [];
    for (const w of words) {
      cur.push(w);
      if (cur.length >= 6 || /[.!?…]$/.test(w)) { chunks.push(cur.join(" ")); cur = []; }
    }
    if (cur.length) chunks.push(cur.join(" "));
    const voLen = Math.max(1, (await probe(opts.voiceover)).duration);
    const startAt = 0.3, stopAt = Math.min(startAt + voLen, endDur ? endAt : total);
    const perWord = (stopAt - startAt) / Math.max(1, words.length);
    let t = startAt;
    for (const ch of chunks) {
      const len = ch.split(" ").length * perWord;
      const sub = wrapText(ch, 26, 2);
      const base = Math.round(1330 * k) - (sub.length - 1) * Math.round(70 * k);
      for (let i = 0; i < sub.length; i++) {
        chain.push(
          `drawtext=${font}:${await textFile(sub[i])}:fontsize=${Math.round(54 * k)}:fontcolor=white:` +
            `borderw=${Math.round(5 * k)}:bordercolor=black@0.9:` +
            `x=(w-text_w)/2:y=${base + i * Math.round(72 * k)}:${when(t, Math.min(t + len, stopAt))}`,
        );
      }
      t += len;
    }
  }

  // End card: darken the last seconds and ask viewers to continue the story on the website.
  if (opts.endText && endDur) {
    chain.push(`drawbox=x=0:y=0:w=iw:h=ih:color=black@0.55:t=fill:${when(endAt, total + 1)}`);
    const card = wrapText(opts.endText, 20, 5);
    const lineH = Math.round(96 * k);
    const top = Math.round(H / 2 - (card.length * lineH) / 2);
    for (let i = 0; i < card.length; i++) {
      chain.push(
        `drawtext=${font}:${await textFile(card[i])}:fontsize=${Math.round(70 * k)}:fontcolor=white:` +
          `borderw=${Math.round(5 * k)}:bordercolor=black:x=(w-text_w)/2:y=${top + i * lineH}:${when(endAt, total + 1)}`,
      );
    }
  }

  let vLabel = "vc";
  if (chain.length) {
    f.push(`[vc]${chain.join(",")}[vt]`);
    vLabel = "vt";
  }

  let aLabel = "ac";
  if (musicIndex >= 0) {
    f.push(`[${musicIndex}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=0.25[mu]`);
    f.push(`[ac][mu]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[am]`);
    aLabel = "am";
  }
  if (voIndex >= 0) {
    // Narration starts after 0.3 s; the scene sound (sizzle, crunch, music) is lowered so the voice is clear.
    f.push(`[${aLabel}]volume=0.55[bg]`);
    f.push(`[${voIndex}:a]aresample=44100,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=300|300,volume=1.1[vo]`);
    f.push(`[bg][vo]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[avo]`);
    aLabel = "avo";
  }
  // Facebook plays reels loud: bring the whole mix to about -14 LUFS (AI clips often come out very quiet).
  f.push(`[${aLabel}]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=44100[aout]`);
  aLabel = "aout";

  args.push(
    "-filter_complex", f.join(";"),
    "-map", `[${vLabel}]`, "-map", `[${aLabel}]`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", String(threads),
    "-c:a", "aac", "-b:a", "160k",
    "-movflags", "+faststart",
    opts.output,
  );
  await run("ffmpeg", args);
  return probe(opts.output);
}

/**
 * Fit a voice line to a clip: start it after a short pause and pad/trim it to exactly the clip length,
 * so the lip-sync model gets audio and video of the same duration. Returns how long the speech itself is.
 */
export async function fitVoice(input: string, output: string, clipSeconds: number, leadSeconds = 0.3, pitch = 1): Promise<number> {
  const speech = (await probe(input)).duration;
  const ms = Math.round(leadSeconds * 1000);
  // pitch > 1 raises the voice without changing its speed (used to turn an adult voice into a child's).
  const shift = pitch !== 1 ? `aresample=44100,asetrate=${Math.round(44100 * pitch)},aresample=44100,atempo=${(1 / pitch).toFixed(4)},` : "";
  await run("ffmpeg", [
    "-y", "-i", input,
    "-af", `${shift}adelay=${ms}|${ms},apad`,
    "-t", clipSeconds.toFixed(2),
    "-ar", "44100", "-ac", "2", output,
  ]);
  return speech;
}

/** Copy the audio of a video to a WAV file (returns false when the video has no sound). */
export async function extractAudio(video: string, output: string): Promise<boolean> {
  if (!(await probe(video)).hasAudio) return false;
  await mkdir(path.dirname(output), { recursive: true });
  await run("ffmpeg", ["-y", "-i", video, "-vn", "-ar", "44100", "-ac", "2", output]);
  return true;
}

/** Mix several audio files into one (same length as the first). */
export async function mixAudio(inputs: string[], output: string, volumes: number[] = []): Promise<void> {
  await mkdir(path.dirname(output), { recursive: true });
  const args = ["-y"];
  for (const i of inputs) args.push("-i", i);
  const parts = inputs.map((_, i) => `[${i}:a]aresample=44100,volume=${volumes[i] ?? 1}[a${i}]`).join(";");
  const labels = inputs.map((_, i) => `[a${i}]`).join("");
  args.push("-filter_complex", `${parts};${labels}amix=inputs=${inputs.length}:duration=first:normalize=0[out]`, "-map", "[out]", "-ar", "44100", "-ac", "2", output);
  await run("ffmpeg", args);
}

/** Put a new soundtrack (one or more audio files mixed together) on a video without re-encoding the picture. */
export async function replaceAudio(video: string, audios: { file: string; volume?: number }[], output: string): Promise<void> {
  await mkdir(path.dirname(output), { recursive: true });
  const args = ["-y", "-i", video];
  for (const a of audios) args.push("-i", a.file);
  const parts = audios.map((a, i) => `[${i + 1}:a]aresample=44100,volume=${a.volume ?? 1}[a${i}]`).join(";");
  const labels = audios.map((_, i) => `[a${i}]`).join("");
  args.push(
    "-filter_complex", `${parts};${labels}amix=inputs=${audios.length}:duration=longest:normalize=0,apad[out]`,
    "-map", "0:v", "-map", "[out]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", output,
  );
  await run("ffmpeg", args);
}

/** Save one frame of a video as a JPG (used to take the dish from a reference reel). */
export async function grabFrame(video: string, seconds: number, output: string): Promise<void> {
  await mkdir(path.dirname(output), { recursive: true });
  await run("ffmpeg", ["-y", "-ss", Math.max(0, seconds).toFixed(2), "-i", video, "-frames:v", "1", "-q:v", "2", output]);
}

/** Width and height of a video's first stream. */
export async function videoSize(file: string): Promise<{ width: number; height: number }> {
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]);
    let s = "";
    p.stdout.on("data", (d) => (s += d));
    p.on("error", reject);
    p.on("close", () => resolve(s.trim()));
  });
  const [width, height] = out.split(",").map(Number);
  return { width: width || 0, height: height || 0 };
}
