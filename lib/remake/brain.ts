// Claude ("the brain") through kie.ai's Anthropic-compatible endpoint, or Anthropic directly
// when Settings has no kie key but ANTHROPIC_API_KEY is set.
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../config";
import { extractJson } from "../ai/router";
import type { Integrations } from "../settings";

type Img = { t: number; b64: string };

function client(s: Integrations) {
  if (s.kieApiKey) return { c: new Anthropic({ apiKey: null, authToken: s.kieApiKey, baseURL: s.brainBaseUrl }), model: s.brainModel };
  if (config.anthropicKey) return { c: new Anthropic({ apiKey: config.anthropicKey }), model: config.claudeModel };
  throw new Error("No brain configured: add your kie.ai key on the Settings page (or set ANTHROPIC_API_KEY).");
}

/** Send frames + text, get validated JSON back. One retry that tells the model what was wrong. */
export async function brainJson<T>(s: Integrations, opts: {
  system: string;
  intro: string;
  groups: { label: string; frames: Img[] }[];
  parse: (d: unknown) => T;
  maxTokens?: number;
}): Promise<T> {
  const { c, model } = client(s);
  const content: any[] = [{ type: "text", text: opts.intro }];
  for (const g of opts.groups) {
    content.push({ type: "text", text: g.label });
    for (const f of g.frames) {
      content.push({ type: "text", text: `t=${f.t}s` });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: f.b64 } });
    }
  }
  let extra = "";
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const msg = await c.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 16000,
      system: opts.system,
      messages: [{ role: "user", content: extra ? [...content, { type: "text", text: extra }] : content }],
    });
    const text = (msg.content as any[]).filter((b) => b.type === "text").map((b) => b.text).join("\n");
    try {
      return opts.parse(extractJson(text));
    } catch (e: any) {
      last = e?.message || String(e);
      extra = `Your previous reply could not be used (${last.slice(0, 500)}). Reply again with ONLY the corrected JSON object.`;
    }
  }
  throw new Error(`The brain returned invalid JSON twice: ${last.slice(0, 600)}`);
}

export async function brainTest(s: Integrations) {
  const { c, model } = client(s);
  const msg = await c.messages.create({ model, max_tokens: 20, messages: [{ role: "user", content: "Reply with: ok" }] });
  return { model, reply: (msg.content as any[]).map((b) => b.text || "").join("").slice(0, 40) };
}
