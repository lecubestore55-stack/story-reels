import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fail, json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { getIntegrations, saveIntegrations, type SoundSettings } from "@/lib/settings";
import { builtinSfx, saveSound } from "@/lib/remake/sound";
import { abs, fileUrl } from "@/lib/storage";
import { MARKET_KEYS } from "@/lib/remake/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const view = async (s: SoundSettings) => ({
  ...s,
  introUrl: s.intro === "custom" ? fileUrl(s.introFile) : fileUrl(await builtinSfx(s.intro).catch(() => null)),
  outroUrl: s.outro === "custom" ? fileUrl(s.outroFile) : fileUrl(await builtinSfx(s.outro).catch(() => null)),
  builtins: Object.fromEntries(await Promise.all(["tak", "tak_echo", "snap", "whoosh", "impact", "pop"].map(async (k) => [k, fileUrl(await builtinSfx(k).catch(() => null))]))),
  tracks: s.tracks.map((t) => ({ ...t, url: fileUrl(t.file) })),
});
const save = async (s: SoundSettings) => { await saveIntegrations({ sound: s } as any); return json({ sound: await view(s) }); };

export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  return json({ sound: await view((await getIntegrations()).sound) });
});

// Upload: form fields kind=intro|music, file, name (music), markets (comma list, music).
export const POST = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const f = await req.formData();
  const file = f.get("file");
  const kind = f.get("kind") === "intro" ? "intro" : f.get("kind") === "outro" ? "outro" : "music";
  if (!file || typeof file === "string") return fail("Choose a sound file");
  if (file.size > 300 * 1024 * 1024) return fail("The file is too big (300 MB max)");
  const tmp = path.join(tmpdir(), `snd_${randomUUID()}${path.extname(file.name || "") || ".bin"}`);
  await writeFile(tmp, Buffer.from(await file.arrayBuffer()));
  const s = (await getIntegrations()).sound;
  try {
    const id = randomUUID().slice(0, 8);
    const rel = await saveSound(kind, id, tmp, { start: Number(f.get("start") || 0), length: Number(f.get("length") || 0) });
    if (kind === "intro") return save({ ...s, intro: "custom", introFile: rel });
    if (kind === "outro") return save({ ...s, outro: "custom", outroFile: rel });
    const markets = String(f.get("markets") || "").split(",").map((m) => m.trim()).filter((m) => (MARKET_KEYS as string[]).includes(m));
    const name = String(f.get("name") || file.name || "Music").replace(/\.[a-z0-9]+$/i, "").slice(0, 80);
    return save({ ...s, tracks: [...s.tracks, { id, name, file: rel, markets }] });
  } finally { await rm(tmp, { force: true }); }
});

// Change: { on, intro, introVolume, musicVolume } or { removeTrack: id } or { trackMarkets: { id, markets } }.
export const PATCH = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const b = await req.json().catch(() => ({}));
  const s = { ...(await getIntegrations()).sound };
  if (typeof b.on === "boolean") s.on = b.on;
  if (["none", "tak", "snap", "whoosh", "impact", "pop", "custom"].includes(b.intro)) s.intro = b.intro;
  if (b.introVolume !== undefined) s.introVolume = Math.min(1.5, Math.max(0, Number(b.introVolume) || 0));
  if (["none", "tak_echo", "custom"].includes(b.outro)) s.outro = b.outro;
  if (b.outroVolume !== undefined) s.outroVolume = Math.min(1.5, Math.max(0, Number(b.outroVolume) || 0));
  if (b.musicVolume !== undefined) s.musicVolume = Math.min(1, Math.max(0, Number(b.musicVolume) || 0));
  if (b.removeTrack) {
    const t = s.tracks.find((x) => x.id === b.removeTrack);
    if (t) await rm(abs(t.file), { force: true });
    s.tracks = s.tracks.filter((x) => x.id !== b.removeTrack);
  }
  if (b.trackMarkets?.id) s.tracks = s.tracks.map((t) => t.id === b.trackMarkets.id ? { ...t, markets: (b.trackMarkets.markets || []).filter((m: string) => (MARKET_KEYS as string[]).includes(m)) } : t);
  return save(s);
});
