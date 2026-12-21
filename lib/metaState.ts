// Signed "state" for the Facebook login dialog, and the URL Facebook sends the person back to.
import { createHmac, timingSafeEqual } from "node:crypto";
import { getIntegrations } from "./settings";

const secret = () => process.env.SESSION_SECRET || "dev-secret";
export function makeState() {
  const t = String(Date.now());
  return `${t}.${createHmac("sha256", secret()).update(`meta:${t}`).digest("hex").slice(0, 32)}`;
}
export function checkState(s: string | null) {
  const [t, sig] = (s || "").split(".");
  if (!t || !sig || Date.now() - Number(t) > 30 * 60_000) return false;
  const good = createHmac("sha256", secret()).update(`meta:${t}`).digest("hex").slice(0, 32);
  return sig.length === good.length && timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
/** The public address of the app (Settings → Public app URL, or the address it was opened at). */
export async function publicOrigin(req: Request) {
  const s = await getIntegrations();
  if (s.publicBaseUrl) return s.publicBaseUrl;
  const h = req.headers;
  const host = h.get("x-forwarded-host") || h.get("host");
  return host ? `${h.get("x-forwarded-proto") || "https"}://${host}` : new URL(req.url).origin;
}
export const redirectUri = async (req: Request) => `${await publicOrigin(req)}/api/meta/callback`;
