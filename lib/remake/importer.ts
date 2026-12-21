// Download the original reel from its link with yt-dlp, and take its description as the recipe.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { abs, ensureDir } from "@/lib/storage";
import { getIntegrations } from "@/lib/settings";
import { enqueueRemake } from "@/lib/jobs";
import { getRemake, setRemake } from "./store";

const HOSTS = /^(www\.|m\.|web\.|mbasic\.)?(facebook\.com|fb\.watch|instagram\.com|tiktok\.com|vm\.tiktok\.com|youtube\.com|youtu\.be)$/i;

/** A reel link the importer accepts, cleaned (tracking parameters removed), or null. */
export function cleanReelUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (!/^https?:$/.test(u.protocol) || !HOSTS.test(u.hostname)) return null;
    for (const k of [...u.searchParams.keys()]) if (/^(mibextid|rdid|share_url|fs|s|igsh|utm_.+|fbclid|__cft__.*|__tn__)$/i.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString();
  } catch { return null; }
}

function run(args: string[], timeoutMs: number): Promise<{ out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.YTDLP_BIN || "yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => { p.kill("SIGKILL"); reject(new Error("The download took more than 10 minutes")); }, timeoutMs);
    p.on("error", (e) => { clearTimeout(timer); reject(new Error(e.message.includes("ENOENT") ? "yt-dlp is not installed on the server (redeploy with the new Dockerfile)" : e.message)); });
    p.on("close", (code) => { clearTimeout(timer); code === 0 ? resolve({ out, err }) : reject(new Error(explain(err) || `yt-dlp exited with ${code}`)); });
  });
}

/** Short, understandable reasons for the usual yt-dlp errors. */
function explain(err: string) {
  const line = err.split("\n").reverse().find((l) => /ERROR/.test(l)) || err.split("\n").filter(Boolean).pop() || "";
  if (/log ?in|cookies|checkpoint|authenticat/i.test(line)) return "The site asks to log in to see this video: add download cookies in Settings, or upload the video file";
  if (/private|unavailable|removed|not exist|404/i.test(line)) return "This video is private, deleted or not available";
  if (/max.?filesize|too large/i.test(line)) return "The video is larger than 300 MB";
  return line.replace(/^ERROR:\s*/, "").slice(0, 300);
}

export async function remakeImport(id: string) {
  const r = await getRemake(id);
  if (!r.source_url) throw new Error("No link to download");
  const s = await getIntegrations();
  const dir = `remakes/${id}`;
  await ensureDir(dir);
  const cookies = s.downloadCookies ? abs(`${dir}/.cookies.txt`) : null;
  if (cookies) await writeFile(cookies, s.downloadCookies, { mode: 0o600 });
  const base = ["--no-playlist", "--no-warnings", "--no-progress", ...(cookies ? ["--cookies", cookies] : [])];
  try {
    const info = JSON.parse((await run([...base, "-J", r.source_url], 120_000)).out || "{}");
    if ((info.duration || 0) > 180) throw new Error(`The video lasts ${Math.round(info.duration)} s: only short reels (3 min max) can be remade`);
    await run([...base, "-f", "bv*[ext=mp4][height<=1920]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b", "--merge-output-format", "mp4",
      "--max-filesize", "300M", "-o", abs(`${dir}/download.%(ext)s`), r.source_url], 10 * 60_000);
    const file = (await readdir(abs(dir))).find((f) => f.startsWith("download.") && !f.endsWith(".part"));
    if (!file) throw new Error("The download finished without a video file");
    await rename(abs(`${dir}/${file}`), abs(`${dir}/source.mp4`));
    const buf = await readFile(abs(`${dir}/source.mp4`));
    const description = String(info.description || "").trim();
    const firstLine = description.split("\n").map((l: string) => l.trim()).find((l: string) => l.length > 3) || info.title || "";
    const fresh = await getRemake(id);
    await setRemake(id, {
      source_path: `${dir}/source.mp4`,
      source_hash: createHash("sha256").update(buf).digest("hex"),
      import_state: "done",
      status: "uploaded",
      error: null,
      // The title the agent typed wins; else the first line of the reel's text.
      title: fresh.title.startsWith("Reel ") ? firstLine.replace(/[#@]\S+/g, "").trim().slice(0, 80) || fresh.title : fresh.title,
      // The reel's description is the recipe (ingredients, quantities, steps), unless one was pasted.
      recipe_text: fresh.recipe_text || (description ? description.slice(0, 6000) : null),
      notes: fresh.notes || (info.uploader ? `Original: ${info.uploader}` : null),
    });
    if (!fresh.autopilot) await enqueueRemake("remake_analyze", id);
  } catch (e: any) {
    await setRemake(id, { import_state: "failed", status: "failed", error: `download: ${e.message}` });
    throw e;
  } finally {
    if (cookies) await rm(cookies, { force: true }).catch(() => {});
    for (const f of await readdir(abs(dir)).catch(() => [] as string[])) if (f.startsWith("download.")) await rm(path.join(abs(dir), f), { force: true }).catch(() => {});
  }
}
