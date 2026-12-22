// New Facebook pages for agents: AI names, bios and logos in the market's language, plus a setup checklist.
import { z } from "zod";
import { one, q } from "@/lib/db";
import { getIntegrations } from "@/lib/settings";
import { submitGen, waitGen } from "@/lib/ai/gen";
import { config } from "@/lib/config";
import { firstImageUrl, falError, run as falRun } from "@/lib/ai/fal";
import { downloadTo, fileUrl } from "@/lib/storage";
import { brainJson } from "./brain";
import { market as marketDef } from "./markets";
import { logUsage } from "./usage";

export const STEPS = ["created", "category", "picture", "bio", "address", "admin", "link"] as const;

const PageIdea = z.object({
  name: z.string().min(2).max(75),
  username: z.string().max(50).default(""),
  category: z.string().max(60),
  bio: z.string().max(255),
  about: z.string().max(1000).default(""),
  logo_prompt: z.string().min(10),
});
const KitPlan = z.object({ pages: z.array(PageIdea).min(1).max(3) });

const SYSTEM = `You create the identity of new Facebook pages for an easy home-recipe brand (short recipe reels that link to recipe articles).
Rules:
- Write the name, bio and about in the TARGET LANGUAGE given (natural, as a native speaker would), with its normal accents. Use ONLY that language's alphabet: never mix in a character or word from another language or script (no Chinese, Japanese, Korean, Cyrillic, Arabic...).
- Each name is original, short (1-3 words), warm and easy to remember, clearly about home cooking / desserts / easy recipes. Never copy or imitate a known brand, chef, TV show, magazine or an existing page name from the list given. The pages must all be different from each other.
- username: a lowercase Latin suggestion (letters, digits, dots), e.g. "slodkiedomowe.przepisy".
- category: the Facebook Page category in English, e.g. "Recipe website", "Food & beverage", "Kitchen/cooking".
- bio: 1-2 short sentences (max 150 characters), no emoji spam (one emoji max), no false claims (no "official", no awards, no fake location or address, no "family business since 1980").
- about: 2-3 sentences describing what the page posts (easy recipes, step-by-step reels, full recipes on the website).
- logo_prompt (English): a square profile-picture logo, flat modern illustration of a food or kitchen symbol matching the name, warm colors, clean background, centered, readable at small size. NO letters, NO words, NO text, NO people, NO real brand logos.
Return ONLY JSON: {"pages": [{"name": string, "username": string, "category": string, "bio": string, "about": string, "logo_prompt": string}]}`;

