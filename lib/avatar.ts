// Account picture: data/avatars/<uid>.jpg (256x256), shown in the sidebar.
import { spawn } from "node:child_process";
import { rm, stat, writeFile } from "node:fs/promises";
import { abs, ensureDir, fileUrl } from "@/lib/storage";

const rel = (uid: string) => `avatars/${uid.replace(/[^a-zA-Z0-9-]/g, "")}.jpg`;

export async function avatarUrl(uid: string) {
  const s = await stat(abs(rel(uid))).catch(() => null);
  return s?.isFile() ? `${fileUrl(rel(uid))}?v=${Math.round(s.mtimeMs)}` : null;
}

export async function saveAvatar(uid: string, data: Buffer) {
  if (data.length > 8 * 1024 * 1024) throw Object.assign(new Error("The picture is too big (8 MB max)"), { status: 400 });
  await ensureDir("avatars");
  const tmp = abs(`avatars/${uid.replace(/[^a-zA-Z0-9-]/g, "")}.upload`);
  await writeFile(tmp, data);
  try {
    await new Promise<void>((resolve, reject) => {
      const p = spawn("ffmpeg", ["-v", "error", "-y", "-i", tmp, "-vf", "scale=256:256:force_original_aspect_ratio=increase,crop=256:256", "-frames:v", "1", "-q:v", "3", abs(rel(uid))], { stdio: ["ignore", "ignore", "pipe"] });
      p.on("error", reject);
      p.on("close", (c) => (c === 0 ? resolve() : reject(Object.assign(new Error("This file is not a picture (use JPG or PNG)"), { status: 400 }))));
    });
  } finally { await rm(tmp, { force: true }); }
}

export const removeAvatar = (uid: string) => rm(abs(rel(uid)), { force: true });
