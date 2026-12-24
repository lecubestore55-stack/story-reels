import { fail, json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { q } from "@/lib/db";
import { MARKETS, MARKET_KEYS, mergeTags } from "@/lib/remake/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const list = () => q(
  `SELECT m AS market, c.link_threshold, c.hashtags,
          (SELECT count(*)::int FROM fb_pages p WHERE p.market = m) AS pages,
          (SELECT count(*)::int FROM fb_pages p WHERE p.market = m AND c.link_threshold IS NOT NULL AND p.threshold <> c.link_threshold) AS different
     FROM unnest($1::text[]) AS m LEFT JOIN country_settings c ON c.market = m`, [MARKET_KEYS]);

// Admin: views before the recipe link, per country.
export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  return json({ countries: await list(), defaults: Object.fromEntries(MARKET_KEYS.map((k) => [k, MARKETS[k].topTags])) });
});

// { market, threshold } : saves it and applies it to every page of that country.
export const PUT = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const b = await req.json().catch(() => ({}));
  if (!MARKET_KEYS.includes(b.market)) return fail("Unknown country");
  // { market, hashtags: "#a #b" } : the big food hashtags of the country ("" = back to the built-in list).
  if (b.hashtags !== undefined) {
    const tags = mergeTags([], String(b.hashtags).split(/[\s,]+/).filter(Boolean), 12);
    await q(`INSERT INTO country_settings(market, hashtags) VALUES ($1,$2) ON CONFLICT (market) DO UPDATE SET hashtags = EXCLUDED.hashtags`, [b.market, tags.length ? tags : null]);
    return json({ countries: await list(), defaults: Object.fromEntries(MARKET_KEYS.map((k) => [k, MARKETS[k].topTags])) });
  }
  const n = Math.round(Number(b.threshold));
  if (!Number.isFinite(n) || n < 100 || n > 100_000_000) return fail("Views: between 100 and 100,000,000");
  await q(`INSERT INTO country_settings(market, link_threshold) VALUES ($1,$2) ON CONFLICT (market) DO UPDATE SET link_threshold = EXCLUDED.link_threshold`, [b.market, n]);
  await q(`UPDATE fb_pages SET threshold=$2 WHERE market=$1`, [b.market, n]);
  return json({ countries: await list() });
});
