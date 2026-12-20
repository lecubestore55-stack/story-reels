import { isUuid, json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { listPages, removePage } from "@/lib/remake/posts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  if (!isUuid(id)) throw Object.assign(new Error("Not found"), { status: 404 });
  await removePage(await currentUser(req), id);
  return json(await listPages());
});
