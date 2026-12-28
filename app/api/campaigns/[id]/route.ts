// One campaign: its settings, numbers and reels. Launch, pause, finish, edit, delete.
import { q } from "@/lib/db";
import { fail, json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { fileUrl } from "@/lib/storage";
import { IMAGE_MODELS } from "@/lib/ai/imageModels";
import { listTemplates } from "@/lib/remake/commentTemplates";
import { ownerSites, campaignStats, canSee, cleanConfig, getCampaign, ownerPages } from "@/lib/remake/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function load(req: Request, id: string) {
  const u = await currentUser(req);
  const c = await getCampaign(id);
  if (!c || !canSee(u, c)) throw Object.assign(new Error("Not found"), { status: 404 });
  return { u, c };
}

export const GET = route(async (req: Request, { params }: Ctx) => {
  const { c } = await load(req, (await params).id);
  const reels = await q<any>(
    `SELECT r.id, r.title, r.status, r.autopilot, r.auto_note, r.created_at, r.auto_started_at, r.source_url, r.reference_path, r.error,
            r.plan->>'dish' AS dish,
            (SELECT json_agg(json_build_object('page', x.page_name, 'status', x.status, 'at', COALESCE(x.posted_at, x.scheduled_at), 'plays', x.plays) ORDER BY COALESCE(x.posted_at, x.scheduled_at))
               FROM remake_posts x WHERE x.remake_id = r.id) AS posts
       FROM remakes r WHERE r.campaign_id = $1 ORDER BY r.created_at DESC LIMIT 300`, [c.id]);
  const owner = await q<{ username: string }>(`SELECT username FROM users WHERE id::text=$1`, [c.owner_id]);
  return json({
    campaign: { ...c, owner: owner[0]?.username || c.owner_id },
    stats: (await campaignStats([c.id], c.config.tz))[c.id],
    reels: reels.map((r) => ({ ...r, reference_url: r.reference_path ? fileUrl(r.reference_path) : null, reference_path: undefined })),
    pages: await ownerPages(c.owner_id, c.market),
    imageModels: IMAGE_MODELS.map((m) => ({ id: m.id, label: m.label, note: m.note })),
    templates: (await listTemplates()).map((x) => ({ id: x.id, name: x.name, kind: x.kind, market: x.market })),
    sites: await ownerSites(c.owner_id),
  });
});

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { c } = await load(req, (await params).id);
  const b = await req.json().catch(() => ({}));
  if (b.status !== undefined) {
    if (!["running", "paused", "done"].includes(b.status)) return fail("Unknown status");
    await q(`UPDATE campaigns SET status=$2, note=NULL, started_at=COALESCE(started_at, CASE WHEN $2='running' THEN now() END) WHERE id=$1`, [c.id, b.status]);
  }
  if (b.name !== undefined) {
    if (!String(b.name).trim()) return fail("Give the campaign a name");
    await q(`UPDATE campaigns SET name=$2 WHERE id=$1`, [c.id, String(b.name).trim().slice(0, 80)]);
  }
  if (b.config !== undefined) await q(`UPDATE campaigns SET config=$2 WHERE id=$1`, [c.id, JSON.stringify(cleanConfig(b.config, c.config))]);
  // Reels that stopped (3 failed tries, AI check twice bad…) go back in line.
  if (b.retryStopped) await q(`UPDATE remakes SET autopilot='waiting', auto_tries='{}', auto_note=NULL WHERE campaign_id=$1 AND autopilot='stopped'`, [c.id]);
  // A reel leaves the campaign (it stays in Muse remakes).
  if (b.removeReel) await q(`UPDATE remakes SET campaign_id=NULL, autopilot=CASE WHEN autopilot='waiting' THEN NULL ELSE autopilot END WHERE id::text=$1 AND campaign_id=$2`, [String(b.removeReel), c.id]);
  return json({ ok: true });
});

export const DELETE = route(async (req: Request, { params }: Ctx) => {
  const { c } = await load(req, (await params).id);
  const busy = await q(`SELECT 1 FROM remakes WHERE campaign_id=$1 AND autopilot='running' LIMIT 1`, [c.id]);
  if (busy.length) return fail("Some reels of this campaign are being made: pause it and wait until they finish, then delete it.");
  // The reels stay in Muse remakes; the ones that had not started leave the Autopilot.
  await q(`UPDATE remakes SET autopilot=NULL WHERE campaign_id=$1 AND autopilot='waiting'`, [c.id]);
  await q(`DELETE FROM campaigns WHERE id=$1`, [c.id]);
  return json({ ok: true });
});
