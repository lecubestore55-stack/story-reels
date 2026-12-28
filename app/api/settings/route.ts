import { currentUser, requireAdmin } from "@/lib/currentUser";
import { json, route } from "@/lib/http";
import { getIntegrationsPublic, saveIntegrations } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  return json(await getIntegrationsPublic());
});

export const PUT = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const body = await req.json();
  // "sound" is saved only by its own panel (/api/settings/sound): the page's copy may be old and would erase uploaded music.
  const allowed = ["kieApiKey", "yirApiKey", "brainBaseUrl", "brainModel", "image", "video", "publicBaseUrl", "brainFallbackModels", "prices", "brainProvider", "falBrainModel", "voices", "defaultVoice", "ttsProvider", "kieTtsModel", "voiceSpeed", "wpSites", "captionsDefault", "metaAppId", "metaAppSecret", "metaGraphVersion", "metaConfigId", "fbMode", "pageAdmin", "pageAdmins", "autopilot", "downloadCookies"];
  const input = Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k)));
  await saveIntegrations(input as any);
  return json(await getIntegrationsPublic());
});
