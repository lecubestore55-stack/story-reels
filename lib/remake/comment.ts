// Facebook description + first comment built in code (bold Unicode is never left to the model).
import { market as marketDef } from "./markets";

export function bold(s: string): string {
  return [...s].map((c) => {
    const n = c.charCodeAt(0);
    if (c >= "A" && c <= "Z") return String.fromCodePoint(0x1d5d4 + n - 65);
    if (c >= "a" && c <= "z") return String.fromCodePoint(0x1d5ee + n - 97);
    if (c >= "0" && c <= "9") return String.fromCodePoint(0x1d7ec + n - 48);
    return c;
  }).join("");
}

/** Bold letters with accents don't exist: Polish bold lines are written without accents. */
export const stripAccents = (s: string, code = "") => {
  let t = s;
  if (code === "de") t = t.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/ß/g, "ss");
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L").replace(/đ/g, "d").normalize("NFC");
};
/** Bold for Latin-script languages; other scripts (Hebrew…) have no bold letters and stay as they are. */
const boldLine = (s: string, code: string) => bold(stripAccents(s, code));

export function firstComment(market: string, tease: string, articleUrl?: string): string {
  const L = marketDef(market);
  const link = articleUrl ? `https://m.facebook.com/l.php?u=${articleUrl}` : "https://m.facebook.com/l.php?u=<ARTICLE-URL>";
  return `${boldLine(tease, L.code)} 🤫\n\n${boldLine(L.full, L.code)} : ⬇️\n\n${link}\n\n🚨${boldLine(L.like, L.code)}`;
}

export function description(f: { title: string; body: string; ingredients: string[]; cta: string; hashtags: string[] }, market: string): string {
  const label = marketDef(market).ingredients;
  const tags = f.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  return `${f.title}\n\n${f.body}\n\n${label ? `${label}\n` : ""}${f.ingredients.map((i) => `- ${i}`).join("\n")}\n\n${f.cta}\n\n${tags}`;
}

/** Strip emoji from model text (the reel description must have none). */
export const noEmoji = (s: string) => s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2B00}-\u{2BFF}]/gu, "").replace(/[ \t]{2,}/g, " ").trim();

export function captionDescription(c: { description: string; cta: string; hashtags: string[]; custom_description?: string | null }): string {
  // Edited by hand before posting: used as it is (by hand and by the Meta app).
  if (c.custom_description?.trim()) return c.custom_description.trim();
  const tags = c.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/\s+/g, "")).join(" ");
  return [noEmoji(c.description), noEmoji(c.cta), tags].filter(Boolean).join("\n\n");
}

type CaptionParts = { comment_tease: string; ingredients_title: string; ingredient_groups: { title: string; items: string[] }[] };

/** Fills a comment template: {placeholders}, then **text** in bold letters. */
export function renderTemplate(tpl: string, market: string, vars: Record<string, string>) {
  const L = marketDef(market);
  const filled = tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return filled.replace(/\*\*([^*\n]+)\*\*/g, (_, x) => boldLine(x, L.code)).trim();
}
const ingredientsText = (c: CaptionParts) => c.ingredient_groups.map((g) => [g.title ? `${g.title}:` : "", ...g.items.map((i) => `- ${i}`)].filter(Boolean).join("\n")).join("\n\n");
const varsOf = (market: string, c: CaptionParts & { dish?: string }, articleUrl?: string) => {
  const L = marketDef(market);
  return {
    tease: c.comment_tease, full: L.full, like: L.like, ingredients_title: c.ingredients_title, ingredients: ingredientsText(c), dish: (c as any).dish || "",
    link: articleUrl ? `https://m.facebook.com/l.php?u=${articleUrl}` : "https://m.facebook.com/l.php?u=<ARTICLE-URL>",
  };
};

/** First comment, posted right away: only the ingredients (plain text so accents and fractions stay readable). */
export function captionComment(market: string, c: CaptionParts, tpl?: string | null): string {
  if (tpl) return renderTemplate(tpl, market, varsOf(market, c));
  const L = marketDef(market);
  const groups = c.ingredient_groups.map((g) => [g.title ? `${g.title}:` : "", ...g.items.map((i) => `- ${i}`)].filter(Boolean).join("\n")).join("\n\n");
  return `${boldLine(c.ingredients_title, L.code)} :\n${groups}`;
}

/** Link comment, posted later once the reel takes off (5K-10K views): bold tease, full recipe line, link, like line. */
export function captionLinkComment(market: string, c: CaptionParts, articleUrl?: string, tpl?: string | null): string {
  if (tpl) return renderTemplate(tpl, market, varsOf(market, c, articleUrl));
  const L = marketDef(market);
  const link = articleUrl ? `https://m.facebook.com/l.php?u=${articleUrl}` : "https://m.facebook.com/l.php?u=<ARTICLE-URL>";
  return `${boldLine(c.comment_tease, L.code)} 🤫\n\n${boldLine(L.full, L.code)} : ⬇️\n\n${link}\n\n🚨${boldLine(L.like, L.code)}`;
}
