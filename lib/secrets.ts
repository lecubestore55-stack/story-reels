import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// API keys saved on the Settings page are encrypted with a key derived from SESSION_SECRET.
// Changing SESSION_SECRET makes saved keys unreadable: enter them again on the Settings page.
const key = () => createHash("sha256").update(`sr-settings:${process.env.SESSION_SECRET || "change-me"}`).digest();

export function encrypt(plain: string): string {
  if (!plain) return "";
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

export function decrypt(stored: string | undefined | null): string {
  if (!stored) return "";
  if (!stored.startsWith("v1:")) return stored;
  try {
    const [, iv, tag, data] = stored.split(":");
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export const mask = (k: string) => (k ? `${k.slice(0, 4)}…${k.slice(-4)}` : "");