// Scripts that never belong in the page texts of a market (models sometimes slip a Chinese character into Polish).
const FOREIGN = /[\u0400-\u04FF\u0600-\u06FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/;
const HEBREW = /[\u0590-\u05FF]/;
const stray = (market: string, v: string) => FOREIGN.test(v) || (market !== "il" && HEBREW.test(v));
const TEXT_FIELDS = ["name", "username", "bio", "about"] as const;
const strip = (market: string, v: string) => [...v].map((c) => (stray(market, c) ? " " : c)).join("").replace(/ {2,}/g, " ").trim();

/** User-facing message for an image provider error. */
function logoError(e: any) {
  const m = String(e?.message || e);
  if (/401|unauthori[sz]ed|authentication failed|invalid api key/i.test(m)) return "The image services refused the keys (401). The admin must check the fal.ai and kie.ai keys in Settings.";
  if (/402|credit|balance|insufficient/i.test(m)) return "No credits left on the image services. The admin must top up fal.ai or kie.ai.";
  return `All the image services failed. ${m}`.slice(0, 300);
}

export async function kitPlan(kitId: string) {
  const k = await one<any>(`SELECT * FROM page_kits WHERE id=$1`, [kitId]);
  if (!k) return;
  const s = await getIntegrations();
  const m = marketDef(k.market);
  const taken = (await q<{ name: string }>(
    `SELECT name FROM fb_pages UNION SELECT p->>'name' FROM page_kits, jsonb_array_elements(pages) p WHERE page_kits.id <> $1`, [kitId],
  )).map((r) => r.name).filter(Boolean).slice(0, 300);
  try {
    const ask = (extra = "") => brainJson(s, {
      system: SYSTEM,
      intro: `Target country: ${m.label}. TARGET LANGUAGE: ${m.language}. Number of pages: ${k.count}.\nTheme: ${k.niche || "easy home recipes and desserts"}.\nNames already used (do not reuse or imitate): ${taken.join(" | ") || "none"}.${extra}`,
      groups: [],
      parse: (d) => KitPlan.parse(d),
      maxTokens: 3000,
    });
    let { data, usage } = await ask();
    const bad = () => data.pages.some((p) => TEXT_FIELDS.some((f) => stray(k.market, String(p[f] || ""))));
    if (bad()) {
      const again = await ask(`\nYour last answer mixed characters from another script into the ${m.language} text. Write every word in ${m.language} only.`);
      usage = { ...again.usage, costUsd: (usage.costUsd || 0) + (again.usage.costUsd || 0) };
      data = again.data;
    }
    if (bad()) data = { ...data, pages: data.pages.map((p) => ({ ...p, ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, strip(k.market, String(p[f] || ""))])) })) };
    const lower = new Set(taken.map((n) => n.toLowerCase()));
    const pages = data.pages.slice(0, k.count).filter((p) => !lower.has(p.name.toLowerCase())).map((p) => ({
      ...p, logo_path: null, logo_state: "pending", logo_error: null, logo_n: 0, steps: {}, fb_url: null,
    }));
    if (!pages.length) throw new Error("All the names proposed already exist. Click Try again.");
    await q(`UPDATE page_kits SET pages=$2, status='ready', error=NULL WHERE id=$1`, [kitId, JSON.stringify(pages)]);
    await logUsage({ userId: k.owner_id, remakeId: null, kind: "page", provider: s.brainProvider, model: usage.model, costUsd: usage.costUsd });
    for (let i = 0; i < pages.length; i++) await enqueueKit("page_kit_logo", kitId, { idx: i });
  } catch (e: any) {
    await q(`UPDATE page_kits SET status='failed', error=$2 WHERE id=$1`, [kitId, String(e.message).slice(0, 500)]);
    throw e;
  }
}

async function setPage(kitId: string, idx: number, fields: object) {
  await q(`UPDATE page_kits SET pages = jsonb_set(pages, ARRAY[$2::text], (pages->$2::int) || $3::jsonb) WHERE id=$1`, [kitId, String(idx), JSON.stringify(fields)]);
}

// A page logo doesn't need a top model: try the cheapest first, and the next one if a service fails
// (wrong key, no credits, down). Each entry is skipped when its key is missing.
const LOGO_MODELS = [
  { name: "fal-flux-schnell", endpoint: process.env.FAL_LOGO_MODEL || "fal-ai/flux/schnell", priceUsd: Number(process.env.FAL_LOGO_PRICE_USD || 0.003), input: (prompt: string) => ({ prompt, image_size: "square_hd", num_images: 1 }) },
  { name: "fal-seedream-lite", endpoint: process.env.FAL_SEEDREAM_T2I || "fal-ai/bytedance/seedream/v5/lite/text-to-image", priceUsd: Number(process.env.FAL_SEEDREAM_PRICE_USD || 0.035), input: (prompt: string) => ({ prompt, image_size: "square_hd", num_images: 1 }) },
];

