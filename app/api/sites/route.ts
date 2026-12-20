import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { getIntegrations } from "@/lib/settings";
import { addSite, canManageSite, canUseSite } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  const s = await getIntegrations();
  return json(
    s.wpSites.filter((w) => canUseSite(u, w)).map((w) => ({
      id: w.id, name: w.name, url: w.url, markets: w.markets, category: w.category, status: w.status, imageInContent: w.imageInContent,
      mode: w.mode, lastSeen: w.lastSeen || null, homeUrl: w.homeUrl || null, mine: canManageSite(u, w),
    })),
  );
});

export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const id = await addSite(u, await req.json());
  return json({ id }, 201);
});
