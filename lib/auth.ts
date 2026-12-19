// Sessions: a signed cookie "v2.<userId>.<role>.<expires>.<signature>" (HMAC with SESSION_SECRET).
// The admin logs in with ADMIN_PASSWORD (user id "admin"); agents log in with their own username.
// Uses Web Crypto so it runs in the Edge middleware and in Node route handlers.

export const SESSION_COOKIE = "sr_session";
export type Role = "admin" | "agent";
export interface Session { uid: string; role: Role }

async function hmac(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const secret = () => process.env.SESSION_SECRET || "change-me";

/** Old single-admin cookie (still accepted so the admin stays logged in after the update). */
export async function sessionToken(): Promise<string> {
  return hmac(`admin:${process.env.ADMIN_PASSWORD || ""}`, secret());
}

export async function makeSession(uid: string, role: Role, days = 30): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + days * 86400;
  // The admin token also depends on ADMIN_PASSWORD, so changing it logs the admin out everywhere.
  const extra = role === "admin" ? `:${process.env.ADMIN_PASSWORD || ""}` : "";
  return `v2.${uid}.${role}.${exp}.${await hmac(`${uid}.${role}.${exp}${extra}`, secret())}`;
}

export async function readSession(cookie: string): Promise<Session | null> {
  if (!cookie) return null;
  if (!cookie.startsWith("v2.")) {
    return process.env.ADMIN_PASSWORD && safeEqual(cookie, await sessionToken()) ? { uid: "admin", role: "admin" } : null;
  }
  const [, uid, role, exp, sig] = cookie.split(".");
  if (!uid || (role !== "admin" && role !== "agent") || !(Number(exp) > Date.now() / 1000)) return null;
  const extra = role === "admin" ? `:${process.env.ADMIN_PASSWORD || ""}` : "";
  if (role === "admin" && !process.env.ADMIN_PASSWORD) return null;
  return safeEqual(sig || "", await hmac(`${uid}.${role}.${exp}${extra}`, secret())) ? { uid, role } : null;
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
