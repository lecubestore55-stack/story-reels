import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { toPostAlerts } from "@/lib/remake/toPost";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => json(await toPostAlerts(await currentUser(req))));
