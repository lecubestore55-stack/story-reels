import { KIE_RENAMED } from "./ai/imageModels";
import { one, q } from "./db";
import { decrypt, encrypt, mask } from "./secrets";

export type ProviderId = "kie" | "yir";

/** How one generation role (reference image or video) is sent to a provider. */
export interface GenRole {
  provider: ProviderId;
  model: string;
  /**
   * JSON body/input template. Strings equal to "{{prompt}}", "{{image_url}}", "{{duration}}", "{{model}}"
   * are replaced with the real value (numbers stay numbers). kie: this is the `input` object.
   * yir: this is the whole request body.
   */
  template: string;
}

export interface SoundTrack { id: string; name: string; file: string; markets: string[] }
export interface SoundSettings {
  on: boolean;
  intro: "none" | "tak" | "snap" | "whoosh" | "impact" | "pop" | "custom";
  introFile: string;        // custom intro sound (data path), when intro = custom
  introVolume: number;      // 0 - 1.5
  outro: "none" | "tak_echo" | "custom";   // sound on the last second (it ends with the reel)
  outroFile: string;
  outroVolume: number;
  musicVolume: number;      // 0 - 1 (under the voice, lowered more while someone speaks)
  tracks: SoundTrack[];     // one is picked per reel (same country first)
}

export interface Integrations {
  kieApiKey: string;
  yirApiKey: string;
  /** Who runs Claude: "fal" (your FAL_KEY, OpenRouter on fal) or "kie" (kie.ai's Anthropic-compatible endpoint). */
  brainProvider: "fal" | "kie";
  falBrainModel: string;  // OpenRouter model name on fal, e.g. anthropic/claude-sonnet-5
  brainBaseUrl: string;   // Anthropic-compatible endpoint (kie: https://api.kie.ai/claude)
  brainModel: string;
  image: GenRole;
  video: GenRole;
  publicBaseUrl: string;  // e.g. https://reels.example.com, used to give providers a link to the reference image
  brainFallbackModels: string; // comma separated, tried when the main model keeps failing
  /** ElevenLabs voices saved by the admin (e.g. native Polish voices from the ElevenLabs Voice Library, by voice ID). */
  voices: { name: string; id: string; market: string }[];
  /** Voice used when a remake has none chosen: a saved voice ID or a preset name. */
  defaultVoice: Record<string, string>;
  /** Who makes the ElevenLabs voice of the remakes: kie.ai (cheaper) or fal.ai. The other one is the backup. */
  ttsProvider: "kie" | "fal";
  /** Voice speed of the remakes (1 = normal, viral reels are often 1.1-1.2): the voice is sped up and the script gets more words. */
  voiceSpeed: number;
  kieTtsModel: string;
  /** WordPress recipe sites the remakes can publish to (Application Passwords, stored encrypted). */
  wpSites: WpSite[];
  /** Meta app used to post reels on the Facebook pages, read their views and edit the comment. */
  metaAppId: string;
  metaAppSecret: string;   // stored encrypted
  metaGraphVersion: string;
  metaConfigId: string;
  /** "manual": the platform prepares each reel and an agent posts it by hand (To post page). "api": the Meta app posts it. */
  fbMode: "manual" | "api";
  /** New pages: the Facebook profile agents add as admin (changes from period to period). */
  pageAdmin: { name: string; url: string; note: string };
  /** Profiles added as admin on the new pages, in turn (the one with the fewest pages first), so no profile carries all of them. */
  pageAdmins: { name: string; url: string; note: string; maxPages: number }[];
  /** Optional cookies.txt (Netscape format) for reels that need a login to download. Stored encrypted. */
  downloadCookies: string;
  /** Music under the voice and an intro sound effect on every final reel. */
  sound: SoundSettings;
  /** Autopilot: uploaded viral videos go through every step and get posted, within these limits. */
  autopilot: { on: boolean; from: number; to: number; tz: string; perDay: number; perPage: number; parallel: number; budgetUsd: number; website: boolean; facebook: boolean;
    healthReels: number; healthViews: number };    // Facebook Login for Business configuration (replaces the list of permissions)
  /** What new remakes start with (each remake can still change it). */
  captionsDefault: { on: boolean; pos: "top" | "middle" | "bottom" };
  /** Estimated prices, only used for the usage/cost counters per agent. */
  prices: { brainInputPerM: number; brainOutputPerM: number; imageUsd: number; videoPerSecondUsd: number };
}

/** Settings saved with a kie.ai model name that was renamed keep working. */
function renamedImage(r: GenRole): GenRole {
  return r.provider === "kie" && KIE_RENAMED[r.model] ? { ...r, model: KIE_RENAMED[r.model] } : r;
}

