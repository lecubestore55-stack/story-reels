import { q } from "@/lib/db";
import { json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Usage per agent over a period: ?days=30 (0 = all time).
export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const days = Math.max(0, Number(new URL(req.url).searchParams.get("days") ?? 30));
  const since = days ? `AND e.created_at >= now() - ($1 || ' days')::interval` : `AND $1::text IS NOT NULL`;
  const rows = await q(
    `SELECT e.user_id,
            COALESCE(u.username, CASE WHEN e.user_id='admin' THEN 'admin' ELSE '(deleted)' END) AS username,
            COALESCE(u.name, '') AS name,
            count(DISTINCT e.remake_id)::int AS remakes,
            count(*) FILTER (WHERE kind='plan')::int AS plans,
            count(*) FILTER (WHERE kind='image')::int AS images,
            count(*) FILTER (WHERE kind='video')::int AS videos,
            COALESCE(sum(units) FILTER (WHERE kind='video'),0)::float AS video_seconds,
            count(*) FILTER (WHERE kind='review')::int AS reviews,
            count(*) FILTER (WHERE kind='caption')::int AS captions,
            count(*) FILTER (WHERE kind='voice')::int AS voices,
            COALESCE(sum(cost_usd),0)::float AS cost_usd
       FROM usage_events e LEFT JOIN users u ON u.id::text = e.user_id
      WHERE true ${since}
      GROUP BY e.user_id, u.username, u.name
      ORDER BY cost_usd DESC`,
    [String(days)],
  );
  const daily = await q(
    `SELECT to_char(date_trunc('day', e.created_at), 'YYYY-MM-DD') AS day, COALESCE(u.username, e.user_id) AS username,
            count(*) FILTER (WHERE kind='video')::int AS videos, COALESCE(sum(cost_usd),0)::float AS cost_usd
       FROM usage_events e LEFT JOIN users u ON u.id::text = e.user_id
      WHERE e.created_at >= now() - interval '14 days'
      GROUP BY 1, 2 ORDER BY 1 DESC, 2`,
  );
  return json({ rows, daily });
});