export async function kitLogo(kitId: string, idx: number) {
  const k = await one<any>(`SELECT * FROM page_kits WHERE id=$1`, [kitId]);
  const p = k?.pages?.[idx];
  if (!p) return;
  const s = await getIntegrations();
  const n = (p.logo_n || 0) + 1;
  await setPage(kitId, idx, { logo_state: "making", logo_error: null });
  const rel = `pagekits/${kitId}/logo_${idx}_${n}.png`;
  const prompt = `${p.logo_prompt}. Simple flat logo, centered, plain background, square.`;
  const errors: string[] = [];
  const tries: { label: string; go: () => Promise<{ url: string; provider: string; model: string; costUsd: number }> }[] = [];
  if (config.falKey) for (const m of LOGO_MODELS) tries.push({
    label: m.name,
    go: async () => ({ url: firstImageUrl(await falRun(m.endpoint, m.input(prompt))), provider: "fal", model: m.endpoint, costUsd: m.priceUsd }),
  });
  const mainKey = s.image.provider === "kie" ? s.kieApiKey : s.yirApiKey;
  if (mainKey) tries.push({
    label: `${s.image.provider} ${s.image.model}`,
    go: async () => {
      const task = await submitGen(s, "image", { prompt, aspect: "1:1" }, `kit_${kitId}_${idx}_${n}`);
      return { url: await waitGen(s, task, 8 * 60_000), provider: task.provider, model: s.image.model, costUsd: s.prices.imageUsd };
    },
  });
  for (const t of tries) {
    try {
      const r = await t.go();
      await downloadTo(r.url, rel);
      await setPage(kitId, idx, { logo_path: rel, logo_state: "done", logo_n: n });
      await logUsage({ userId: k.owner_id, remakeId: null, kind: "page", provider: r.provider as any, model: r.model, costUsd: r.costUsd });
      return;
    } catch (e: any) {
      const msg = t.label.startsWith("fal") ? falError(e) : String(e?.message || e);
      errors.push(`${t.label}: ${msg}`);
      console.error(`[pagekit] logo with ${t.label} failed: ${msg}`);
    }
  }
  const last = errors.length ? errors[errors.length - 1] : "no image service has a key";
  await setPage(kitId, idx, { logo_state: "failed", logo_error: tries.length ? logoError({ message: errors.join(" | ") }) : "No image service is set up. The admin must add a fal.ai or kie.ai key in Settings.", logo_n: n });
  throw new Error(`All logo services failed: ${last}`);
}

export async function enqueueKit(type: "page_kit_plan" | "page_kit_logo", kitId: string, payload: object = {}) {
  await q(`INSERT INTO jobs(type, kit_id, payload) VALUES ($1,$2,$3)`, [type, kitId, JSON.stringify(payload)]);
}

export { setPage };

/** Page sets the user may see (agents: their own), with the logo links. */
/** Pages each admin profile carries: pages saved with it, pages it connected, and kit pages given to it not saved yet. */
export async function adminLoads(): Promise<Record<string, number>> {
  const rows = await q<{ name: string; n: number }>(
    `SELECT lower(name) AS name, count(*)::int AS n FROM (
       SELECT COALESCE(admin_profile, connected_by) AS name FROM fb_pages WHERE COALESCE(admin_profile, connected_by) IS NOT NULL
       UNION ALL
       SELECT p->>'admin_name' FROM page_kits, jsonb_array_elements(pages) p WHERE p->>'admin_name' IS NOT NULL AND p->>'fb_page_id' IS NULL
     ) t GROUP BY 1`);
  return Object.fromEntries(rows.map((r) => [r.name, r.n]));
}

/** The admin profile with the fewest pages (that is under its max), or null when none is set or all are full. */
export function pickAdmin(admins: { name: string; maxPages: number }[], loads: Record<string, number>) {
  const open = admins.filter((a) => !a.maxPages || (loads[a.name.toLowerCase()] || 0) < a.maxPages);
  open.sort((a, b) => (loads[a.name.toLowerCase()] || 0) - (loads[b.name.toLowerCase()] || 0));
  return open[0] || null;
}

export async function kitsFor(u: { role: string; uid: string }) {
  const rows = await q<any>(
    `SELECT k.*, COALESCE(us.username, k.owner_id) AS owner,
            (SELECT count(*)::int FROM jobs j WHERE j.kit_id = k.id AND j.status IN ('queued','running')) AS busy
       FROM page_kits k LEFT JOIN users us ON us.id::text = k.owner_id
      WHERE ($1 = 'admin' OR k.owner_id = $2) ORDER BY k.created_at DESC LIMIT 100`, [u.role, u.uid]);
  // Give each new page its admin profile, in turn, once (kept on the page so it never changes under the agent).
  const admins = (await getIntegrations()).pageAdmins;
  if (admins.length) {
    const loads = await adminLoads();
    for (const k of rows) for (let i = 0; i < (k.pages || []).length; i++) {
      const p = k.pages[i];
      if (p.admin_name || p.fb_page_id) continue;
      const a = pickAdmin(admins, loads);
      if (!a) break;
      p.admin_name = a.name;
      loads[a.name.toLowerCase()] = (loads[a.name.toLowerCase()] || 0) + 1;
      await setPage(k.id, i, { admin_name: a.name });
    }
  }
  // Older plans may still hold a stray foreign character: clean it on the way out.
  const clean = (m: string, p: any) => Object.fromEntries(TEXT_FIELDS.map((f) => [f, typeof p[f] === "string" && stray(m, p[f]) ? strip(m, p[f]) : p[f]]));
  return rows.map((k) => ({ ...k, pages: (k.pages || []).map((p: any) => ({ ...p, ...clean(k.market, p), logo_url: fileUrl(p.logo_path) })) }));
}


