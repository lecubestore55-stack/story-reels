// Publish to a self-hosted WordPress site through its REST API with an Application Password
// (WordPress → Users → Profile → Application Passwords). Works over HTTPS.
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { WpSite } from "./settings";

async function wp(site: WpSite, method: string, route: string, body?: unknown, extraHeaders: Record<string, string> = {}, raw?: Buffer) {
  if (!site.username || !site.appPassword) throw new Error(`WordPress "${site.name}": username or application password missing (Settings)`);
  const auth = Buffer.from(`${site.username}:${site.appPassword.replace(/\s+/g, "")}`).toString("base64");
  const res = await fetch(`${site.url}/wp-json/wp/v2${route}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, ...(raw ? {} : { "Content-Type": "application/json" }), ...extraHeaders },
    body: raw ? new Uint8Array(raw) : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(90_000),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const hint = res.status === 401 ? " (check the username and the application password)" : res.status === 403 ? " (a security plugin or Cloudflare may block the REST API)" : res.status === 404 ? " (REST API not found: check the site URL and permalinks)" : "";
    throw new Error(`WordPress ${res.status}: ${json?.message || text.replace(/<[^>]+>/g, " ").slice(0, 200)}${hint}`);
  }
  if (json === null) throw new Error(`WordPress answered with a page instead of data: is ${site.url} the right URL? (${text.replace(/<[^>]+>/g, " ").trim().slice(0, 120)})`);
  return json;
}

export async function wpTest(site: WpSite) {
  const me = await wp(site, "GET", "/users/me?context=edit");
  const caps = me?.capabilities || {};
  if (!caps.publish_posts && !caps.edit_posts) throw new Error(`User "${me?.slug}" can't write posts on this site`);
  return { user: me?.name || me?.slug, canPublish: !!caps.publish_posts, canUpload: !!caps.upload_files };
}

export async function wpUploadImage(site: WpSite, file: string, title: string, alt: string) {
  const ext = path.extname(file).toLowerCase();
  const type = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : "image/png";
  const safe = (title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "recipe") + ext;
  const media = await wp(site, "POST", "/media", undefined, { "Content-Type": type, "Content-Disposition": `attachment; filename="${safe}"` }, await readFile(file));
  await wp(site, "POST", `/media/${media.id}`, { alt_text: alt, title, caption: "" }).catch(() => {});
  return { id: media.id as number, url: (media.source_url || media.guid?.rendered) as string };
}

async function categoryId(site: WpSite, name: string): Promise<number | null> {
  if (!name) return null;
  if (/^\d+$/.test(name)) return Number(name);
  const found = await wp(site, "GET", `/categories?search=${encodeURIComponent(name)}&per_page=50`);
  const hit = (found || []).find((c: any) => String(c.name).toLowerCase() === name.toLowerCase());
  if (hit) return hit.id;
  const made = await wp(site, "POST", "/categories", { name });
  return made.id;
}

/** Create the post, or update it when postId is given (republish after edits). */
export async function wpPublishPost(site: WpSite, p: { title: string; html: string; slug: string; excerpt: string; mediaId: number | null; postId?: number | null }) {
  const cat = await categoryId(site, site.category).catch(() => null);
  const body: Record<string, unknown> = {
    title: p.title,
    content: p.html,
    slug: p.slug,
    excerpt: p.excerpt,
    status: site.status,
    ...(p.mediaId ? { featured_media: p.mediaId } : {}),
    ...(cat ? { categories: [cat] } : {}),
  };
  const post = p.postId ? await wp(site, "POST", `/posts/${p.postId}`, body) : await wp(site, "POST", "/posts", body);
  return { id: post.id as number, link: post.link as string, status: post.status as string };
}
