import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { abs } from "@/lib/storage";
import { checkPublic } from "@/lib/publicFiles";

export const runtime = "nodejs";

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".mp4": "video/mp4" };

// Signed, expiring link (lib/publicFiles.ts). Only files under remakes/ can be shared this way.
export async function GET(_req: Request, { params }: { params: Promise<{ exp: string; sig: string; path: string[] }> }) {
  const p = await params;
  const rel = p.path.map(decodeURIComponent).join("/");
  if (!rel.startsWith("remakes/") || !checkPublic(rel, Number(p.exp), p.sig)) return new Response("Forbidden", { status: 403 });
  let file: string;
  try { file = abs(rel); } catch { return new Response("Not found", { status: 404 }); }
  if (!(await stat(file).catch(() => null))?.isFile()) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(await readFile(file)), {
    headers: { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "private, max-age=600" },
  });
}
