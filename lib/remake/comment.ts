// Facebook description + first comment built in code (bold Unicode is never left to the model).
import type { Market } from "./skill";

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
export const stripAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L");

const LINES: Record<Market, { full: string; like: string }> = {
  us: { full: "Secret + Full Recipe", like: "Please Like This Comment So Other People Can Find The Recipe Easily!" },
  pl: { full: "Sekret + Pelny Przepis", like: "Polub ten komentarz, zeby inni latwo znalezli przepis!" },
};

export function firstComment(market: Market, tease: string, articleUrl?: string): string {
  const L = LINES[market];
  const link = articleUrl ? `https://m.facebook.com/l.php?u=${articleUrl}` : "https://m.facebook.com/l.php?u=<ARTICLE-URL>";
  return `${bold(stripAccents(tease))} 🤫\n\n${bold(L.full)} : ⬇️\n\n${link}\n\n🚨${bold(L.like)}`;
}

export function description(f: { title: string; body: string; ingredients: string[]; cta: string; hashtags: string[] }, market: Market): string {
  const label = market === "pl" ? "Główne składniki:" : "Main ingredients:";
  const tags = f.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
  return `${f.title}\n\n${f.body}\n\n${label}\n${f.ingredients.map((i) => `- ${i}`).join("\n")}\n\n${f.cta}\n\n${tags}`;
}
