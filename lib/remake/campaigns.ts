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
  /** Publish times ("16:00", "20:00"): each page gets one reel at each time. Empty = spread by the page's own rules. */
  times: string[];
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
  stopLine: boolean;           // the voice starts with "Stop scrolling!"
  // Posting
  facebook: boolean;           // schedule on a Facebook page
  posting: "page" | "auto" | "hand";   // page = each page's own mode, auto = the Meta app publishes, hand = agent posts it
  website: boolean;            // publish the recipe on WordPress
  site: string | null;         // WordPress site id (null = the first site of the country)
  linkViews: number | null;    // add the recipe link after X views (null = the page's goal)
  linkAfterMin: number | null; // or X minutes after posting (null = by views)
  commentTpl: string | null; linkTpl: string | null;   // comment templates (null = the default)
  // Budget (estimated costs, USD, 0 = no limit)
  budgetDay: number; budgetTotal: number;
}
export interface Campaign { id: string; name: string; owner_id: string; market: string; status: CampaignStatus; note: string | null; config: CampaignConfig; created_at: string; started_at: string | null }

/** New campaigns start with the Settings → Autopilot defaults. */
export async function defaultConfig(): Promise<CampaignConfig> {
  const s = await getIntegrations();
  const a = s.autopilot;
  return {
    pages: [], times: [], perPage: a.perPage, from: a.from, to: a.to, tz: a.tz, parallel: a.parallel, startAt: null,
    imageModel: null, voice: "elevenlabs", seconds: null, captions: s.captionsDefault.on, captionsPos: s.captionsDefault.pos,
    music: null, fx: null, hook: true, stopLine: false,
    facebook: a.facebook, posting: "page", website: a.website, site: null, linkViews: null, linkAfterMin: null, commentTpl: null, linkTpl: null,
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
    times: Array.isArray(c.times) ? [...new Set(c.times.map((x: any) => String(x).trim()).filter((x: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(x)).map((x: string) => x.padStart(5, "0")))].sort().slice(0, 12) as string[] : [],
    perPage: int(c.perPage, 1, 30, base.perPage), from: int(c.from, 0, 23, base.from), to: int(c.to, 1, 24, base.to),
    tz: String(c.tz || base.tz).slice(0, 60), parallel: int(c.parallel, 1, 5, base.parallel),
    startAt: c.startAt && !Number.isNaN(Date.parse(c.startAt)) ? new Date(c.startAt).toISOString() : null,
    imageModel: IMAGE_MODELS.some((m) => m.id === c.imageModel) ? c.imageModel : null,
    voice: c.voice === "in_model" ? "in_model" : "elevenlabs",
    seconds: c.seconds ? int(c.seconds, 5, 30, 15) : null,
    captions: !!c.captions, captionsPos: pos,
    music: tri(c.music), fx: tri(c.fx), hook: c.hook !== false, stopLine: !!c.stopLine,
    facebook: c.facebook !== false, posting: ["page", "auto", "hand"].includes(c.posting) ? c.posting : "page",
    website: c.website !== false, site: c.site ? String(c.site).slice(0, 80) : null, linkViews: c.linkViews ? int(c.linkViews, 100, 100_000_000, 10000) : null,
    linkAfterMin: c.linkAfterMin ? int(c.linkAfterMin, 1, 1440, 5) : null,
    commentTpl: c.commentTpl ? String(c.commentTpl).slice(0, 40) : null, linkTpl: c.linkTpl ? String(c.linkTpl).slice(0, 40) : null,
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
/** The admin also sees the agents' pages (agent = their username) and can choose them in his campaigns. */
export async function ownerPages(owner: string, market?: string) {
  return q<{ id: string; name: string; market: string; paused: boolean; agent: string | null }>(
    `SELECT p.id, p.name, p.market, (p.paused_at IS NOT NULL) AS paused, us.username AS agent
       FROM fb_pages p LEFT JOIN users us ON us.id::text = p.created_by
      WHERE ($2::text IS NULL OR p.market = $2)
        AND ($1 = 'admin' OR p.created_by = $1)
      ORDER BY (us.username IS NOT NULL), us.username, p.name`, [owner, market || null]);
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
    sound_music: c.music, sound_fx: c.fx, hook_first: c.hook, stop_line: c.stopLine,
  };
}

/** Reels per page per day: one per publish time, or the "reels per page" number. */
export const reelsPerPage = (c: CampaignConfig) => c.times.length || c.perPage;

/** The UTC moment of a local date + "HH:MM" in a time zone. */
export function zonedTime(day: { y: number; m: number; d: number }, hhmm: string, tz: string) {
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(day.y, day.m - 1, day.d, h, mi);
  const off = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  return new Date(guess - off(guess - off(guess)));
}

/** Local date (y, m, d) of a moment in a time zone, plus n days. */
export function localDay(t: Date, tz: string, plus = 0) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(t).map((x) => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + plus));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

/**
 * The first free publish time of the campaign among its pages: today's times not yet passed, then tomorrow's, and so on.
 * A page has one reel per time; the reels that don't fit today go to the next day.
 */
export async function nextTimeSlot(c: CampaignConfig, pageIds: string[], leadMin = 20) {
  if (!pageIds.length || !c.times.length) return null;
  const taken = await q<{ page_id: string; t: Date }>(
    `SELECT page_id::text, COALESCE(scheduled_at, posted_at) AS t FROM remake_posts
      WHERE page_id::text = ANY($1::text[]) AND status IN ('scheduled','publishing','processing','published','manual')
        AND COALESCE(scheduled_at, posted_at) > now() - interval '1 hour'`, [pageIds]);
  const earliest = Date.now() + leadMin * 60_000;
  for (let day = 0; day < 60; day++) {
    for (const hhmm of c.times) {
      const at = zonedTime(localDay(new Date(), c.tz, day), hhmm, c.tz);
      if (at.getTime() < earliest) continue;
      // pages are in order of preference (fewest recent reels first): the first one free at this time takes it.
      const page = pageIds.find((pid) => !taken.some((x) => x.page_id === pid && Math.abs(new Date(x.t).getTime() - at.getTime()) < 30 * 60_000));
      if (page) return { pageId: page, at };
    }
  }
  return null;
}

/** WordPress sites the campaign owner may use (no passwords): admin = all, agent = his own. */
export async function ownerSites(owner: string) {
  const s = await getIntegrations();
  const u = { role: owner === "admin" ? "admin" : "agent", uid: owner } as any;
  return s.wpSites.filter((w: any) => u.role === "admin" || w.ownerId === u.uid).map((w: any) => ({ id: w.id, name: w.name, url: w.url, markets: w.markets || [] }));
}
