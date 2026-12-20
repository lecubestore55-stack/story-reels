import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { siteFromKey } from "@/lib/wpFeed";
import { getRemake, setRemake } from "@/lib/remake/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The plugin reports back: post created/updated (id, link, status) or an error.
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const auth = await siteFromKey(String(b.site || ""), req.headers.get("x-sr-key") || String(b.key || ""));
  if (!auth) return NextResponse.json({ error: "Wrong site id or key" }, { status: 401 });
  const row = await one(`SELECT id FROM remakes WHERE id::text = $1 AND wp->>'siteId' = $2`, [String(b.remake_id || ""), auth.site.id]);
  if (!row) return NextResponse.json({ error: "Unknown remake" }, { status: 404 });
  const r = await getRemake(row.id);
  if (b.error) {
    await setRemake(r.id, { wp: { ...r.wp!, state: "error", error: String(b.error).slice(0, 500) }, error: `wordpress: ${String(b.error).slice(0, 300)}` });
    return NextResponse.json({ ok: true });
  }
  const link = String(b.link || "");
  await setRemake(r.id, {
    wp: {
      ...r.wp!, state: "done", error: undefined,
      postId: Number(b.post_id) || r.wp?.postId || null,
      link: link || r.wp?.link || null,
      status: String(b.status || r.wp?.status || ""),
      mediaId: Number(b.media_id) || r.wp?.mediaId || null,
      mediaPath: b.image_path ?? r.wp?.mediaPath ?? null,
      at: new Date().toISOString(),
    },
    ...(r.plan && link ? { plan: { ...r.plan, article_url: link } } : {}),
    error: null,
  });
  return NextResponse.json({ ok: true });
}
