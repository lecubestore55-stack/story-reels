import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { one, q } from "@/lib/db";
import { enqueueRemake } from "@/lib/jobs";
import { fail, json, route } from "@/lib/http";
import { fileUrl, saveBuffer } from "@/lib/storage";
import { currentUser } from "@/lib/currentUser";
import { isMarket } from "@/lib/remake/markets";
import { getIntegrations } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  if (new URL(req.url).searchParams.get("defaults")) return json({ captions: (await getIntegrations()).captionsDefault });
  const rows = await q(
    `SELECT r.id, r.title, r.status, r.error, r.market, r.source_path, r.video_path, r.reference_path, r.plan->>'dish' AS dish, r.created_at,
            r.owner_id, COALESCE(us.username, CASE WHEN r.owner_id='admin' THEN 'admin' END) AS owner
       FROM remakes r LEFT JOIN users us ON us.id::text = r.owner_id
      WHERE ($1 = 'admin' OR r.owner_id = $2)
      ORDER BY r.created_at DESC LIMIT 300`,
    [u.role, u.uid],
  );
  return json(rows.map((r) => ({ ...r, source_url: fileUrl(r.source_path), video_url: fileUrl(r.video_path), reference_url: fileUrl(r.reference_path) })));
});

const ALLOWED = new Set([".mp4", ".mov", ".webm", ".m4v"]);

export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const form = await req.formData();
  const video = form.get("video");
  if (!(video instanceof File) || video.size === 0) return fail("Choose a video file");
  if (video.size > 300 * 1024 * 1024) return fail("Video is larger than 300 MB");
  const ext = (path.extname(video.name) || ".mp4").toLowerCase();
  if (!ALLOWED.has(ext)) return fail("Upload an MP4, MOV, WEBM or M4V video");
  const id = randomUUID();
  const rel = `remakes/${id}/source${ext === ".m4v" ? ".mp4" : ext}`;
  const buf = Buffer.from(await video.arrayBuffer());
  await saveBuffer(rel, buf);
  const hash = createHash("sha256").update(buf).digest("hex");
  const market = isMarket(form.get("market")) ? String(form.get("market")) : "pl";
  const secs = Number(form.get("target_seconds") || 0);
  const voice = form.get("voice_mode") === "elevenlabs" ? "elevenlabs" : "in_model";
  const title = String(form.get("title") || "").trim() || video.name.replace(/\.[^.]+$/, "").slice(0, 80);
  const notes = String(form.get("notes") || "").trim() || null;
  const recipeText = String(form.get("recipe_text") || "").trim() || null;
  const recipeUrl = String(form.get("recipe_url") || "").trim() || null;
  if (recipeUrl && !/^https?:\/\//i.test(recipeUrl)) return fail("The recipe link must start with http:// or https://");
  const cd = (await getIntegrations()).captionsDefault;
  const captions = form.has("captions") ? form.get("captions") === "on" : cd.on;
  await one(
    `INSERT INTO remakes(id, title, source_path, notes, market, target_seconds, voice_mode, owner_id, recipe_text, recipe_url, captions, captions_pos, source_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [id, title, rel, notes, market, secs > 0 ? Math.min(30, Math.round(secs)) : null, voice, u.uid, recipeText, recipeUrl, captions, cd.pos, hash],
  );
  await enqueueRemake("remake_analyze", id);
  return json({ id }, 201);
});
