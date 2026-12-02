import { config } from "../config";

/**
 * Gemini Omni (Google Gemini API, Interactions API v1beta) — image-to-video, 3–15 s, 9:16.
 * Endpoints in this app are written "omni:<model>" so submit / waitFor in fal.ts route here.
 *
 * The call is synchronous (Google recommends background=false), so submit() starts it and keeps the
 * promise in memory; waitFor() awaits it. If the worker restarts mid-generation the id is lost and
 * the scene must be generated again.
 */
const URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const running = new Map<string, Promise<Buffer>>();

function key() {
  if (!config.geminiKey) throw new Error("GEMINI_API_KEY is not set (Railway → Variables). Omni also needs billing enabled on that Google AI Studio project.");
  return config.geminiKey;
}

async function asBase64(url: string): Promise<{ data: string; mime: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Could not read the start frame (${res.status})`);
  const mime = (res.headers.get("content-type") || "image/png").split(";")[0];
  return { data: Buffer.from(await res.arrayBuffer()).toString("base64"), mime };
}

async function generate(input: Record<string, any>): Promise<Buffer> {
  const parts: any[] = [];
  for (const u of (input.images as string[]) || []) {
    const img = await asBase64(u);
    parts.push({ type: "image", data: img.data, mime_type: img.mime });
  }
  parts.push({ type: "text", text: String(input.prompt || "") });
  const body = {
    model: input.model,
    input: parts,
    background: false,
    store: false,
    stream: false,
    response_format: {
      type: "video",
      duration: `${input.duration}s`,
      aspect_ratio: "9:16",
      resolution: input.resolution || "720p",
    },
  };
  const res = await fetch(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15 * 60_000),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = json?.error?.message || text.slice(0, 400);
    throw new Error(`Gemini Omni ${res.status}: ${msg}`);
  }
  const steps: any[] = json?.steps || [];
  for (const s of steps) {
    if (s?.type !== "model_output") continue;
    const v = (s.content || []).find((c: any) => c?.type === "video");
    if (v?.data) return Buffer.from(v.data, "base64");
    if (v?.uri) {
      const r = await fetch(v.uri, { headers: { "x-goog-api-key": key() } });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    }
  }
  // SDK-style field, in case the REST response carries it.
  if (json?.output_video?.data) return Buffer.from(json.output_video.data, "base64");
  // No video: usually the safety filter. Keep words the retry logic looks for.
  const why = steps.flatMap((s) => (s?.content || []).filter((c: any) => c?.type === "text").map((c: any) => c.text)).join(" ").slice(0, 300);
  throw new Error(`Gemini Omni returned no video (status ${json?.status || "?"}). ${why || "Possibly blocked by the safety policy."}`);
}

export function omniSubmit(input: Record<string, unknown>): string {
  const id = `omni_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const p = generate(input as any);
  p.catch(() => {}); // handled in omniWait
  running.set(id, p);
  return id;
}

export async function omniWait(id: string): Promise<Buffer> {
  const p = running.get(id);
  if (!p) throw new Error("This Omni generation was interrupted (the worker restarted). Generate the scene again.");
  try {
    return await p;
  } finally {
    running.delete(id);
  }
}
