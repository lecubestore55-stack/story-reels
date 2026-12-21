import { currentUser, requireAdmin } from "@/lib/currentUser";
import { fail, json, route } from "@/lib/http";
import { getIntegrations } from "@/lib/settings";
import { kieTest } from "@/lib/ai/kie";
import { yirBalance } from "@/lib/ai/yir";
import { brainTest } from "@/lib/remake/brain";
import { wpTest } from "@/lib/wordpress";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req: Request) => {
  requireAdmin(await currentUser(req));
  const { target, siteId } = await req.json();
  const s = await getIntegrations();
  try {
    if (target === "kie") return json({ ok: true, result: await kieTest(s.kieApiKey) });
    if (target === "yir") return json({ ok: true, result: await yirBalance(s.yirApiKey) });
    if (target === "brain") return json({ ok: true, result: await brainTest(s) });
    if (target === "wp") {
      const site = s.wpSites.find((w) => w.id === siteId);
      if (!site) return json({ ok: false, error: "Save the site first" });
      return json({ ok: true, result: await wpTest(site) });
    }
  } catch (e: any) {
    return json({ ok: false, error: e?.message || String(e) });
  }
  return fail("Unknown test");
});
