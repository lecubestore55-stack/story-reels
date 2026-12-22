import { json, route } from "@/lib/http";
import { currentUser } from "@/lib/currentUser";
import { avatarUrl, removeAvatar, saveAvatar } from "@/lib/avatar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The account's own picture: POST a file (form field "file"), DELETE to remove it.
export const POST = route(async (req: Request) => {
  const u = await currentUser(req);
  const f = (await req.formData()).get("file");
  if (!f || typeof f === "string") throw Object.assign(new Error("Choose a picture"), { status: 400 });
  await saveAvatar(u.uid, Buffer.from(await f.arrayBuffer()));
  return json({ avatar: await avatarUrl(u.uid) });
});

export const DELETE = route(async (req: Request) => {
  const u = await currentUser(req);
  await removeAvatar(u.uid);
  return json({ avatar: null });
});
