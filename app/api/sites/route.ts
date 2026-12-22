import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { getIntegrations } from "@/lib/settings";
import { addSite, canManageSite, histatsLink, usableSites } from "@/lib/wpSites";
import { q } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  const s = await getIntegrations();
  const names = u.role === "admin" ? new Map((await q<{ id: string; username: string }>(`SELECT id, username FROM users`)).map((x) => [x.id, x.username])) : new Map();
  return json(
    usableSites(u, s.wpSites).map((w) => ({
      owner: w.ownerId && w.ownerId !== "admin" ? names.get(w.ownerId) || null : null, ownerId: u.role === "admin" ? w.ownerId || "admin" : undefined, assigned: !!w.assigned,
      id: w.id, name: w.name, url: w.url, markets: w.markets, category: w.category, status: w.status, imageInContent: w.imageInContent,
      mode: w.mode, lastSeen: w.lastSeen || null, homeUrl: w.homeUrl || null, mine: canManageSite(u, w),
      histats: w.histats || "", histatsUrl: histatsLink(w.histats),
    })),
  );
});

export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const id = await addSite(u, await req.json());
  return json({ id }, 201);
});
