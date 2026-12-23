// Meta Graph API: connect pages, publish reels, read their plays, comment and edit comments.
import { readFile, stat } from "node:fs/promises";
import { getIntegrations } from "./settings";

export class MetaError extends Error {
  constructor(message: string, public code?: number, public status = 400) { super(message); }
}

async function base() {
  const s = await getIntegrations();
  // META_GRAPH_URL only for tests against a fake Graph API.
  return { s, url: `${process.env.META_GRAPH_URL || "https://graph.facebook.com"}/${s.metaGraphVersion}` };
}

/** One Graph API call. Errors come back as MetaError with Meta's own message. */
export async function graph(method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string | number | boolean | undefined> = {}, minVersion?: string) {
  let { url } = await base();
  // Some fields need a recent Graph version (e.g. the AI label, v27): use it even if Settings has an older one.
  const cur = url.match(/\/v(\d+)\.\d+$/)?.[1];
  if (minVersion && cur && Number(cur) < Number(minVersion.slice(1).split(".")[0])) url = url.replace(/\/v\d+\.\d+$/, `/${minVersion}`);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
  const res = await fetch(method === "GET" ? `${url}${path}?${qs}` : `${url}${path}`, {
    method,
    headers: method === "GET" ? undefined : { "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "GET" ? undefined : qs,
    signal: AbortSignal.timeout(60_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const e = data.error || {};
    throw new MetaError(`Facebook: ${e.error_user_msg || e.message || `HTTP ${res.status}`}`, e.code);
  }
  return data;
}

export async function oauthUrl(redirectUri: string, state: string) {
  const { s } = await base();
  if (!s.metaAppId) throw new MetaError("Add the Meta App ID in Settings first");
  const scope = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_manage_engagement", "read_insights", "business_management"].join(",");
  // Facebook Login for Business: a configuration id replaces the scope list.
  const qs = new URLSearchParams({ client_id: s.metaAppId, redirect_uri: redirectUri, state, response_type: "code", ...(s.metaConfigId ? { config_id: s.metaConfigId, override_default_response_type: "true" } : { scope }) });
  return `https://www.facebook.com/${s.metaGraphVersion}/dialog/oauth?${qs}`;
}

/** Code from the login dialog → long-lived user token (page tokens made from it do not expire). */
export async function tokenFromCode(code: string, redirectUri: string) {
  const { s } = await base();
  const short = await graph("GET", "/oauth/access_token", { client_id: s.metaAppId, client_secret: s.metaAppSecret, redirect_uri: redirectUri, code });
  return longLived(short.access_token);
}

export async function longLived(userToken: string) {
  const { s } = await base();
  if (!s.metaAppId || !s.metaAppSecret) throw new MetaError("Add the Meta App ID and App secret in Settings first");
  const r = await graph("GET", "/oauth/access_token", { grant_type: "fb_exchange_token", client_id: s.metaAppId, client_secret: s.metaAppSecret, fb_exchange_token: userToken });
  return r.access_token as string;
}

/** Pages this person manages, with a page token each. */
export async function managedPages(userToken: string) {
  const out: { id: string; name: string; access_token: string; tasks?: string[] }[] = [];
  let after: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await graph("GET", "/me/accounts", { access_token: userToken, fields: "id,name,access_token,tasks", limit: 100, after });
    out.push(...(r.data || []));
    after = r.paging?.cursors?.after;
    if (!r.paging?.next) break;
  }
  return out;
}

/** Upload + publish a reel: start session, send the file, finish with the description. */
/**
 * Uploads a reel and publishes it now, or (scheduleAt) lets Facebook publish it at that time:
 * the upload happens ahead, so the reel goes out on time.
 */
export async function publishReel(pageId: string, token: string, file: string, description: string, scheduleAt?: Date) {
  const start = await graph("POST", `/${pageId}/video_reels`, { upload_phase: "start", access_token: token });
  const size = (await stat(file)).size;
  const up = await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/${(await base()).s.metaGraphVersion}/${start.video_id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(size), "Content-Type": "application/octet-stream" },
    body: await readFile(file),
    signal: AbortSignal.timeout(15 * 60_000),
  });
  const upData: any = await up.json().catch(() => ({}));
  if (!up.ok || upData.success === false || upData.error) throw new MetaError(`Facebook upload: ${upData.error?.message || upData.debug_info?.message || `HTTP ${up.status}`}`);
  // is_ai_generated: Meta's "AI info" disclosure, set when the reel is published (Reels Publishing API, finish step).
  const finish: Record<string, string | number | boolean | undefined> = scheduleAt
    ? { upload_phase: "finish", video_id: start.video_id, video_state: "SCHEDULED", scheduled_publish_time: Math.floor(scheduleAt.getTime() / 1000), description, access_token: token }
    : { upload_phase: "finish", video_id: start.video_id, video_state: "PUBLISHED", description, access_token: token };
  let aiLabel: true | string = true;
  try {
    await graph("POST", `/${pageId}/video_reels`, { ...finish, is_ai_generated: true });
  } catch (e: any) {
    // An older Graph version may not know the field: publish anyway and report it.
    if (scheduleAt && /schedul/i.test(e.message)) throw new MetaError(`SCHEDULE_REFUSED: ${e.message}`, e.code);
    if (!/is_ai_generated|param/i.test(e.message)) throw e;
    await graph("POST", `/${pageId}/video_reels`, finish);
    aiLabel = e.message;
  }
  return { videoId: start.video_id as string, aiLabel };
}

