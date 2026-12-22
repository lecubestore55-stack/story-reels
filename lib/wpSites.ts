// WordPress sites as seen by one user: agents add and manage their own, the admin sees all.
// Stored inside the integrations settings (app_settings), keys encrypted.
import { one, q } from "./db";
import { encrypt } from "./secrets";
import { randomKey, type WpSite } from "./settings";
import type { CurrentUser } from "./currentUser";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { makeZip } from "./zip";

async function raw(): Promise<any> {
  return (await one<{ value: any }>(`SELECT value FROM app_settings WHERE key='integrations'`))?.value || {};
}
async function save(value: any) {
  await q(
    `INSERT INTO app_settings(key, value) VALUES ('integrations',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`,
    [JSON.stringify(value)],
  );
}

/** Sites this user may use. The admin: all. An agent: only the sites given to them or added by them
 *  (an agent can have many sites; a site belongs to one agent or to the admin). */
export function usableSites<T extends { ownerId?: string }>(u: CurrentUser, list: T[]): T[] {
  if (u.role === "admin") return list;
  return list.filter((w) => w.ownerId === u.uid);
}
export const canUseSite = (u: CurrentUser, w: { ownerId?: string }, list: { ownerId?: string }[]) => usableSites(u, list).includes(w);

/** Admin: give a site to an agent (the agent can then download its plugin and publish to it), or back
 *  to the admin with "admin". An agent keeps every other site he has: one agent can have many sites. */
export async function setSiteOwner(siteId: string, ownerId: string) {
  const v = await raw();
  const list: any[] = v.wpSites || [];
  const w = list.find((x) => x.id === siteId);
  if (!w) throw Object.assign(new Error("Site not found"), { status: 404 });
  if (ownerId === "admin") { w.ownerId = "admin"; delete w.assigned; }
  else {
    if (!(await one(`SELECT 1 FROM users WHERE id::text=$1`, [ownerId]))) throw Object.assign(new Error("Unknown agent"), { status: 400 });
    w.ownerId = ownerId; w.assigned = true;
  }
  v.wpSites = list;
  await save(v);
}

/** Agents page (create an agent with a site): give this one site to the agent, keeping his others. */
export async function assignSite(agentId: string, siteId: string | null) {
  if (siteId) await setSiteOwner(siteId, agentId);
}
export const canManageSite = (u: CurrentUser, w: { ownerId?: string }) => u.role === "admin" || (w.ownerId || "admin") === u.uid;