export interface WpSite {
  id: string;            // short id, e.g. "pl-main"
  name: string;
  url: string;           // https://your-site.com
  username: string;
  appPassword: string;   // WordPress Application Password (Users → Profile)
  markets: string[];     // markets this site is for (pl, us, hu…)
  category: string;      // category name, created if missing; empty = none
  status: "draft" | "publish";
  imageInContent: boolean; // also put the reference image at the top of the article
  /** "plugin": the site pulls posts with the Story Reels Connector plugin (works behind bot protection).
   *  "rest": the platform pushes through the REST API with an Application Password. */
  mode: "plugin" | "rest";
  siteKey: string;       // secret the plugin sends (plugin mode)
  ownerId: string;       // who added it: "admin" or an agent's user id (agents manage their own sites)
  assigned?: boolean;    // given to the agent by the admin (Agents page)
  lastSeen?: string;     // last time the plugin checked in
  homeUrl?: string;      // what the plugin reports as the site address
  histats?: string;      // Histats stats link (or site ID) the agent opens to check the traffic
}

export const DEFAULTS: Integrations = {
  kieApiKey: "",
  yirApiKey: "",
  brainProvider: "fal",
  falBrainModel: process.env.FAL_LLM_MODEL || "anthropic/claude-sonnet-5",
  brainBaseUrl: "https://api.kie.ai/claude",
  brainModel: "claude-opus-5-5",
  image: {
    provider: "kie",
    model: "gpt-image-2-6/flare-text-to-image",
    template: JSON.stringify({ prompt: "{{prompt}}", aspect_ratio: "9:16" }, null, 2),
  },
  video: {
    provider: "yir",
    model: "meta/muse-video-2.0",
    template: JSON.stringify(
      {
        model: "{{model}}",
        input: { type: "reference", prompt: "{{prompt}}", references: [{ role: "reference_image", url: "{{image_url}}" }] },
        parameters: { duration: "{{duration}}", aspect_ratio: "9:16" },
      },
      null,
      2,
    ),
  },
  publicBaseUrl: process.env.PUBLIC_BASE_URL || "",
  brainFallbackModels: "claude-sonnet-5-5",
  voices: [],
  wpSites: [],
  captionsDefault: { on: true, pos: "top" },
  metaAppId: process.env.META_APP_ID || "",
  metaAppSecret: "",
  metaGraphVersion: "v27.0",
  metaConfigId: "",
  fbMode: "manual",
  pageAdmin: { name: "", url: "", note: "" },
  pageAdmins: [],
  downloadCookies: "",
  sound: { on: false, intro: "tak", introFile: "", introVolume: 0.9, outro: "tak_echo", outroFile: "", outroVolume: 0.9, musicVolume: 0.18, tracks: [] },
  autopilot: { on: false, from: 8, to: 22, tz: "Africa/Casablanca", perDay: 0, perPage: 2, parallel: 2, budgetUsd: 15, website: true, facebook: true, healthReels: 5, healthViews: 500 },
  defaultVoice: { pl: "Jessica", us: "Jessica" },
  ttsProvider: "kie",
  voiceSpeed: 1.15,
  kieTtsModel: "elevenlabs/text-to-speech-v4",
  prices: { brainInputPerM: 1.6, brainOutputPerM: 8, imageUsd: 0.025, videoPerSecondUsd: 0.05 },
};

const KEY = "integrations";

