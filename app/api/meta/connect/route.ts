import { NextResponse } from "next/server";
import { route } from "@/lib/http";
import { currentUser, requireAdmin } from "@/lib/currentUser";
import { oauthUrl } from "@/lib/meta";
import { makeState, redirectUri } from "@/lib/metaState";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Opens the Facebook window where the admin picks the pages to connect.
export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  return NextResponse.redirect(await oauthUrl(await redirectUri(req), makeState()));
});
