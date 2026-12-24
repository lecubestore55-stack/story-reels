// Campaigns: the Autopilot works campaign by campaign. A campaign has its reels (links or uploaded videos)
// and its own settings: which pages, reels per page per day, hours, the look of the reel, how it is posted, and a budget.
import { one, q } from "@/lib/db";
import { getIntegrations } from "@/lib/settings";
import { IMAGE_MODELS } from "@/lib/ai/imageModels";
import { isMarket } from "./markets";

export type CampaignStatus = "running" | "paused" | "done";
export interface CampaignConfig {
  /** Facebook pages of the campaign (empty = all the owner's active pages of the country). */
  pages: string[];
  perPage: number;          // reels per page per day
  from: number; to: number; tz: string;   // hours when new reels start
  parallel: number;         // reels made at the same time
  startAt: string | null;   // the campaign starts on this date (ISO), null = now
  // Look of the reel
  imageModel: string | null;   // null = Settings
  voice: "elevenlabs" | "in_model";
  seconds: number | null;      // length of the remake, null = like the original
  captions: boolean; captionsPos: "top" | "middle" | "bottom";
  music: boolean | null; fx: boolean | null;   // null = Settings → Music
  hook: boolean;
  // Posting
  facebook: boolean;           // schedule on a Facebook page
  posting: "page" | "auto" | "hand";   // page = each page's own mode, auto = the Meta app publishes, hand = agent posts it
  website: boolean;            // publish the recipe on WordPress
  linkViews: number | null;    // add the recipe link after X views (null = the page's goal)
  // Budget (estimated costs, USD, 0 = no limit)
  budgetDay: number; budgetTotal: number;
}
export interface Campaign { id: string; name: string; owner_id: string; market: string; status: CampaignStatus; note: string | null; config: CampaignConfig; created_at: string; started_at: string | null }

/** New campaigns start with the Settings → Autopilot defaults. */
export async function defaultConfig(): Promise<CampaignConfig> {
  const s = await getIntegrations();
  const a = s.autopilot;
  return {
    pages: [], perPage: a.perPage, from: a.from, to: a.to, tz: a.tz, parallel: a.parallel, startAt: null,
    imageModel: null, voice: "elevenlabs", seconds: null, captions: s.captionsDefault.on, captionsPos: s.captionsDefault.pos,
    music: null, fx: null, hook: true,
    facebook: a.facebook, posting: "page", website: a.website, linkViews: null,
    budgetDay: a.budgetUsd, budgetTotal: 0,
  };
}

const int = (v: any, min: number, max: number, d: number) => Math.min(max, Math.max(min, Number.isFinite(Number(v)) && v !== "" && v !== null ? Math.round(Number(v)) : d));
const tri = (v: any) => (v === true || v === "on" ? true : v === false || v === "off" ? false : null);

/** Cleans what the form sent. */
export function cleanConfig(input: any, base: CampaignConfig): CampaignConfig {
  const c: any = { ...base, ...(input || {}) };
  const pos = ["top", "middle", "bottom"].includes(c.captionsPos) ? c.captionsPos : base.captionsPos;
  return {
    pages: Array.isArray(c.pages) ? [...new Set(c.pages.map(String))].slice(0, 200) as string[] : [],
    perPage: int(c.perPage, 1, 30, base.perPage), from: int(c.from, 0, 23, base.from), to: int(c.to, 1, 24, base.to),
    tz: String(c.tz || base.tz).slice(0, 60), parallel: int(c.parallel, 1, 5, base.parallel),
    startAt: c.startAt && !Number.isNaN(Date.parse(c.startAt)) ? new Date(c.startAt).toISOString() : null,
    imageModel: IMAGE_MODELS.some((m) => m.id === c.imageModel) ? c.imageModel : null,
    voice: c.voice === "in_model" ? "in_model" : "elevenlabs",
    seconds: c.seconds ? int(c.seconds, 5, 30, 15) : null,
    captions: !!c.captions, captionsPos: pos,
    music: tri(c.music), fx: tri(c.fx), hook: c.hook !== false,
    facebook: c.facebook !== false, posting: ["page", "auto", "hand"].includes(c.posting) ? c.posting : "page",
    website: c.website !== false, linkViews: c.linkViews ? int(c.linkViews, 100, 100_000_000, 10000) : null,
    budgetDay: Math.max(0, Number(c.budgetDay) || 0), budgetTotal: Math.max(0, Number(c.budgetTotal) || 0),
  };
}

