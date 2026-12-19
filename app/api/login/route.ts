import { NextResponse } from "next/server";
import { SESSION_COOKIE, makeSession, safeEqual } from "@/lib/auth";
import { one, q } from "@/lib/db";
import { ensureSchema } from "@/lib/schema";
import { checkPassword } from "@/lib/passwords";

export const runtime = "nodejs";

const slow = () => new Promise((r) => setTimeout(r, 800)); // slows down guessing

// Admin: leave the username empty (or "admin") and use ADMIN_PASSWORD. Agents: their username + password.
export async function POST(req: Request) {
  const { username, password } = await req.json().catch(() => ({}));
  const user = String(username || "").trim().toLowerCase();
  const pw = String(password || "");
  let token: string | null = null;
  let home = "/";

  if (!user || user === "admin") {
    const expected = process.env.ADMIN_PASSWORD || "";
    if (!expected) return NextResponse.json({ error: "ADMIN_PASSWORD is not set on the server" }, { status: 500 });
    if (safeEqual(pw, expected)) token = await makeSession("admin", "admin");
  } else {
    await ensureSchema();
    const u = await one(`SELECT id, role, active, password_hash FROM users WHERE username=$1`, [user]);
    if (u?.active && (await checkPassword(pw, u.password_hash))) {
      token = await makeSession(u.id, u.role === "admin" ? "admin" : "agent");
      await q(`UPDATE users SET last_login_at=now() WHERE id=$1`, [u.id]);
      home = u.role === "admin" ? "/" : "/remakes";
    }
  }
  if (!token) {
    await slow();
    return NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true, home });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/", maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
