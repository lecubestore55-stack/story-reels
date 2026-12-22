import { q } from "@/lib/db";
import { json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { getIntegrations } from "@/lib/settings";
import { kieTest } from "@/lib/ai/kie";
import { yirBalance } from "@/lib/ai/yir";
import { KIE_USD_PER_CREDIT, balanceNumber, falBalance, realVsEstimate, snapshotBalances } from "@/lib/remake/balances";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KIND = `CASE WHEN e.kind IN ('plan','caption','review') THEN 'brain' WHEN e.provider='fal' AND e.model='elevenlabs' THEN 'elevenlabs' ELSE COALESCE(NULLIF(e.provider,'brain'), 'brain') END`;

// AI spend for the admin: totals, per service, per step, per agent, per day, most expensive reels, live balances.
export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  const admin = u.role === "admin";
  if (!admin && u.role !== "agent") requireAdmin(u);
  const days = Math.max(0, Math.min(3650, Number(new URL(req.url).searchParams.get("days") ?? 30)));
  // Agents see only their own usage (no balances, no other agents).
  const mine = admin ? "true" : `e.user_id = '${String(u.uid).replace(/'/g, "''")}'`;
  const since = `${mine} AND ${days ? `e.created_at >= now() - make_interval(days => ${days})` : "true"}`;
  const [totals] = await q<any>(
    `SELECT COALESCE(sum(cost_usd) FILTER (WHERE created_at >= date_trunc('day', now())),0)::float AS today,
            COALESCE(sum(cost_usd) FILTER (WHERE created_at >= now() - interval '7 days'),0)::float AS week,
            COALESCE(sum(cost_usd) FILTER (WHERE created_at >= now() - interval '30 days'),0)::float AS month,
            COALESCE(sum(cost_usd),0)::float AS all_time FROM usage_events e WHERE ${mine}`);
  const byService = await q(
    `SELECT ${KIND} AS service, count(*)::int AS calls, COALESCE(sum(cost_usd),0)::float AS cost_usd
       FROM usage_events e WHERE ${since} GROUP BY 1 ORDER BY 3 DESC`);
  const byStep = await q(
    `SELECT kind AS step, count(*)::int AS calls, COALESCE(sum(cost_usd),0)::float AS cost_usd
       FROM usage_events e WHERE ${since} GROUP BY 1 ORDER BY 3 DESC`);
  const byAgent = await q(
    `SELECT e.user_id, COALESCE(u.username, CASE WHEN e.user_id='admin' THEN 'admin' ELSE '(deleted)' END) AS username,
            count(DISTINCT e.remake_id)::int AS reels,
            count(*) FILTER (WHERE kind='image')::int AS images, count(*) FILTER (WHERE kind='video')::int AS videos,
            count(*) FILTER (WHERE kind='voice')::int AS voices, count(*) FILTER (WHERE kind='page')::int AS pages,
            COALESCE(sum(cost_usd),0)::float AS cost_usd
       FROM usage_events e LEFT JOIN users u ON u.id::text = e.user_id
      WHERE ${since} GROUP BY 1, 2 ORDER BY cost_usd DESC`);
  const daily = await q(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(sum(e.cost_usd),0)::float AS cost_usd, count(DISTINCT e.remake_id)::int AS reels
       FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d
       LEFT JOIN usage_events e ON date_trunc('day', e.created_at) = d AND ${mine}
      GROUP BY d ORDER BY d`);
  const topReels = await q(
    `SELECT e.remake_id, r.title, COALESCE(u.username, e.user_id) AS username, COALESCE(sum(e.cost_usd),0)::float AS cost_usd, count(*)::int AS calls
       FROM usage_events e JOIN remakes r ON r.id = e.remake_id LEFT JOIN users u ON u.id::text = e.user_id
      WHERE ${since} GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 10`);
  const [avg] = await q<any>(
    `SELECT COALESCE(avg(c),0)::float AS per_reel FROM (SELECT sum(cost_usd) c FROM usage_events e WHERE e.remake_id IS NOT NULL AND ${since} GROUP BY e.remake_id) x`);

  if (!admin) return json({ days, mine: true, totals, perReel: avg?.per_reel || 0, byService, byStep, byAgent, daily, topReels, balances: [] });
  // Live balances (best effort: a wrong key shows its error instead of failing the page).
  const s = await getIntegrations();
  const balances: { service: string; value: string | null; error?: string; url: string }[] = [];
  const pretty = (v: any) => (v === null || v === undefined ? null : typeof v === "object" ? JSON.stringify(v).slice(0, 120) : String(v));
  await Promise.all([
    s.kieApiKey ? kieTest(s.kieApiKey).then((r) => { const n = balanceNumber(r.credits); balances.push({ service: "kie.ai", value: n !== null ? `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} credits ≈ $${(n * KIE_USD_PER_CREDIT).toFixed(2)}` : pretty(r.credits), url: "https://kie.ai/billing" }); })
      .catch((e) => balances.push({ service: "kie.ai", value: null, error: String(e.message).slice(0, 160), url: "https://kie.ai/billing" })) : null,
    s.yirApiKey ? yirBalance(s.yirApiKey).then((r: any) => {
        const n = balanceNumber(r);
        const cur = String(r?.currency || r?.data?.currency || "USD").toUpperCase();
        const held = Number(r?.held_amount ?? r?.data?.held_amount ?? 0);
        const fmt = (v: number) => (cur === "USD" ? `$${v.toFixed(2)}` : `${v.toFixed(2)} ${cur}`);
        balances.push({ service: "yir.ai", value: n === null ? pretty(r) : `${fmt(n)}${held > 0 ? ` (+${fmt(held)} held)` : ""}`, url: "https://yir.ai" });
      })
      .catch((e) => balances.push({ service: "yir.ai", value: null, error: String(e.message).slice(0, 160), url: "https://yir.ai" })) : null,
  ]);
  const fb = await falBalance();
  balances.push({ service: "fal.ai", value: fb.usd !== null ? `$${fb.usd.toFixed(2)}` : null, error: fb.usd === null && fb.error !== "no FAL_KEY" ? fb.error : undefined, url: "https://fal.ai/dashboard/billing" });
  await snapshotBalances().catch(() => {});
  const real = await realVsEstimate(days).catch(() => []);
  return json({ days, mine: false, real, prices: s.prices, totals, perReel: avg?.per_reel || 0, byService, byStep, byAgent, daily, topReels, balances });
});
