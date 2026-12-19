// Claude ("the brain") through kie.ai's Anthropic-compatible endpoint, or Anthropic directly
// when Settings has no kie key but ANTHROPIC_API_KEY is set.
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config";
import { extractJson } from "../ai/router";
import type { Integrations } from "../settings";

export type Grid = { times: number[]; b64: string };
export interface BrainUsage { model: string; inputTokens: number; outputTokens: number; costUsd: number }

function client(s: Integrations) {
  if (s.kieApiKey) {
    const models = [s.brainModel, ...String(s.brainFallbackModels || "").split(",").map((m) => m.trim())].filter(Boolean);
    return { c: new Anthropic({ apiKey: null, authToken: s.kieApiKey, baseURL: s.brainBaseUrl, maxRetries: 0 }), models };
  }
  if (config.anthropicKey) return { c: new Anthropic({ apiKey: config.anthropicKey, maxRetries: 0 }), models: [config.claudeModel] };
  throw new Error("No brain configured: add your kie.ai key on the Settings page (or set ANTHROPIC_API_KEY).");
}

const retryable = (e: any) => {
  const st = Number(e?.status || 0);
  return st === 0 || st === 408 || st === 429 || st >= 500 || /overload|internal error|timeout|ECONNRESET/i.test(String(e?.message));
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The reply text, whatever shape the gateway answers in: Anthropic ({content:[{type:"text"}]}),
 * OpenAI-style ({choices:[{message:{content}}]}), or kie.ai's own wrapper ({code, msg, data}).
 * A kie error sent with HTTP 200 (no credits, unknown model…) is turned into a real error.
 */
function replyText(msg: any): string {
  const m = msg?.data && !msg?.content ? msg.data : msg;
  if (Array.isArray(m?.content)) return m.content.filter((b: any) => b?.type === "text" || typeof b?.text === "string").map((b: any) => b.text).join("\n");
  if (typeof m?.content === "string") return m.content;
  const choice = m?.choices?.[0];
  if (choice) return typeof choice.message?.content === "string" ? choice.message.content : String(choice.text || "");
  if (typeof m?.output_text === "string") return m.output_text;
  const code = msg?.code ?? msg?.error?.code ?? msg?.status;
  const why = msg?.msg || msg?.message || msg?.error?.message || msg?.error;
  throw Object.assign(
    new Error(`Gateway answered without text${code ? ` (code ${code})` : ""}: ${why ? String(typeof why === "string" ? why : JSON.stringify(why)) : JSON.stringify(msg).slice(0, 400)}`),
    { status: Number(code) >= 500 ? Number(code) : 400 },
  );
}

/** One call with retries (5xx / overloaded), then the next fallback model. */
async function create(s: Integrations, params: { system?: string; content: any[]; maxTokens: number }) {
  const { c, models } = client(s);
  let last: any;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const msg = await c.messages.create({
          model,
          max_tokens: params.maxTokens,
          ...(params.system ? { system: params.system } : {}),
          messages: [{ role: "user", content: params.content }],
        }, { timeout: 240_000 });
        const text = replyText(msg);
        return { msg, model, text };
      } catch (e: any) {
        last = e;
        if (!retryable(e)) break; // wrong model name, bad request, auth: try the next model
        await sleep([3000, 8000, 15000][attempt]);
      }
    }
  }
  throw new Error(`Brain failed (${models.join(" → ")}): ${String(last?.message || last).slice(0, 500)}`);
}

function usageOf(s: Integrations, model: string, msg: any): BrainUsage {
  const u = msg?.usage || msg?.data?.usage || {};
  const inputTokens = Number(u.input_tokens ?? u.prompt_tokens ?? 0);
  const outputTokens = Number(u.output_tokens ?? u.completion_tokens ?? 0);
  const costUsd = (inputTokens * Number(s.prices.brainInputPerM || 0) + outputTokens * Number(s.prices.brainOutputPerM || 0)) / 1e6;
  return { model, inputTokens, outputTokens, costUsd };
}

/** Send grids + text, get validated JSON back. One retry that tells the model what was wrong. */
export async function brainJson<T>(s: Integrations, opts: {
  system: string;
  intro: string;
  groups: { label: string; grids: Grid[] }[];
  parse: (d: unknown) => T;
  maxTokens?: number;
}): Promise<{ data: T; usage: BrainUsage }> {
  const content: any[] = [{ type: "text", text: opts.intro }];
  for (const g of opts.groups) {
    for (const [i, grid] of g.grids.entries()) {
      content.push({ type: "text", text: `${g.label} grid ${i + 1}: 4 columns, read left to right then top to bottom. Frame times: ${grid.times.map((t) => `${t}s`).join(", ")}` });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: grid.b64 } });
    }
  }
  let extra = "";
  let lastErr = "";
  const total: BrainUsage = { model: "", inputTokens: 0, outputTokens: 0, costUsd: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { msg, model, text } = await create(s, { system: opts.system, content: extra ? [...content, { type: "text", text: extra }] : content, maxTokens: opts.maxTokens ?? 8000 });
    const u = usageOf(s, model, msg);
    total.model = model; total.inputTokens += u.inputTokens; total.outputTokens += u.outputTokens; total.costUsd += u.costUsd;
    try {
      return { data: opts.parse(extractJson(text)), usage: total };
    } catch (e: any) {
      lastErr = e?.message || String(e);
      extra = `Your previous reply could not be used (${lastErr.slice(0, 500)}). Reply again with ONLY the corrected JSON object.`;
    }
  }
  throw new Error(`The brain returned invalid JSON twice: ${lastErr.slice(0, 600)}`);
}

export async function brainTest(s: Integrations) {
  const { model, text } = await create(s, { content: [{ type: "text", text: "Reply with: ok" }], maxTokens: 20 });
  return { model, reply: text.slice(0, 40) };
}