export async function getIntegrations(): Promise<Integrations> {
  const row = await one<{ value: any }>(`SELECT value FROM app_settings WHERE key=$1`, [KEY]);
  const v = row?.value || {};
  return {
    ...DEFAULTS,
    ...v,
    image: renamedImage({ ...DEFAULTS.image, ...(v.image || {}) }),
    video: { ...DEFAULTS.video, ...(v.video || {}) },
    prices: { ...DEFAULTS.prices, ...(v.prices || {}) },
    voices: Array.isArray(v.voices) ? v.voices : [],
    captionsDefault: { ...DEFAULTS.captionsDefault, ...(v.captionsDefault || {}) },
    pageAdmin: { ...DEFAULTS.pageAdmin, ...(v.pageAdmin || {}) },
    // One admin saved the old way becomes the first of the list.
    pageAdmins: Array.isArray(v.pageAdmins) && v.pageAdmins.length ? v.pageAdmins : v.pageAdmin?.name ? [{ ...DEFAULTS.pageAdmin, maxPages: 0, ...v.pageAdmin }] : [],
    autopilot: { ...DEFAULTS.autopilot, ...(v.autopilot || {}) },
    sound: { ...DEFAULTS.sound, ...(v.sound || {}) },
    wpSites: (Array.isArray(v.wpSites) ? v.wpSites : []).map((w: any) => ({ mode: "rest", ...w, appPassword: decrypt(w.appPassword), siteKey: decrypt(w.siteKey) })),
    defaultVoice: { ...DEFAULTS.defaultVoice, ...(v.defaultVoice || {}) },
    ttsProvider: v.ttsProvider === "fal" ? "fal" : "kie",
    voiceSpeed: Number.isFinite(Number(v.voiceSpeed)) && v.voiceSpeed !== null && v.voiceSpeed !== "" ? Math.min(1.3, Math.max(1, Number(v.voiceSpeed))) : DEFAULTS.voiceSpeed,
    kieTtsModel: typeof v.kieTtsModel === "string" && v.kieTtsModel.trim() ? v.kieTtsModel.trim() : DEFAULTS.kieTtsModel,
    kieApiKey: decrypt(v.kieApiKey) || process.env.KIE_API_KEY || "",
    yirApiKey: decrypt(v.yirApiKey) || process.env.YIR_API_KEY || "",
    metaAppSecret: decrypt(v.metaAppSecret) || process.env.META_APP_SECRET || "",
    downloadCookies: decrypt(v.downloadCookies) || "",
    metaGraphVersion: /^v\d+\.\d+$/.test(v.metaGraphVersion || "") ? v.metaGraphVersion : DEFAULTS.metaGraphVersion,
    publicBaseUrl: (v.publicBaseUrl || DEFAULTS.publicBaseUrl || "").replace(/\/+$/, ""),
  };
}

/** Settings as shown in the browser: keys are masked, never sent back in full. */
export async function getIntegrationsPublic() {
  const s = await getIntegrations();
  return {
    ...s, kieApiKey: mask(s.kieApiKey), yirApiKey: mask(s.yirApiKey), hasKie: !!s.kieApiKey, hasYir: !!s.yirApiKey,
    metaAppSecret: mask(s.metaAppSecret), hasMetaSecret: !!s.metaAppSecret,
    downloadCookies: s.downloadCookies ? "(saved)" : "", hasDownloadCookies: !!s.downloadCookies,
    // The site key stays visible to the admin: it must be pasted into the plugin.
    wpSites: s.wpSites.map((w) => ({ ...w, appPassword: mask(w.appPassword), hasPassword: !!w.appPassword })),
  };
}

