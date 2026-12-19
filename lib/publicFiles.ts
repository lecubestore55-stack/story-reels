import { createHmac } from "node:crypto";

// Short-lived public links to stored files, so kie.ai / yir.ai can download the reference image.
// The dashboard's /api/files route needs the login cookie; providers can't send it.
const sign = (rel: string, exp: number) =>
  createHmac("sha256", `sr-pub:${process.env.SESSION_SECRET || "change-me"}`).update(`${rel}|${exp}`).digest("base64url");

export function publicFileUrl(baseUrl: string, rel: string, ttlSeconds = 6 * 3600): string {
  if (!baseUrl) throw new Error("Set the public app URL on the Settings page (e.g. https://reels.yourdomain.com) so providers can download the reference image.");
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `${baseUrl}/api/pub/${exp}/${sign(rel, exp)}/${rel.split("/").map(encodeURIComponent).join("/")}`;
}

export function checkPublic(rel: string, exp: number, sig: string): boolean {
  return exp > Date.now() / 1000 && sign(rel, exp) === sig;
}
