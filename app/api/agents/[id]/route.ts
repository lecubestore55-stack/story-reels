import { q } from "@/lib/db";
import { fail, isUuid, json, route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { hashPassword } from "@/lib/passwords";
import { assignSite } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Change name, role, active, or set a new password.
export const PATCH = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  requireAdmin(await currentUser(req));
  const { id } = await params;
  if (!isUuid(id)) return fail("Not found", 404);
  const b = await req.json();
  if (typeof b.name === "string") await q(`UPDATE users SET name=$2 WHERE id=$1`, [id, b.name.slice(0, 80)]);
  if (typeof b.active === "boolean") await q(`UPDATE users SET active=$2 WHERE id=$1`, [id, b.active]);
  if (b.role === "admin" || b.role === "agent") await q(`UPDATE users SET role=$2 WHERE id=$1`, [id, b.role]);
  if ("siteId" in b) await assignSite(id, b.siteId ? String(b.siteId) : null);
  if (typeof b.password === "string") {
    if (b.password.length < 8) return fail("Password: at least 8 characters");
    await q(`UPDATE users SET password_hash=$2 WHERE id=$1`, [id, await hashPassword(b.password)]);
  }
  return json({ ok: true });
});
