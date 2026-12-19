import { q } from "@/lib/db";
import { fail, isUuid, json, route } from "@/lib/http";
import { fileUrl } from "@/lib/storage";
import { rm } from "node:fs/promises";
import { abs } from "@/lib/storage";
import { getRemake, setRemake } from "@/lib/remake/store";
import { description, firstComment } from "@/lib/remake/comment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function view(id: string) {
  const r = await getRemake(id);
  const jobs = await q(`SELECT type, status, error FROM jobs WHERE remake_id=$1 AND status IN ('queued','running') ORDER BY id`, [id]);
  const articleUrl = (r.plan as any)?.article_url || "";
  return {
    ...r,
    source_url: fileUrl(r.source_path),
    reference_url: fileUrl(r.reference_path),
    video_url: fileUrl(r.video_path),
    jobs,
    facebook_text: r.plan ? description(r.plan.facebook, r.market) : null,
    first_comment: r.plan ? firstComment(r.market, r.plan.facebook.comment_tease, articleUrl) : null,
  };
}

export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  return json(await view(id));
});

// Edit settings of the remake, or any text of the plan before generating.
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const r = await getRemake(id);
  const b = await req.json();
  const fields: Record<string, unknown> = {};
  if (typeof b.title === "string") fields.title = b.title.slice(0, 120);
  if (b.market === "pl" || b.market === "us") fields.market = b.market;
  if (b.voice_mode === "in_model" || b.voice_mode === "elevenlabs") fields.voice_mode = b.voice_mode;
  if (b.target_seconds !== undefined) fields.target_seconds = b.target_seconds ? Math.min(30, Math.max(3, Number(b.target_seconds))) : null;
  if (typeof b.notes === "string") fields.notes = b.notes;
  if (r.plan) {
    const plan: any = { ...r.plan };
    for (const k of ["reference_image_prompt", "video_prompt", "voice_text", "secret", "article_url"]) if (typeof b[k] === "string") plan[k] = b[k];
    if (b.use_fixed_prompt && r.review?.fixed_video_prompt) plan.video_prompt = r.review.fixed_video_prompt;
    if (b.target_seconds) plan.target_seconds = fields.target_seconds;
    if (b.facebook && typeof b.facebook === "object") plan.facebook = { ...plan.facebook, ...b.facebook };
    fields.plan = plan;
  }
  if (Object.keys(fields).length) await setRemake(id, fields);
  return json(await view(id));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  await q(`DELETE FROM remakes WHERE id=$1`, [id]);
  await rm(abs(`remakes/${id}`), { recursive: true, force: true }).catch(() => {});
  return json({ ok: true });
});
