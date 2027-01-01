// Duplicate: makes the same reel again in the same country, from the same original video (everything new:
// plan, image, video, voice). In a campaign the copy waits in the campaign's line; else it starts right away.
import path from "node:path";
import { copyFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { one } from "@/lib/db";
import { fail, isUuid, json, route } from "@/lib/http";
import { abs, ensureDir } from "@/lib/storage";
import { enqueueRemake } from "@/lib/jobs";
import { canSee, currentUser } from "@/lib/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const u = await currentUser(req);
  const r = await one<any>(`SELECT * FROM remakes WHERE id=$1`, [id]);
  if (!r || !canSee(u, r.owner_id)) return fail("Not found", 404);
  if (r.import_state && r.import_state !== "done") return fail("The original video is not downloaded yet: wait, then duplicate.");
  if (!r.source_path) return fail("This reel has no original video to copy.");
  const nid = randomUUID();
  const ext = path.extname(r.source_path) || ".mp4";
  const rel = `remakes/${nid}/source${ext}`;
  await ensureDir(`remakes/${nid}`);
  await copyFile(abs(r.source_path), abs(rel)).catch(() => { throw Object.assign(new Error("The original video file is missing on the server."), { status: 400 }); });
  const copies = await one<{ n: number }>(`SELECT count(*)::int AS n FROM remakes WHERE duplicate_of = $1`, [r.duplicate_of || r.id]);
  const title = `${String(r.title || "Reel").replace(/ \(\d+\)$/, "").slice(0, 70)} (${(copies?.n || 0) + 2})`;
  const inCampaign = !!r.campaign_id;
  await one(
    `INSERT INTO remakes(id, title, source_path, source_url, source_hash, notes, market, target_seconds, voice_mode, owner_id, recipe_text, recipe_url,
                         captions, captions_pos, hook_first, sound_music, sound_fx, campaign_id, autopilot, import_state, duplicate_of, stop_line)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'done',$20,$21) RETURNING id`,
    [nid, title, rel, r.source_url, r.source_hash, r.notes, r.market, r.target_seconds, r.voice_mode, r.owner_id, r.recipe_text, r.recipe_url,
     r.captions, r.captions_pos, r.hook_first, r.sound_music, r.sound_fx, r.campaign_id, inCampaign ? "waiting" : null, r.duplicate_of || r.id, !!r.stop_line]);
  if (!inCampaign) await enqueueRemake("remake_analyze", nid);
  return json({ id: nid, campaign: r.campaign_id }, 201);
});