export async function addSite(u: CurrentUser, input: { name: string; url: string; markets: string[]; category?: string; status?: string; imageInContent?: boolean }) {
  const v = await raw();
  const url = String(input.url || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/([^\s/]+\.[^\s/]+|localhost(:\d+)?)/i.test(url)) throw Object.assign(new Error("Write the site address, e.g. https://my-recipes.com"), { status: 400 });
  const site: WpSite = {
    id: Math.random().toString(36).slice(2, 8),
    name: String(input.name || url.replace(/^https?:\/\//, "")).trim().slice(0, 60),
    url,
    username: "",
    appPassword: "",
    markets: (input.markets || []).map(String),
    category: String(input.category || "").trim(),
    status: input.status === "publish" ? "publish" : "draft",
    imageInContent: !!input.imageInContent,
    mode: "plugin",
    siteKey: encrypt(randomKey()),
    ownerId: u.uid,
  };
  v.wpSites = [...(v.wpSites || []), site];
  await save(v);
  return site.id;
}

export async function updateSite(u: CurrentUser, id: string, f: Partial<WpSite>) {
  const v = await raw();
  const list: any[] = v.wpSites || [];
  const i = list.findIndex((w) => w.id === id);
  if (i < 0 || !canManageSite(u, list[i])) throw Object.assign(new Error("Site not found"), { status: 404 });
  const w = { ...list[i] };
  if (typeof f.name === "string") w.name = f.name.slice(0, 60);
  if (typeof f.category === "string") w.category = f.category.trim();
  if (f.status === "draft" || f.status === "publish") w.status = f.status;
  if (Array.isArray(f.markets)) w.markets = f.markets.map(String);
  if (typeof f.imageInContent === "boolean") w.imageInContent = f.imageInContent;
  if (typeof f.histats === "string") {
    const h = f.histats.trim();
    if (h && !/^\d{3,}$/.test(h) && !/^https?:\/\/([a-z0-9-]+\.)*histats\.com\//i.test(h)) throw Object.assign(new Error("Paste the Histats link (https://www.histats.com/…) or the site ID number"), { status: 400 });
    w.histats = h.slice(0, 300);
  }
  if ((f as any).newKey) w.siteKey = encrypt(randomKey()); // old plugin downloads stop working
  list[i] = w;
  v.wpSites = list;
  await save(v);
}

export async function removeSite(u: CurrentUser, id: string) {
  const v = await raw();
  const w = (v.wpSites || []).find((x: any) => x.id === id);
  if (!w || !canManageSite(u, w)) throw Object.assign(new Error("Site not found"), { status: 404 });
  v.wpSites = (v.wpSites || []).filter((x: any) => x.id !== id);
  await save(v);
}

/** Called by the plugin on every check: lets the page show "connected, last seen …". */
export async function touchSite(id: string, homeUrl?: string) {
  const v = await raw();
  const list: any[] = v.wpSites || [];
  const w = list.find((x) => x.id === id);
  if (!w) return;
  const last = w.lastSeen ? Date.parse(w.lastSeen) : 0;
  if (Date.now() - last < 60_000 && (!homeUrl || homeUrl === w.homeUrl)) return; // avoid a write on every call
  w.lastSeen = new Date().toISOString();
  if (homeUrl) w.homeUrl = homeUrl.slice(0, 200);
  await save(v);
}

/** The plugin zip with this site's connection built in (config.php): upload, activate, done. */
export async function pluginZip(site: WpSite, platformUrl: string): Promise<Buffer> {
  const php = await readFile(path.join(process.cwd(), "wordpress-plugin/story-reels-connector/story-reels-connector.php"));
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const config = `<?php\n// Connection to your Story Reels platform, made for "${esc(site.name)}". Keep this file private.\nif (!defined('ABSPATH')) exit;\ndefine('SRC_PLATFORM', '${esc(platformUrl)}');\ndefine('SRC_SITE', '${esc(site.id)}');\ndefine('SRC_KEY', '${esc(site.siteKey)}');\n`;
  return makeZip([
    { name: "story-reels-connector/", data: Buffer.alloc(0) },
    { name: "story-reels-connector/story-reels-connector.php", data: php },
    { name: "story-reels-connector/config.php", data: config },
  ]);
}

/**
 * Ask a plugin site to pick up its queued articles now (plugin 1.2.0+), instead of waiting for WordPress cron.
 * Best effort: older plugins answer 404 and the site still syncs on its own schedule.
 */
export async function pokeSite(site: WpSite): Promise<{ ok: boolean; status: number; error?: string }> {
  if (site.mode !== "plugin" || !site.siteKey) return { ok: false, status: 0, error: "not a plugin site" };
  const base = String((site as any).homeUrl || site.url || "").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) return { ok: false, status: 0, error: "no site URL" };
  const tryUrl = async (url: string) => {
    const res = await fetch(url, { method: "POST", headers: { "x-sr-key": site.siteKey, "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(150_000) });
    return res.status;
  };
  try {
    let status = await tryUrl(`${base}/wp-json/story-reels/v1/sync`);
    if (status === 404) status = await tryUrl(`${base}/?rest_route=/story-reels/v1/sync`); // sites without pretty links
    return { ok: status >= 200 && status < 300, status };
  } catch (e: any) {
    return { ok: false, status: 0, error: String(e?.message || e).slice(0, 200) };
  }
}

/** Histats stats page from a link or a site ID (SID). */
export const histatsLink = (v?: string) => {
  const h = String(v || "").trim();
  return !h ? null : /^\d+$/.test(h) ? `https://www.histats.com/viewstats/?SID=${h}&f=1` : h;
};
