// Real spend, measured on the providers' own balances (kie.ai credits, yir.ai balance), to check the estimates.
import { one, q } from "@/lib/db";
import { getIntegrations } from "@/lib/settings";
import { kieTest } from "@/lib/ai/kie";
import { yirBalance } from "@/lib/ai/yir";
import { config } from "@/lib/config";

/** kie.ai sells credits at about $0.005 each (e.g. 4 credits = $0.02). */
export const KIE_USD_PER_CREDIT = Number(process.env.KIE_USD_PER_CREDIT || 0.005);
const EVERY_MS = 30 * 60_000;

/** First number found in a balance answer ({ balance }, { data: { credits } }, a bare number…). */
export function balanceNumber(v: any): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  if (v && typeof v === "object") {
    for (const k of ["available_amount", "available_balance", "balance", "credits", "credit", "remaining", "available", "amount", "total", "data"]) {
      const n = balanceNumber(v[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

/** fal.ai balance (Platform API). Some keys can't read billing: then it returns null with the reason. */
export async function falBalance(): Promise<{ usd: number | null; error?: string }> {
  if (!config.falKey) return { usd: null, error: "no FAL_KEY" };
  try {
    const res = await fetch("https://api.fal.ai/v1/account/billing?expand=credits", { headers: { Authorization: `Key ${config.falKey}`, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    const body: any = await res.json().catch(() => null);
    if (!res.ok) return { usd: null, error: `fal ${res.status}: ${String(body?.error?.message || body?.detail || res.statusText).slice(0, 140)}` };
    const n = balanceNumber(body?.credits?.current_balance);
    return n === null ? { usd: null, error: "fal returned no balance" } : { usd: n };
  } catch (e: any) {
    return { usd: null, error: String(e?.message || e).slice(0, 140) };
  }
}

async function readAll() {
  const s = await getIntegrations();
  const out: { provider: string; value: number }[] = [];
  if (s.kieApiKey) { const n = balanceNumber((await kieTest(s.kieApiKey).catch(() => null))?.credits); if (n !== null) out.push({ provider: "kie", value: n }); }
  if (s.yirApiKey) { const n = balanceNumber(await yirBalance(s.yirApiKey).catch(() => null)); if (n !== null) out.push({ provider: "yir", value: n }); }
  const f = await falBalance(); if (f.usd !== null) out.push({ provider: "fal", value: f.usd });
  return out;
}

/** Worker: one reading per provider every 30 minutes. */
export async function snapshotBalances(force = false) {
  const last = await one<{ at: string }>(`SELECT max(at) AS at FROM provider_balances`);
  if (!force && last?.at && Date.now() - new Date(last.at).getTime() < EVERY_MS) return;
  for (const b of await readAll()) await q(`INSERT INTO provider_balances(provider, value) VALUES ($1,$2)`, [b.provider, b.value]);
}

const toUsd = (provider: string, v: number) => (provider === "kie" ? v * KIE_USD_PER_CREDIT : v);

/**
 * Real spend per provider over the last `days` (0 = all): the sum of the drops between readings.
 * Rises (top-ups) are ignored. Also returns the platform's own estimate for the same providers and window.
 */
export async function realVsEstimate(days: number) {
  const since = days ? `at >= now() - make_interval(days => ${days})` : "true";
  const rows = await q<{ provider: string; drop: number; first_at: string; readings: number }>(
    `SELECT provider, COALESCE(sum(GREATEST(prev - value, 0)), 0)::float AS drop, min(at) AS first_at, count(*)::int AS readings
       FROM (SELECT provider, value, at, lag(value) OVER (PARTITION BY provider ORDER BY at) AS prev FROM provider_balances WHERE ${since}) x
      GROUP BY provider`);
  const s = await getIntegrations();
  const out = [];
  for (const r of rows) {
    // Claude runs through fal or kie: count it with that account.
    const providers = s.brainProvider === r.provider ? [r.provider, "brain"] : [r.provider];
    const est = await one<{ usd: number }>(
      `SELECT COALESCE(sum(cost_usd),0)::float AS usd FROM usage_events WHERE provider = ANY($1) AND created_at >= $2`, [providers, r.first_at]);
    const real = toUsd(r.provider, r.drop);
    out.push({ provider: r.provider, realUsd: real, estimatedUsd: est?.usd || 0, since: r.first_at, readings: r.readings,
      ratio: est?.usd ? real / est.usd : null, unit: r.provider === "kie" ? "credits" : "balance", rawDrop: r.drop });
  }
  return out;
}
