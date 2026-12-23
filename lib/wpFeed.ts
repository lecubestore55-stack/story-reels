import { q } from "./db";
import { getIntegrations, type WpSite } from "./settings";
import { publicFileUrl } from "./publicFiles";
import { safeEqual } from "./auth";
import { ensureOgImage } from "./remake/cover";

/** The site (plugin mode) whose id + key match, or null. */
export async function siteFromKey(siteId: string, key: string): Promise<{ site: WpSite; baseUrl: string } | null> {
  const s = await getIntegrations();
  const site = s.wpSites.find((w) => w.id === siteId && w.mode === "plugin");
  if (!site || !site.siteKey || !key || !safeEqual(key, site.siteKey)) return null;
  return { site, baseUrl: s.publicBaseUrl };
}

/** Articles waiting for this site, built from the latest plan (edits made after "Publish" are included). */
export async function feedFor(site: WpSite, baseUrl: string) {
  const rows = await q(
    `SELECT id, plan, reference_path, wp FROM remakes WHERE wp->>'siteId' = $1 AND wp->>'state' = 'queued' ORDER BY updated_at LIMIT 10`,
    [site.id],
  );
  return Promise.all(rows
    .filter((r) => r.plan?.website_recipe)
    .map(async (r) => {
      const og = await ensureOgImage(r).catch(() => null);
      const rec = r.plan.website_recipe;
      const imageChanged = !!r.reference_path && (r.wp?.mediaPath !== r.reference_path || !r.wp?.mediaId);
      return {
        remake_id: r.id,
        post_id: r.wp?.postId || null,
        title: rec.title,
        html: rec.html,
        slug: rec.slug,
        excerpt: rec.meta_description,
        seo_title: rec.seo_title,
        image_url: r.reference_path && baseUrl ? publicFileUrl(baseUrl, r.reference_path, 24 * 3600) : null,
        image_path: r.reference_path,
        image_changed: imageChanged,
        media_id: r.wp?.mediaId || null,
        image_alt: r.plan.dish,
        category: site.category,
        status: site.status,
        image_in_content: site.imageInContent,
        // Wide picture for the Facebook link preview (the featured image stays the vertical one).
        og_image_url: og && baseUrl ? publicFileUrl(baseUrl, og, 24 * 3600) : null,
        og_image_path: og,
      };
    }));
}
