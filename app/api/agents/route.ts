import { one, q } from "@/lib/db";
import { fail, json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { hashPassword } from "@/lib/passwords";
import { assignSite } from "@/lib/wpSites";
import { getIntegrations } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const sites = (await getIntegrations()).wpSites;
  const rows = await q<any>(`SELECT id, username, name, role, active, last_login_at, created_at FROM users ORDER BY created_at`);
  return json(rows.map((a) => ({ ...a, site_id: null, sites: sites.filter((w) => w.ownerId === a.id).map((w) => w.name), own_sites: sites.filter((w) => w.ownerId === a.id && !w.assigned).map((w) => w.name) })));
});

export const POST = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const b = await req.json();
  const username = String(b.username || "").trim().toLowerCase();
  const password = String(b.password || "");
  if (!/^[a-z0-9._-]{3,32}$/.test(username) || username === "admin") return fail("Username: 3-32 letters, digits, . _ - (not 'admin')");
  if (password.length < 8) return fail("Password: at least 8 characters");
  if (await one(`SELECT 1 FROM users WHERE username=$1`, [username])) return fail("This username already exists");
  const row = await one<{ id: string }>(
    `INSERT INTO users(username, name, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id, username, name, role, active, created_at`,
    [username, String(b.name || "").slice(0, 80), await hashPassword(password), b.role === "admin" ? "admin" : "agent"],
  );
  if (b.siteId) await assignSite(row!.id, String(b.siteId));
  return json(row, 201);
});