/** Deletes a reel that Facebook has not published yet (a scheduled one being cancelled). */
export const deleteVideo = (videoId: string, token: string) => graph("DELETE", `/${videoId}`, { access_token: token });

/** Sets the reel's cover (thumbnail) from a JPEG file. */
export async function setReelThumbnail(videoId: string, token: string, file: string) {
  const { url } = await base();
  const form = new FormData();
  form.set("access_token", token);
  form.set("is_preferred", "true");
  form.set("source", new Blob([await readFile(file)], { type: "image/jpeg" }), "cover.jpg");
  const res = await fetch(`${url}/${videoId}/thumbnails`, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new MetaError(`Facebook cover: ${data.error?.error_user_msg || data.error?.message || `HTTP ${res.status}`}`, data.error?.code);
}

/** "published", "processing" or "error: …" */
export async function reelState(videoId: string, token: string): Promise<string> {
  const r = await graph("GET", `/${videoId}`, { fields: "status", access_token: token });
  const st = r.status || {};
  for (const ph of ["uploading_phase", "processing_phase", "publishing_phase"]) {
    if (st[ph]?.status === "error") return `error: ${st[ph]?.errors?.[0]?.message || ph.replace("_phase", "") + " failed"}`;
  }
  if (st.video_status === "error") return "error: Facebook could not process the video";
  if (st.publishing_phase?.status === "complete" || st.publishing_phase?.publish_status === "published") return "published";
  return "processing";
}

/** Plays of a reel (null when Meta has no number yet). */
export async function reelPlays(videoId: string, token: string): Promise<number | null> {
  const r = await graph("GET", `/${videoId}/video_insights`, { metric: "fb_reels_total_plays,blue_reels_play_count", access_token: token });
  const val = (name: string) => r.data?.find((m: any) => m.name === name)?.values?.[0]?.value;
  const v = val("fb_reels_total_plays") ?? val("blue_reels_play_count");
  return typeof v === "number" ? v : null;
}

export const comment = async (objectId: string, token: string, message: string) =>
  (await graph("POST", `/${objectId}/comments`, { message, access_token: token })).id as string;

/** Ask Facebook to read the page again (title, picture), so the link preview in the comment is complete. Best effort. */
export const scrapeUrl = (url: string, token: string) =>
  graph("POST", `/`, { id: url, scrape: "true", access_token: token }).then(() => true, () => false);

export const editComment = (commentId: string, token: string, message: string) =>
  graph("POST", `/${commentId}`, { message, access_token: token });

/** Video id from a reel link the agent pasted (facebook.com/reel/123, /videos/123, ?v=123). */
export const videoIdFromUrl = (url?: string | null) => url?.match(/(?:\/reel\/|\/videos\/(?:[^/]+\/)?|[?&]v=)(\d{6,})/)?.[1] || null;
