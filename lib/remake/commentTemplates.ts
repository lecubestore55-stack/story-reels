// Comment templates (Settings → Comment templates): the text of the first comment (ingredients) and of the
// recipe-link comment, with {placeholders}. **text** is written in bold letters (like the built-in comments).
import { one, q } from "@/lib/db";

export type TplKind = "ingredients" | "link";
export interface CommentTemplate { id: string; name: string; kind: TplKind; market: string; text: string; isDefault: boolean }

export const BUILTIN: Record<TplKind, string> = {
  ingredients: "**{ingredients_title}** :\n{ingredients}",
  link: "**{tease}** 🤫\n\n**{full}** : ⬇️\n\n{link}\n\n🚨**{like}**",
};
export const PLACEHOLDERS: Record<TplKind, string[]> = {
  ingredients: ["{ingredients_title}", "{ingredients}", "{dish}", "{tease}"],
  link: ["{tease}", "{full}", "{link}", "{like}", "{dish}", "{ingredients}"],
};

const KEY = "comment_templates";
export async function listTemplates(): Promise<CommentTemplate[]> {
  const row = await one<{ value: any }>(`SELECT value FROM app_settings WHERE key=$1`, [KEY]).catch(() => null);
  return Array.isArray(row?.value) ? row!.value : [];
}
export async function saveTemplates(list: CommentTemplate[]) {
  await q(`INSERT INTO app_settings(key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [KEY, JSON.stringify(list)]);
}
export function cleanTemplate(t: any): CommentTemplate {
  const kind: TplKind = t?.kind === "ingredients" ? "ingredients" : "link";
  const text = String(t?.text || "").replace(/\r/g, "").slice(0, 4000);
  if (!text.trim()) throw Object.assign(new Error("Write the comment text"), { status: 400 });
  if (kind === "link" && !text.includes("{link}")) throw Object.assign(new Error("A link comment needs {link} where the recipe link goes"), { status: 400 });
  return {
    id: String(t?.id || Math.random().toString(36).slice(2, 10)), name: String(t?.name || "").trim().slice(0, 60) || (kind === "link" ? "Link comment" : "Ingredients comment"),
    kind, market: String(t?.market || "all").slice(0, 8), text, isDefault: !!t?.isDefault,
  };
}

/** The template text for this post: the chosen one, else the default one of the country, else "all", else the built-in. */
export async function templateText(kind: TplKind, market: string, id?: string | null) {
  const list = (await listTemplates()).filter((t) => t.kind === kind);
  const t = (id && list.find((x) => x.id === id)) || list.find((x) => x.isDefault && x.market === market) || list.find((x) => x.isDefault && x.market === "all");
  return t?.text || BUILTIN[kind];
}
