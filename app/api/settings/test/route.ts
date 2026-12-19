import { fail, json, route } from "@/lib/http";
import { getIntegrations } from "@/lib/settings";
import { kieTest } from "@/lib/ai/kie";
import { yirBalance } from "@/lib/ai/yir";
import { brainTest } from "@/lib/remake/brain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = route(async (req: Request) => {
  const { target } = await req.json();
  const s = await getIntegrations();
  try {
    if (target === "kie") return json({ ok: true, result: await kieTest(s.kieApiKey) });
    if (target === "yir") return json({ ok: true, result: await yirBalance(s.yirApiKey) });
    if (target === "brain") return json({ ok: true, result: await brainTest(s) });
  } catch (e: any) {
    return json({ ok: false, error: e?.message || String(e) });
  }
  return fail("Unknown test");
});
