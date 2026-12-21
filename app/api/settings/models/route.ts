import { currentUser, requireAdmin } from "@/lib/currentUser";
import { json, route } from "@/lib/http";
import { getIntegrations } from "@/lib/settings";
import { yirModelParams, yirModels } from "@/lib/ai/yir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// yir.ai model list (or one model's parameters) so the Settings page shows exact ids and fields.
export const GET = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const s = await getIntegrations();
  const model = new URL(req.url).searchParams.get("model");
  try {
    if (model) return json({ ok: true, params: await yirModelParams(s.yirApiKey, model) });
    return json({ ok: true, models: await yirModels(s.yirApiKey) });
  } catch (e: any) {
    return json({ ok: false, error: e?.message || String(e) });
  }
});