export async function getCampaign(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const c = await one<Campaign>(`SELECT * FROM campaigns WHERE id=$1`, [id]);
  if (!c) return null;
  return { ...c, config: cleanConfig(c.config, await defaultConfig()) };
}

/** Admin: every campaign; agent: only his own. */
export function canSee(u: { role: string; uid: string }, c: { owner_id: string }) {
  return u.role === "admin" || c.owner_id === u.uid;
}

export async function createCampaign(owner: string, name: string, market: string, config: any) {
  if (!isMarket(market)) throw Object.assign(new Error("Choose the country"), { status: 400 });
  const cfg = cleanConfig(config, await defaultConfig());
  return (await one<{ id: string }>(
    `INSERT INTO campaigns(name, owner_id, market, status, config) VALUES ($1,$2,$3,'paused',$4) RETURNING id`,
    [name.trim().slice(0, 80) || `Campaign ${market.toUpperCase()}`, owner, market, JSON.stringify(cfg)]))!.id;
}

/** The owner's "Default" campaign of this country (several videos added without choosing a campaign go there). */
export async function defaultCampaign(owner: string, market: string) {
  const c = await one<{ id: string }>(`SELECT id FROM campaigns WHERE owner_id=$1 AND market=$2 AND name=$3 ORDER BY created_at LIMIT 1`, [owner, market, `Default ${market.toUpperCase()}`]);
  if (c) return c.id;
  const id = await createCampaign(owner, `Default ${market.toUpperCase()}`, market, {});
  await q(`UPDATE campaigns SET status='running', started_at=now() WHERE id=$1`, [id]);
  return id;
}

/** Pages the owner may use in a campaign of this country. */
export async function ownerPages(owner: string, market?: string) {
  return q<{ id: string; name: string; market: string; paused: boolean }>(
    `SELECT p.id, p.name, p.market, (p.paused_at IS NOT NULL) AS paused FROM fb_pages p
      WHERE ($2::text IS NULL OR p.market = $2)
        AND (CASE WHEN $1 = 'admin' THEN NOT EXISTS (SELECT 1 FROM users us WHERE us.id::text = p.created_by) ELSE p.created_by = $1 END)
      ORDER BY p.name`, [owner, market || null]);
}

/** Numbers of each campaign: reels by state, posted, views, cost today and in total. */
export async function campaignStats(ids: string[], tz: string) {
  if (!ids.length) return {} as Record<string, any>;
  const rows = await q<any>(
    `SELECT c.id,
            count(r.id)::int AS total,
            count(r.id) FILTER (WHERE r.autopilot = 'waiting')::int AS waiting,
            count(r.id) FILTER (WHERE r.autopilot = 'running')::int AS running,
            count(r.id) FILTER (WHERE r.autopilot = 'done')::int AS done,
            count(r.id) FILTER (WHERE r.autopilot = 'stopped')::int AS stopped,
            count(r.id) FILTER (WHERE r.auto_started_at >= date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2)::int AS today,
            (SELECT count(*)::int FROM remake_posts x JOIN remakes o ON o.id = x.remake_id WHERE o.campaign_id = c.id AND x.status IN ('published','manual')) AS posted,
            (SELECT count(*)::int FROM remake_posts x JOIN remakes o ON o.id = x.remake_id WHERE o.campaign_id = c.id AND x.status = 'scheduled') AS scheduled,
            (SELECT COALESCE(sum(x.plays), 0)::bigint FROM remake_posts x JOIN remakes o ON o.id = x.remake_id WHERE o.campaign_id = c.id) AS views,
            (SELECT COALESCE(sum(e.cost_usd), 0)::float FROM usage_events e JOIN remakes o ON o.id = e.remake_id WHERE o.campaign_id = c.id) AS cost,
            (SELECT COALESCE(sum(e.cost_usd), 0)::float FROM usage_events e JOIN remakes o ON o.id = e.remake_id WHERE o.campaign_id = c.id
               AND e.created_at >= date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2) AS cost_today
       FROM campaigns c LEFT JOIN remakes r ON r.campaign_id = c.id
      WHERE c.id = ANY($1::uuid[]) GROUP BY c.id`, [ids, tz]);
  return Object.fromEntries(rows.map((r) => [r.id, { ...r, views: Number(r.views) }]));
}

/** The settings of the reel copied from the campaign when the reel starts (changes made before it starts count). */
export function reelFields(c: CampaignConfig) {
  return {
    voice_mode: c.voice, image_model: c.imageModel, target_seconds: c.seconds, captions: c.captions, captions_pos: c.captionsPos,
    sound_music: c.music, sound_fx: c.fx, hook_first: c.hook,
  };
}