/** Save from the Settings page. An empty key field keeps the saved key; "-" clears it. */
export async function saveIntegrations(input: Partial<Integrations>) {
  const row = await one<{ value: any }>(`SELECT value FROM app_settings WHERE key=$1`, [KEY]);
  const old = row?.value || {};
  const keyField = (incoming: string | undefined, prev: string | undefined) => {
    if (incoming === undefined || incoming === "" || incoming.includes("…")) return prev || "";
    if (incoming.trim() === "-") return "";
    return encrypt(incoming.trim());
  };
  for (const role of ["image", "video"] as const) {
    const t = input[role]?.template;
    if (t !== undefined) {
      try { JSON.parse(t); } catch { throw new Error(`The ${role} template is not valid JSON`); }
    }
  }
  const value = {
    ...old,
    ...input,
    image: { ...DEFAULTS.image, ...(old.image || {}), ...(input.image || {}) },
    video: { ...DEFAULTS.video, ...(old.video || {}), ...(input.video || {}) },
    prices: { ...DEFAULTS.prices, ...(old.prices || {}), ...(input.prices || {}) },
    defaultVoice: { ...DEFAULTS.defaultVoice, ...(old.defaultVoice || {}), ...(input.defaultVoice || {}) },
    captionsDefault: {
      on: input.captionsDefault ? !!input.captionsDefault.on : old.captionsDefault?.on ?? true,
      pos: ["top", "middle", "bottom"].includes(input.captionsDefault?.pos as string) ? input.captionsDefault!.pos : old.captionsDefault?.pos || "top",
    },
    voices: Array.isArray(input.voices)
      ? input.voices
          .map((x: any) => ({ name: String(x.name || "").trim().slice(0, 60), id: String(x.id || "").trim(), market: String(x.market || "pl") }))
          .filter((x) => x.name && isVoiceId(x.id))
      : old.voices || [],
    wpSites: Array.isArray(input.wpSites)
      ? input.wpSites.map((w: any) => {
          const prev = (old.wpSites || []).find((x: any) => x.id === w.id);
          const url = String(w.url || "").trim().replace(/\/+$/, "");
          if (w.mode === "rest" && !/^https?:\/\/[^\s/]+/i.test(url)) throw new Error(`WordPress site "${w.name || w.id}": the URL must start with https://`);
          return {
            id: String(w.id || "").trim() || Math.random().toString(36).slice(2, 8),
            name: String(w.name || url).slice(0, 60),
            url,
            username: String(w.username || "").trim(),
            appPassword: keyField(w.appPassword, prev?.appPassword),
            markets: (Array.isArray(w.markets) ? w.markets : []).map(String),
            category: String(w.category || "").trim(),
            status: w.status === "publish" ? "publish" : "draft",
            imageInContent: !!w.imageInContent,
            mode: w.mode === "rest" ? "rest" : "plugin",
            siteKey: keyField(w.siteKey, prev?.siteKey) || encrypt(randomKey()),
            ownerId: prev?.ownerId || w.ownerId || "admin",
            lastSeen: prev?.lastSeen, homeUrl: prev?.homeUrl, assigned: prev?.assigned, histats: prev?.histats,
          };
        })
      : old.wpSites || [],
    kieApiKey: keyField(input.kieApiKey, old.kieApiKey),
    yirApiKey: keyField(input.yirApiKey, old.yirApiKey),
    metaAppSecret: keyField(input.metaAppSecret, old.metaAppSecret),
    downloadCookies: input.downloadCookies === undefined || input.downloadCookies === "(saved)" ? old.downloadCookies || "" : input.downloadCookies.trim() === "-" ? "" : input.downloadCookies.trim() ? encrypt(input.downloadCookies.trim()) : old.downloadCookies || "",
    autopilot: input.autopilot ? (() => {
      const a: any = input.autopilot, n = (v: any, min: number, max: number, d: number) => Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Math.round(Number(v)) : d));
      return {
        on: !!a.on, from: n(a.from, 0, 23, 8), to: n(a.to, 1, 24, 22), tz: String(a.tz || "Africa/Casablanca").slice(0, 60),
        perDay: n(a.perDay, 0, 200, 0), perPage: n(a.perPage, 1, 30, 2), parallel: n(a.parallel, 1, 5, 2), budgetUsd: Math.max(0, Number(a.budgetUsd) || 0),
        website: a.website !== false, facebook: a.facebook !== false,
        healthReels: n(a.healthReels, 0, 50, 5), healthViews: n(a.healthViews, 0, 10_000_000, 500),
      };
    })() : old.autopilot || DEFAULTS.autopilot,
    pageAdmin: input.pageAdmin ? {
      name: String(input.pageAdmin.name || "").trim().slice(0, 80),
      url: /^https?:\/\//i.test(String(input.pageAdmin.url || "")) ? String(input.pageAdmin.url).trim() : "",
      note: String(input.pageAdmin.note || "").trim().slice(0, 300),
    } : old.pageAdmin || DEFAULTS.pageAdmin,
    pageAdmins: Array.isArray(input.pageAdmins)
      ? input.pageAdmins.slice(0, 20).map((a: any) => ({
          name: String(a?.name || "").trim().slice(0, 80),
          url: /^https?:\/\//i.test(String(a?.url || "")) ? String(a.url).trim() : "",
          note: String(a?.note || "").trim().slice(0, 300),
          maxPages: Math.max(0, Math.min(1000, Math.round(Number(a?.maxPages) || 0))),
        })).filter((a: any) => a.name)
      : old.pageAdmins || [],
    fbMode: input.fbMode === "api" || input.fbMode === "manual" ? input.fbMode : old.fbMode === "api" ? "api" : "manual",
    metaConfigId: input.metaConfigId !== undefined ? String(input.metaConfigId).replace(/\D/g, "") : old.metaConfigId || "",
    metaAppId: input.metaAppId !== undefined ? String(input.metaAppId).replace(/\D/g, "") : old.metaAppId || "",
  };
  await q(
    `INSERT INTO app_settings(key, value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
    [KEY, JSON.stringify(value)],
  );
}

/** Fill a JSON template: whole-string placeholders keep the value's type, others are replaced inside text. */
export const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");

export function fillTemplate(template: string, vars: Record<string, string | number>): any {
  const walk = (v: any): any => {
    if (typeof v === "string") {
      const whole = v.match(/^\{\{(\w+)\}\}$/);
      if (whole && whole[1] in vars) return vars[whole[1]];
      return v.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(JSON.parse(template));
}

/** An ElevenLabs voice ID (letters and digits, about 20 characters). */
export const isVoiceId = (v: string) => /^[A-Za-z0-9]{15,40}$/.test(v);
