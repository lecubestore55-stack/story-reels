// Campaigns of the Autopilot: list (with numbers) and create.
import { q } from "@/lib/db";
import { fail, json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { getIntegrations } from "@/lib/settings";
import { IMAGE_MODELS } from "@/lib/ai/imageModels";
import { listTemplates } from "@/lib/remake/commentTemplates";
import { ownerSites, campaignStats, createCampaign, defaultConfig, ownerPages } from "@/lib/remake/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  const rows = await q<any>(
    `SELECT c.*, COALESCE(us.username, c.owner_id) AS owner FROM campaigns c LEFT JOIN users us ON us.id::text = c.owner_id
      WHERE ($1 = 'admin' OR c.owner_id = $2) ORDER BY (c.status = 'running') DESC, c.created_at DESC`, [u.role, u.uid]);
  const tz = (await getIntegrations()).autopilot.tz;
  const stats = await campaignStats(rows.map((r) => r.id), tz);
  return json({
    role: u.role,
    campaigns: rows.map((r) => ({ ...r, stats: stats[r.id] || null })),
    defaults: await defaultConfig(),
    pages: await ownerPages(u.uid),
    imageModels: IMAGE_MODELS.map((m) => ({ id: m.id, label: m.label, note: m.note })),
    templates: (await listTemplates()).map((x) => ({ id: x.id, name: x.name, kind: x.kind, market: x.market })),
    sites: await ownerSites(u.uid),
  });
});

export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const b = await req.json().catch(() => ({}));
  if (!String(b.name || "").trim()) return fail("Give the campaign a name");
  const id = await createCampaign(u.uid, String(b.name), String(b.market || ""), b.config);
  if (b.launch) await q(`UPDATE campaigns SET status='running', started_at=now() WHERE id=$1`, [id]);
  return json({ id }, 201);
});
