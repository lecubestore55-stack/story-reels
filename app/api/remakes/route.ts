import { randomUUID } from "node:crypto";
import path from "node:path";
import { one, q } from "@/lib/db";
import { enqueueRemake } from "@/lib/jobs";
import { fail, json, route } from "@/lib/http";
import { fileUrl, saveBuffer } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async () => {
  const rows = await q(`SELECT id, title, status, error, market, source_path, video_path, reference_path, plan->>'dish' AS dish, created_at
                          FROM remakes ORDER BY created_at DESC`);
  return json(rows.map((r) => ({ ...r, source_url: fileUrl(r.source_path), video_url: fileUrl(r.video_path), reference_url: fileUrl(r.reference_path) })));
});

const ALLOWED = new Set([".mp4", ".mov", ".webm", ".m4v"]);

export const POST = route(async (req: Request) => {
  const form = await req.formData();
  const video = form.get("video");
  if (!(video instanceof File) || video.size === 0) return fail("Choose a video file");
  if (video.size > 300 * 1024 * 1024) return fail("Video is larger than 300 MB");
  const ext = (path.extname(video.name) || ".mp4").toLowerCase();
  if (!ALLOWED.has(ext)) return fail("Upload an MP4, MOV, WEBM or M4V video");
  const id = randomUUID();
  const rel = `remakes/${id}/source${ext === ".m4v" ? ".mp4" : ext}`;
  await saveBuffer(rel, Buffer.from(await video.arrayBuffer()));
  const market = form.get("market") === "us" ? "us" : "pl";
  const secs = Number(form.get("target_seconds") || 0);
  const voice = form.get("voice_mode") === "elevenlabs" ? "elevenlabs" : "in_model";
  const title = String(form.get("title") || "").trim() || video.name.replace(/\.[^.]+$/, "").slice(0, 80);
  const notes = String(form.get("notes") || "").trim() || null;
  await one(
    `INSERT INTO remakes(id, title, source_path, notes, market, target_seconds, voice_mode) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [id, title, rel, notes, market, secs > 0 ? Math.min(30, Math.round(secs)) : null, voice],
  );
  await enqueueRemake("remake_analyze", id);
  return json({ id }, 201);
});
