// kie.ai — one key for media models (async tasks) and an Anthropic-compatible chat endpoint.
// Media: POST /api/v1/jobs/createTask {model, input, callBackUrl?} -> taskId, then poll GET /api/v1/jobs/recordInfo.
const BASE = "https://api.kie.ai";

export interface TaskState {
  state: "queued" | "running" | "succeeded" | "failed";
  url?: string;
  error?: string;
}

async function call(key: string, method: string, path: string, body?: unknown) {
  if (!key) throw new Error("kie.ai API key is missing (Settings → Integrations)");
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  // kie answers HTTP 200 with its own "code" field; anything but 200 is an error.
  const code = Number(json?.code ?? res.status);
  if (!res.ok || (json && code !== 200)) {
    throw new Error(`kie.ai ${code}: ${json?.msg || json?.message || text.slice(0, 300)}`);
  }
  return json;
}

export async function kieSubmit(key: string, model: string, input: Record<string, unknown>): Promise<string> {
  const r = await call(key, "POST", "/api/v1/jobs/createTask", { model, input });
  const id = r?.data?.taskId || r?.data?.task_id || r?.taskId;
  if (!id) throw new Error(`kie.ai did not return a task id: ${JSON.stringify(r).slice(0, 300)}`);
  return String(id);
}

function firstUrl(v: any): string | undefined {
  if (!v) return undefined;
  if (typeof v === "string") {
    if (/^https?:\/\//.test(v)) return v;
    try { return firstUrl(JSON.parse(v)); } catch { return undefined; }
  }
  if (Array.isArray(v)) {
    for (const x of v) { const u = firstUrl(x); if (u) return u; }
    return undefined;
  }
  if (typeof v === "object") {
    for (const k of ["resultUrls", "result_urls", "videoUrl", "video_url", "imageUrl", "image_url", "url", "urls", "files", "result"]) {
      const u = firstUrl(v[k]);
      if (u) return u;
    }
  }
  return undefined;
}

export async function kieStatus(key: string, taskId: string): Promise<TaskState> {
  const r = await call(key, "GET", `/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`);
  const d = r?.data || {};
  const s = String(d.state || d.status || "").toLowerCase();
  if (["success", "succeeded", "completed", "done"].includes(s)) {
    const url = firstUrl(d.resultJson) || firstUrl(d.response) || firstUrl(d);
    if (!url) return { state: "failed", error: "kie.ai finished but returned no file URL" };
    return { state: "succeeded", url };
  }
  if (["fail", "failed", "error"].includes(s)) return { state: "failed", error: `kie.ai: ${d.failMsg || d.failCode || d.errorMessage || "task failed"}` };
  return { state: s === "waiting" || s === "queuing" ? "queued" : "running" };
}

/** Cheap call used by the Settings "Test" button. */
export async function kieTest(key: string) {
  const r = await call(key, "GET", "/api/v1/chat/credit");
  return { ok: true, credits: r?.data ?? null };
}

/** ElevenLabs voice on kie.ai (async task): returns the audio URL. Waits up to `maxMs`. */
export async function kieSpeech(key: string, model: string, input: Record<string, unknown>, maxMs = 240_000): Promise<string> {
  const id = await kieSubmit(key, model, input);
  const until = Date.now() + maxMs;
  for (let wait = 2000; Date.now() < until; wait = Math.min(wait + 1000, 6000)) {
    await new Promise((r) => setTimeout(r, wait));
    const st = await kieStatus(key, id);
    if (st.state === "succeeded" && st.url) return st.url;
    if (st.state === "failed") throw new Error(st.error || "kie.ai voice failed");
  }
  throw new Error("kie.ai voice took too long");
}
