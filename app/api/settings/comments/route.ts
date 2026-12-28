// Comment templates: list, add or change, delete (admin, Settings page).
import { fail, json, route } from "@/lib/http";
import { BUILTIN, PLACEHOLDERS, cleanTemplate, listTemplates, saveTemplates } from "@/lib/remake/commentTemplates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(async () => json({ templates: await listTemplates(), builtin: BUILTIN, placeholders: PLACEHOLDERS }));

// { template } adds or changes one (same id = change). A default one makes the others of its kind and country not default.
export const POST = route(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const t = cleanTemplate(b.template);
  let list = (await listTemplates()).filter((x) => x.id !== t.id);
  if (t.isDefault) list = list.map((x) => (x.kind === t.kind && x.market === t.market ? { ...x, isDefault: false } : x));
  list.push(t);
  await saveTemplates(list);
  return json({ templates: list });
});

export const DELETE = route(async (req: Request) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return fail("Which template?");
  const list = (await listTemplates()).filter((x) => x.id !== id);
  await saveTemplates(list);
  return json({ templates: list });
});
