import { q } from "../db";

export async function logUsage(e: { userId: string; remakeId: string | null; kind: "plan" | "image" | "video" | "review" | "caption" | "voice" | "page"; provider?: string; model?: string; units?: number; costUsd?: number }) {
  await q(
    `INSERT INTO usage_events(user_id, remake_id, kind, provider, model, units, cost_usd) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [e.userId, e.remakeId, e.kind, e.provider ?? null, e.model ?? null, e.units ?? 1, Number((e.costUsd ?? 0).toFixed(4))],
  ).catch((err) => console.error("usage log failed", err.message));
}