/**
 * Admin invitations waiting: an agent ticked "add the admin" on a new page, so the admin who owns that profile
 * must open it and accept the page invitation. Shown to admins as a loud alert until they press Accepted.
 */
export async function adminInvites() {
  // New pages not saved yet (the invitation is on the kit page)…
  const kits = await q<any>(
    `SELECT k.id AS kit_id, (e.n - 1)::int AS idx, e.p->>'name' AS page_name, e.p->>'admin_name' AS admin_name, e.p->>'fb_url' AS fb_url,
            e.p->>'admin_invited_at' AS invited_at, k.market, COALESCE(us.username, k.owner_id) AS agent
       FROM page_kits k CROSS JOIN LATERAL jsonb_array_elements(k.pages) WITH ORDINALITY AS e(p, n)
       LEFT JOIN users us ON us.id::text = k.owner_id
      WHERE e.p->>'admin_invited_at' IS NOT NULL AND e.p->>'admin_accepted_at' IS NULL AND e.p->>'fb_page_id' IS NULL
      ORDER BY e.p->>'admin_invited_at' LIMIT 50`);
  // …and the agents' pages already in the platform, once the agent pressed "Invitation sent".
  const pages = await q<any>(
    `SELECT p.id AS page_id, p.name AS page_name, p.admin_profile AS admin_name, p.url AS fb_url, p.admin_invited_at AS invited_at, p.market,
            COALESCE(us.username, p.created_by) AS agent
       FROM fb_pages p LEFT JOIN users us ON us.id::text = p.created_by
      WHERE p.admin_invited_at IS NOT NULL AND p.admin_accepted_at IS NULL AND p.token IS NULL ORDER BY p.admin_invited_at LIMIT 50`);
  const admins = (await getIntegrations()).pageAdmins;
  const url = (n: string | null) => admins.find((a) => a.name.toLowerCase() === String(n || "").toLowerCase())?.url || "";
  return [
    ...kits.map((x) => ({ ...x, kind: "kit", id: `${x.kit_id}-${x.idx}`, admin_url: url(x.admin_name) })),
    ...pages.map((x) => ({ ...x, kind: "page", id: `p${x.page_id}`, admin_url: url(x.admin_name) })),
  ];
}

/** Per admin profile: pages in the platform, new pages being made, invitations to accept, total toward its max. */
export async function adminLoadDetails() {
  const rows = await q<{ name: string; pages: number; making: number; waiting: number; names: string[] }>(
    `SELECT name, sum(pages)::int AS pages, sum(making)::int AS making, sum(waiting)::int AS waiting, array_remove(array_agg(page), NULL) AS names FROM (
       SELECT lower(COALESCE(admin_profile, connected_by)) AS name, 1 AS pages, 0 AS making, 0 AS waiting, name AS page
         FROM fb_pages WHERE COALESCE(admin_profile, connected_by) IS NOT NULL
       UNION ALL
       SELECT lower(p->>'admin_name'), 0, CASE WHEN p->>'fb_page_id' IS NULL THEN 1 ELSE 0 END,
              CASE WHEN p->>'admin_invited_at' IS NOT NULL AND p->>'admin_accepted_at' IS NULL THEN 1 ELSE 0 END, NULL
         FROM page_kits, jsonb_array_elements(pages) p WHERE p->>'admin_name' IS NOT NULL
     ) t GROUP BY 1`);
  return Object.fromEntries(rows.map((r) => [r.name, { pages: r.pages, making: r.making, waiting: r.waiting, total: r.pages + r.making, names: r.names.slice(0, 40) }]));
}
