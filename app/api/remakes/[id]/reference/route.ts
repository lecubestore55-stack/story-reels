import path from "node:path";
import { fail, json, route } from "@/lib/http";
import { saveBuffer } from "@/lib/storage";
import { getRemake, setRemake } from "@/lib/remake/store";
import { canSee, currentUser } from "@/lib/currentUser";

export const runtime = "nodejs";

// Use your own reference image (e.g. made in ChatGPT) instead of generating one.
export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const u = await currentUser(req);
  const r = await getRemake(id);
  if (!canSee(u, r.owner_id)) return fail("Not found", 404);
  const form = await req.formData();
  const img = form.get("image");
  if (!(img instanceof File) || img.size === 0) return fail("Choose an image");
  const ext = (path.extname(img.name) || ".png").toLowerCase();
  if (![".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return fail("Upload a PNG, JPG or WEBP image");
  const rel = await saveBuffer(`remakes/${id}/reference_upload_${r.image_attempt + 1}${ext}`, Buffer.from(await img.arrayBuffer()));
  await setRemake(id, { reference_path: rel, image_attempt: r.image_attempt + 1, status: "image_ready", error: null });
  return json({ ok: true });
});
