import { one } from "./db";
import { readSession, SESSION_COOKIE, type Session } from "./auth";

export interface CurrentUser extends Session { username: string; name: string }

function cookieValue(req: Request, name: string): string {
  const raw = req.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return "";
}

/** Who is calling this route. Agents are re-checked in the database (a deactivated agent is refused). */
export async function currentUser(req: Request): Promise<CurrentUser> {
  const s = await readSession(cookieValue(req, SESSION_COOKIE));
  if (!s) throw Object.assign(new Error("Not logged in"), { status: 401 });
  if (s.role === "admin" && s.uid === "admin") return { ...s, username: "admin", name: "Admin" };
  const u = await one(`SELECT id, username, name, role, active FROM users WHERE id=$1`, [s.uid]);
  if (!u || !u.active) throw Object.assign(new Error("Your account is disabled"), { status: 401 });
  return { uid: u.id, role: u.role, username: u.username, name: u.name || u.username };
}

export function requireAdmin(u: CurrentUser) {
  if (u.role !== "admin") throw Object.assign(new Error("Only the admin can do this"), { status: 403 });
}

/** Agents only see their own remakes; the admin sees all of them. */
export function canSee(u: CurrentUser, ownerId: string) {
  return u.role === "admin" || ownerId === u.uid;
}
