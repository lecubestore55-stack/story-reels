import { q } from "@/lib/db";
import { json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { getIntegrations, saveIntegrations } from "@/lib/settings";
import { realVsEstimate } from "@/lib/remake/balances";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Align the estimates with the real spend measured on the balances: scales the Settings prices of each
// provider's role(s) by real / estimated, and corrects the past events of that provider in the same window.
export const POST = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const days = Number((await req.json().catch(() => ({}))).days ?? 30);
  const s = await getIntegrations();
  const prices = { ...s.prices };
  const done: { provider: string; ratio: number }[] = [];
  for (const r of await realVsEstimate(days)) {
    if (!r.ratio || r.readings < 3 || r.estimatedUsd < 0.2 || r.ratio < 0.05 || r.ratio > 50) continue; // not enough data to trust
    if (s.image.provider === r.provider) prices.imageUsd = +(prices.imageUsd * r.ratio).toFixed(4);
    if (s.video.provider === r.provider) prices.videoPerSecondUsd = +(prices.videoPerSecondUsd * r.ratio).toFixed(4);
    // fal also carries voices and logos at known list prices, and Claude when the brain runs there: too mixed to rescale safely.
    if (r.provider === "fal") continue;
    await q(`UPDATE usage_events SET cost_usd = cost_usd * $2 WHERE provider = $1 AND created_at >= $3`, [r.provider, r.ratio, r.since]);
    done.push({ provider: r.provider, ratio: r.ratio });
  }
  if (done.length) await saveIntegrations({ prices } as any);
  return json({ done, prices });
});
