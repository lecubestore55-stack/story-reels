import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readSession } from "./lib/auth";

const PUBLIC = (p: string) => p.startsWith("/flags/") || p === "/icon.svg" || p === "/apple-icon.png" || p === "/login" || p === "/api/login" || p === "/api/health" || p.startsWith("/api/pub/") || p.startsWith("/api/wp-feed");
// What an agent may open: Muse remakes only (plus its files and own account info).
const AGENT_OK = (p: string) =>
  p === "/remakes" || p.startsWith("/remakes/") || p.startsWith("/api/remakes") || p.startsWith("/api/files/") ||
  p === "/campaigns" || p.startsWith("/campaigns/") || p.startsWith("/api/campaigns") ||
  p === "/sites" || p.startsWith("/api/sites") ||
  p === "/to-post" || p.startsWith("/api/to-post") ||
  p === "/usage" || p === "/api/usage/summary" ||
  p === "/dashboard" || p === "/fb-pages" || p.startsWith("/api/dashboard") || p.startsWith("/api/pages") ||
  p === "/guide" || p.startsWith("/videos/") || p === "/pages-kit" || p.startsWith("/api/page-kits") || p === "/api/me" || p === "/api/me/avatar" || p === "/api/logout";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC(pathname)) return NextResponse.next();

  const s = await readSession(req.cookies.get(SESSION_COOKIE)?.value || "");
  if (s && (s.role === "admin" || AGENT_OK(pathname))) return NextResponse.next();

  if (s && s.role === "agent") {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not allowed for agents" }, { status: 403 });
    const url = req.nextUrl.clone();
    url.pathname = "/remakes";
    return NextResponse.redirect(url);
  }
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
