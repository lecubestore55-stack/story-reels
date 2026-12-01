import { config } from "../config";

/**
 * BeatAPI (api.beatapi.io) — used for MAGI-2, which is not on fal.
 * Endpoints in this app are written "beatapi:<model>" so the fal helpers (submit / waitFor) can route here.
 */
const BASE = "https://api.beatapi.io";

function key() {
  if (!config.beatApiKey) throw new Error("BEATAPI_API_KEY is not set (Railway → Variables)");
  return config.beatApiKey;
}

const create = (input: Record<string, unknown>) =>
  call("POST", "/v1/videos/tasks", input, { "Idempotency-Key": `sr_${Date.now()}_${Math.random().toString(36).slice(2)}` });

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const d = json?.data || json?.error || json;
    const msg = d?.error_message || d?.message || json?.message || text.slice(0, 300);
    throw new Error(`BeatAPI ${res.status}: ${d?.error_code ? `${d.error_code} — ` : ""}${msg}`);
  }
  return json;
}

export async function beatSubmit(input: Record<string, unknown>): Promise<string> {
  let r: any;
  try {
    r = await create(input);
  } catch (e: any) {
    // First-frame mode may refuse aspect_ratio. Then send the frame as a reference image instead, which does
    // accept 9:16, and tell the model to start the video on it.
    if (!input.images || !input.aspect_ratio || !/aspect|400|422/i.test(String(e?.message))) throw e;
    const { images, ...rest } = input as any;
    r = await create({
      ...rest,
      reference_images: images,
      prompt: `@image1 is the exact first frame of the video: start on it with the same people, place, framing and light. ${rest.prompt}`.slice(0, 5000),
    });
  }
  const id = r?.data?.id;
  if (!id) throw new Error(`BeatAPI did not return a task id: ${JSON.stringify(r).slice(0, 300)}`);
  return id;
}

/** Poll until the task finishes; returns { video: { url } } like the fal models. */
export async function beatWait(taskId: string, timeoutMs = 25 * 60_000): Promise<any> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await call("GET", `/v1/tasks/${encodeURIComponent(taskId)}`);
    const t = r?.data || {};
    if (t.status === "succeeded") {
      const url = t.output?.url || t.output?.media?.find((m: any) => m.type === "video")?.url || t.output?.media?.[0]?.url;
      if (!url) throw new Error("BeatAPI task succeeded but returned no video URL");
      return { video: { url } };
    }
    if (t.status === "failed") {
      // Safety-filter refusals contain words the retry logic looks for ("content", "policy", "safety").
      throw new Error(`BeatAPI task failed: ${t.error_code || ""} ${t.error_message || ""}`.trim());
    }
    const wait = Math.min(Math.max(Number(t.poll_after_seconds) || 8, 4), 30) * 1000;
    await new Promise((res) => setTimeout(res, wait));
  }
  throw new Error(`BeatAPI task ${taskId} timed out`);
}
