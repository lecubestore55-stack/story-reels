import { rm } from "node:fs/promises";
import { one, q } from "@/lib/db";
import { fail, isUuid, json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { abs } from "@/lib/storage";
import { STEPS, enqueueKit, kitsFor, setPage } from "@/lib/remake/pageKit";
import { syncProfiles } from "@/lib/remake/fbAuto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

async function load(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const u = await currentUser(req);
  const k = isUuid(id) ? await one<any>(`SELECT * FROM page_kits WHERE id=$1`, [id]) : null;
  if (!k || (u.role !== "admin" && k.owner_id !== u.uid)) throw Object.assign(new Error("Not found"), { status: 404 });
  return { u, k };
}

// { action: "retry" } new names · { idx, action: "logo" } new logo · { idx, steps: {created: true} } · { idx, fb_url }
export const PATCH = route(async (req: Request, ctx: Ctx) => {
  const { u, k } = await load(req, ctx);
  const b = await req.json();
  if (b.action === "retry") {
    await q(`UPDATE page_kits SET status='planning', error=NULL, pages='[]' WHERE id=$1`, [k.id]);
    await enqueueKit("page_kit_plan", k.id);
    return json({ kits: await kitsFor(u) });
  }
  const idx = Number(b.idx);
  const p = k.pages?.[idx];
  if (!p) return fail("Page not found", 404);
  if (b.action === "admin_accepted") {
    if (u.role !== "admin") return fail("Only the admin can do this", 403);
    await setPage(k.id, idx, { admin_accepted_at: new Date().toISOString() });
    await syncProfiles(true).catch(() => []);
  }
  if (b.action === "logo") {
    await setPage(k.id, idx, { logo_state: "pending" });
    await enqueueKit("page_kit_logo", k.id, { idx });
  }
  if (b.steps && typeof b.steps === "object") {
    const steps = { ...(p.steps || {}) };
    for (const [key, v] of Object.entries(b.steps)) if ((STEPS as readonly string[]).includes(key)) steps[key] = !!v;
    // Ticking "add the admin" sends an invitation alert to the admin; unticking takes it back.
    const invite = "admin" in b.steps
      ? (steps.admin ? (p.admin_invited_at ? {} : { admin_invited_at: new Date().toISOString(), admin_accepted_at: null }) : { admin_invited_at: null, admin_accepted_at: null })
      : {};
    await setPage(k.id, idx, { steps, ...invite });
  }
  if (typeof b.fb_url === "string") {
    const url = b.fb_url.trim();
    if (url && !/^https?:\/\/(www\.|m\.|web\.)?facebook\.com\//i.test(url)) return fail("Paste the link of the page on facebook.com");
    await setPage(k.id, idx, { fb_url: url || null, steps: { ...(p.steps || {}), link: !!url } });
    // Saved with a link: the page joins the agent's pages (Dashboard), ready for the Autopilot and the To post page.
    if (url && b.publish) {
      const mine = await one<{ id: string; created_by: string }>(`SELECT id, created_by FROM fb_pages WHERE lower(name) = lower($1)`, [p.name]);
      if (mine && mine.created_by !== k.owner_id && u.role !== "admin") return fail("A page with this name already exists in the platform");
      const row = mine
        ? await one<{ id: string }>(`UPDATE fb_pages SET url=$2, market=$3, admin_profile=COALESCE($4, admin_profile) WHERE id=$1 RETURNING id`, [mine.id, url, k.market, p.admin_name || null])
        : await one<{ id: string }>(`INSERT INTO fb_pages(name, market, url, created_by, admin_profile) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [p.name, k.market, url, k.owner_id, p.admin_name || null]);
      await setPage(k.id, idx, { fb_page_id: row!.id, published_at: new Date().toISOString() });
    }
  }
  // Once the page is saved, its invitation state lives on the page too (the admin alert reads it there).
  const now = (await one<any>(`SELECT pages->$2::int AS p FROM page_kits WHERE id=$1`, [k.id, idx]))?.p;
  if (now?.fb_page_id) await q(`UPDATE fb_pages SET admin_invited_at=$2, admin_accepted_at=$3 WHERE id::text=$1 AND token IS NULL`, [now.fb_page_id, now.admin_invited_at || null, now.admin_accepted_at || null]);
  return json({ kits: await kitsFor(u) });
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const { u, k } = await load(req, ctx);
  await q(`DELETE FROM page_kits WHERE id=$1`, [k.id]);
  await rm(abs(`pagekits/${k.id}`), { recursive: true, force: true }).catch(() => {});
  return json({ kits: await kitsFor(u) });
});
