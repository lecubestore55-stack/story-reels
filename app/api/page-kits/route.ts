import { viewsProfile } from "@/lib/remake/fbAuto";
import { one } from "@/lib/db";
import { fail, json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { getIntegrations } from "@/lib/settings";
import { isMarket } from "@/lib/remake/markets";
import { enqueueKit, kitsFor } from "@/lib/remake/pageKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  return json({ kits: await kitsFor(u), pageAdmin: (await getIntegrations()).pageAdmin, pageAdmins: (await getIntegrations()).pageAdmins, viewsProfile: await viewsProfile(), role: u.role });
});

export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const b = await req.json();
  const profile = String(b.profile_name || "").trim().slice(0, 80);
  if (!profile) return fail("Write the name of the Facebook profile you use");
  if (!isMarket(b.market)) return fail("Choose the country");
  const count = Math.min(3, Math.max(1, Number(b.count) || 3));
  const k = await one<{ id: string }>(`INSERT INTO page_kits(owner_id, profile_name, market, niche, count) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [u.uid, profile, b.market, String(b.niche || "").trim().slice(0, 120), count]);
  await enqueueKit("page_kit_plan", k!.id);
  return json({ id: k!.id }, 201);
});
