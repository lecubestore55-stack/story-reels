// One way to run an image or video generation, whatever provider the Settings page picked.
import { fillTemplate, type GenRole, type Integrations } from "../settings";
import { kieStatus, kieSubmit, type TaskState } from "./kie";
import { yirStatus, yirSubmit } from "./yir";

export interface ProviderTask {
  role: "image" | "video";
  provider: "kie" | "yir";
  id: string;
}

export async function submitGen(
  s: Integrations,
  role: "image" | "video",
  vars: { prompt: string; image_url?: string; duration?: number; aspect?: string },
  idempotencyKey: string,
  override?: GenRole,
): Promise<ProviderTask> {
  const r: GenRole = override || s[role];
  let filled = fillTemplate(r.template, { model: r.model, prompt: vars.prompt, image_url: vars.image_url || "", duration: vars.duration ?? 8 });
  // e.g. square page logos with a template made for 9:16 reference images
  if (vars.aspect) {
    const walk = (v: any): any => Array.isArray(v) ? v.map(walk) : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^(aspect_ratio|aspectRatio|ratio)$/.test(k) ? vars.aspect : walk(x)])) : v;
    filled = walk(filled);
  }
  if (r.provider === "kie") {
    return { role, provider: "kie", id: await kieSubmit(s.kieApiKey, r.model, filled) };
  }
  return { role, provider: "yir", id: await yirSubmit(s.yirApiKey, role === "image" ? "images" : "videos", { model: r.model, ...filled }, idempotencyKey) };
}

export async function checkGen(s: Integrations, t: ProviderTask): Promise<TaskState> {
  return t.provider === "kie" ? kieStatus(s.kieApiKey, t.id) : yirStatus(s.yirApiKey, t.id);
}

/** Poll until done (images ~1 min, video up to ~20 min). */
export async function waitGen(s: Integrations, t: ProviderTask, timeoutMs: number): Promise<string> {
  const start = Date.now();
  let wait = 5000;
  while (Date.now() - start < timeoutMs) {
    const st = await checkGen(s, t);
    if (st.state === "succeeded") return st.url!;
    if (st.state === "failed") throw new Error(st.error || "Generation failed");
    await new Promise((r) => setTimeout(r, wait));
    wait = Math.min(wait + 2000, 15000);
  }
  throw new Error(`${t.provider} ${t.role} task ${t.id} timed out`);
}
