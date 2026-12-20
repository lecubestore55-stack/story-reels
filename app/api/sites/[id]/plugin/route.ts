import { fail, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { getIntegrations } from "@/lib/settings";
import { canManageSite, pluginZip } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The plugin for one site, already connected (contains the site key: only its owner can download it).
export const GET = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await currentUser(req);
  const s = await getIntegrations();
  const { id } = await params;
  const site = s.wpSites.find((w) => w.id === id);
  if (!site || !canManageSite(u, site)) return fail("Site not found", 404);
  const platformUrl = s.publicBaseUrl || new URL(req.url).origin;
  const zip = await pluginZip(site, platformUrl);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="story-reels-connector-${site.id}.zip"`,
      "Cache-Control": "no-store",
    },
  });
});
