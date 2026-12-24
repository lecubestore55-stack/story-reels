import { viewsProfile } from "@/lib/remake/fbAuto";
import { q } from "@/lib/db";
import { json, route } from "@/lib/http";
import { fileUrl } from "@/lib/storage";
import { currentUser } from "@/lib/currentUser";
import { STAGE_SQL, listPages } from "@/lib/remake/posts";
import { autopilotStatus } from "@/lib/remake/autopilot";
import { getIntegrations } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every reel with its country, stage, tags and the pages it went on. Agents see their own reels. */
export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  const days = Number(new URL(req.url).searchParams.get("days") || 0);
  const rows = await q(
    `SELECT r.id, r.title, r.market, r.status, r.created_at, r.tags, r.skipped, r.plan->>'dish' AS dish,
            r.final_path, r.video_path, r.reference_path, r.owner_id, r.autopilot, r.auto_note,
            COALESCE(us.username, CASE WHEN r.owner_id='admin' THEN 'admin' END) AS owner,
            ${STAGE_SQL} AS stage,
            COALESCE((SELECT json_agg(json_build_object('id', x.id, 'page_id', x.page_id, 'page', x.page_name, 'at', x.posted_at, 'link', x.link_posted_at IS NOT NULL, 'url', x.reel_url, 'status', x.status, 'scheduled_at', x.scheduled_at, 'plays', x.plays, 'link_state', x.link_state, 'error', x.error) ORDER BY x.posted_at)
                        FROM remake_posts x WHERE x.remake_id = r.id), '[]') AS posts,
            (SELECT count(*)::int FROM remakes o WHERE o.source_hash = r.source_hash AND o.id <> r.id) AS same_video
       FROM remakes r LEFT JOIN users us ON us.id::text = r.owner_id
      WHERE ($1 = 'admin' OR r.owner_id = $2) AND ($3 = 0 OR r.created_at > now() - make_interval(days => $3))
      ORDER BY r.created_at DESC LIMIT 1000`,
    [u.role, u.uid, days],
  );
  return json({
    role: u.role,
    viewsProfile: await viewsProfile(),
    adminLinks: Object.fromEntries((await getIntegrations()).pageAdmins.map((a) => [a.name.toLowerCase(), a.url || ""])),
    pages: await listPages(u),
    autopilot: { ...(await getIntegrations()).autopilot, ...(await autopilotStatus((await getIntegrations()).autopilot.tz, (await getIntegrations()).autopilot.perPage)),
      // The Autopilot is "on" while a campaign of this user (all campaigns for the admin) is running.
      on: !!(await q(`SELECT 1 FROM campaigns WHERE status='running' AND ($1 = 'admin' OR owner_id = $2) LIMIT 1`, [u.role, u.uid])).length,
      campaigns: (await q<{ n: number }>(`SELECT count(*)::int AS n FROM campaigns WHERE status='running' AND ($1 = 'admin' OR owner_id = $2)`, [u.role, u.uid]))[0]?.n || 0 },
    agents: u.role === "admin" ? await q(`SELECT id, username FROM users ORDER BY username`) : [],
    profiles: u.role === "admin" ? await q(`SELECT name, synced_at, error FROM fb_profiles ORDER BY name`) : [],
    rows: rows.map((r) => ({ ...r, thumb: fileUrl(r.reference_path), video_url: fileUrl(r.final_path || r.video_path), final_path: undefined, video_path: undefined, reference_path: undefined })),
  });
});
