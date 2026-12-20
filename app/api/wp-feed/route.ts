import { NextResponse } from "next/server";
import { feedFor, siteFromKey } from "@/lib/wpFeed";
import { touchSite } from "@/lib/wpSites";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Called by the Story Reels Connector plugin on the WordPress site: ?site=<id>&key=<site key>
export async function GET(req: Request) {
  const u = new URL(req.url);
  const auth = await siteFromKey(u.searchParams.get("site") || "", req.headers.get("x-sr-key") || u.searchParams.get("key") || "");
  if (!auth) return NextResponse.json({ error: "Wrong site id or key" }, { status: 401 });
  await touchSite(auth.site.id, u.searchParams.get("url") || undefined).catch(() => {});
  if (!auth.baseUrl) return NextResponse.json({ error: "Set the public app URL on the platform's Settings page" }, { status: 500 });
  return NextResponse.json({ items: await feedFor(auth.site, auth.baseUrl), site: auth.site.name });
}
