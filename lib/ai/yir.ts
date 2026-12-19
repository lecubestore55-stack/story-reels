// yir.ai — router across image/video providers. Base https://gateway.yir.ai, Bearer key,
// every create call needs an Idempotency-Key (we derive it from the remake + attempt, so a
// worker restart re-sends the same key and is not billed twice).
import type { TaskState } from "./kie";

const BASE = "https://gateway.yir.ai";

async function call(key: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  if (!key) throw new Error("yir.ai API key is missing (Settings → Integrations)");
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const e = json?.error || json;
    throw new Error(`yir.ai ${res.status}: ${e?.code ? `${e.code} — ` : ""}${e?.message || text.slice(0, 300)}`);
  }
  return json;
}

export async function yirSubmit(key: string, kind: "images" | "videos", body: Record<string, unknown>, idempotencyKey: string): Promise<string> {
  const r = await call(key, "POST", `/v1/${kind}/generations`, body, { "Idempotency-Key": idempotencyKey });
  const id = r?.id || r?.job?.id || r?.data?.id;
  if (!id) throw new Error(`yir.ai did not return a job id: ${JSON.stringify(r).slice(0, 300)}`);
  return String(id);
}

export async function yirStatus(key: string, jobId: string): Promise<TaskState> {
  const s = await call(key, "GET", `/v1/jobs/${encodeURIComponent(jobId)}/status`);
  const st = String(s?.status || s?.job?.status || "").toLowerCase();
  if (st === "succeeded") {
    const job = await call(key, "GET", `/v1/jobs/${encodeURIComponent(jobId)}`);
    const url = job?.result?.files?.[0]?.url || job?.job?.result?.files?.[0]?.url;
    if (!url) return { state: "failed", error: "yir.ai finished but returned no file URL" };
    return { state: "succeeded", url };
  }
  if (st === "failed" || st === "cancelled") {
    const job = await call(key, "GET", `/v1/jobs/${encodeURIComponent(jobId)}`).catch(() => null);
    const err = job?.error?.message || job?.error || s?.error?.message || st;
    return { state: "failed", error: `yir.ai: ${typeof err === "string" ? err : JSON.stringify(err).slice(0, 300)}` };
  }
  return { state: st === "queued" ? "queued" : "running" };
}

export async function yirBalance(key: string) {
  return call(key, "GET", "/v1/balance");
}

/** Models list for the Settings page (so the exact model id can be picked, not guessed). */
export async function yirModels(key: string): Promise<{ id: string; type?: string; name?: string }[]> {
  const r = await call(key, "GET", "/v1/models");
  const list: any[] = r?.data || r?.models || (Array.isArray(r) ? r : []);
  return list.map((m) => ({ id: String(m.id || m.slug || m.name), type: m.type || m.modality || m.category, name: m.name || m.display_name }));
}

export async function yirModelParams(key: string, modelId: string) {
  return call(key, "GET", `/v1/models/${modelId.split("/").map(encodeURIComponent).join("/")}?include=parameters`);
}
