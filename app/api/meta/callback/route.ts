import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { tokenFromCode } from "@/lib/meta";
import { importPages } from "@/lib/remake/fbAuto";
import { checkState, publicOrigin, redirectUri } from "@/lib/metaState";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Facebook sends the admin back here with a code: save the pages and their tokens.
export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const u = new URL(req.url);
  const origin = await publicOrigin(req);
  const back = (qs: Record<string, string>) => NextResponse.redirect(`${origin}/dashboard?${new URLSearchParams(qs)}`);
  if (u.searchParams.get("error")) return back({ fb_error: u.searchParams.get("error_description") || "Facebook login was cancelled" });
  if (!checkState(u.searchParams.get("state"))) return back({ fb_error: "The Facebook login expired. Try again." });
  try {
    const token = await tokenFromCode(u.searchParams.get("code") || "", await redirectUri(req));
    const r = await importPages(token, true);
    return back({ fb_ok: r.pages.join(", ") });
  } catch (e: any) {
    return back({ fb_error: e.message });
  }
});
