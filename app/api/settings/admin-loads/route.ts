import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { adminLoadDetails } from "@/lib/remake/pageKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const u = await currentUser(req);
  if (u.role !== "admin") throw Object.assign(new Error("Not allowed"), { status: 403 });
  return json({ loads: await adminLoadDetails() });
});
