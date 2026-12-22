import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { addPage, listPages } from "@/lib/remake/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => json(await listPages(await currentUser(req))));
export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  await addPage(u, await req.json());
  return json(await listPages(), 201);
});
