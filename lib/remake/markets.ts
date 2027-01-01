// Countries the remakes can target. Add a market here: label, language, voice speed, CTA and the
// two fixed lines of the first comment. Bold lines are written without accents (bold letters with
// accents don't exist); "de" turns ä/ö/ü/ß into ae/oe/ue/ss instead of dropping them.
export interface MarketDef {
  label: string;          // country, shown in the app
  flag: string;           // emoji flag (inside <option>); pages show the <Flag> image
  language: string;       // language name given to Claude
  code: string;           // ISO 639-1, for ElevenLabs
  wordsPerSecond: number; // voice budget (long-word languages are slower)
  cta: string;            // end of the voice: the full recipe is in the first comment
  full: string;           // link comment line: "Full Recipe"
  like: string;           // first comment line: "Please like this comment…"
  ingredients: string;    // "Main ingredients:" in the description draft
  rtl?: boolean;          // right-to-left script
  /** "Stop scrolling!" in the country's language: the first words of the voice when that hook is chosen. */
  stop: string;
  /** Big food/recipe hashtags of the country, added to every reel (Settings can change them). */
  topTags: string[];
}

export const MARKETS = {
  us: { flag: "🇺🇸", ingredients: "Main ingredients:", label: "USA", language: "American English", code: "en", wordsPerSecond: 2.5, cta: "Full recipe in the first comment!", full: "Full Recipe", like: "Please Like This Comment So Other People Can Find The Recipe Easily!", stop: "Stop scrolling!", topTags: ["#recipes", "#food", "#foodie", "#easyrecipes", "#homemade", "#cooking", "#dinnerideas"] },
  pl: { flag: "🇵🇱", ingredients: "Główne składniki:", label: "Poland", language: "Polish", code: "pl", wordsPerSecond: 2, cta: "Pełny przepis w pierwszym komentarzu!", full: "Pełny Przepis", like: "Polub ten komentarz, żeby inni łatwo znaleźli przepis!", stop: "Przestań scrollować!", topTags: ["#przepisy", "#jedzenie", "#gotowanie", "#kuchnia", "#pyszne", "#domowejedzenie", "#przepis"] },
  hu: { flag: "🇭🇺", ingredients: "Fő hozzávalók:", label: "Hungary", language: "Hungarian", code: "hu", wordsPerSecond: 1.8, cta: "A teljes recept az első kommentben!", full: "Teljes Recept", like: "Lájkold ezt a kommentet, hogy mások is könnyen megtalálják a receptet!", stop: "Ne görgess tovább!", topTags: ["#recept", "#receptek", "#főzés", "#étel", "#finom", "#házikoszt"] },
  il: { flag: "🇮🇱", ingredients: "מצרכים עיקריים:", label: "Israel", language: "Hebrew", code: "he", wordsPerSecond: 2.2, cta: "המתכון המלא בתגובה הראשונה!", full: "המתכון המלא", like: "תנו לייק לתגובה הזאת כדי שגם אחרים ימצאו את המתכון בקלות!", rtl: true, stop: "תפסיקו לגלול!", topTags: ["#מתכונים", "#אוכל", "#מתכון", "#בישול", "#אוכלביתי"] },
  de: { flag: "🇩🇪", ingredients: "Hauptzutaten:", label: "Germany", language: "German", code: "de", wordsPerSecond: 2, cta: "Das ganze Rezept steht im ersten Kommentar!", full: "Vollständiges Rezept", like: "Bitte like diesen Kommentar, damit andere das Rezept leicht finden!", stop: "Hör auf zu scrollen!", topTags: ["#rezepte", "#essen", "#kochen", "#lecker", "#rezept", "#selbstgemacht"] },
  ro: { flag: "🇷🇴", ingredients: "Ingrediente principale:", label: "Romania", language: "Romanian", code: "ro", wordsPerSecond: 2.3, cta: "Rețeta completă e în primul comentariu!", full: "Rețeta Completă", like: "Dă like acestui comentariu ca să găsească și alții rețeta ușor!", stop: "Nu mai da scroll!", topTags: ["#retete", "#mancare", "#reteta", "#gatit", "#delicios", "#retetesimple"] },
  fr: { flag: "🇫🇷", ingredients: "Ingrédients principaux :", label: "France", language: "French", code: "fr", wordsPerSecond: 2.5, cta: "La recette complète est dans le premier commentaire !", full: "La Recette Complète", like: "Likez ce commentaire pour que les autres trouvent la recette facilement !", stop: "Arrête de scroller !", topTags: ["#recette", "#recettes", "#cuisine", "#faitmaison", "#recettefacile", "#miam"] },
  es: { flag: "🇪🇸", ingredients: "Ingredientes principales:", label: "Spain", language: "Spanish (Spain)", code: "es", wordsPerSecond: 2.6, cta: "¡La receta completa está en el primer comentario!", full: "Receta Completa", like: "¡Dale like a este comentario para que otros encuentren la receta fácilmente!", stop: "¡Deja de hacer scroll!", topTags: ["#recetas", "#comida", "#receta", "#cocina", "#recetasfaciles", "#comidacasera"] },
  it: { flag: "🇮🇹", ingredients: "Ingredienti principali:", label: "Italy", language: "Italian", code: "it", wordsPerSecond: 2.5, cta: "La ricetta completa è nel primo commento!", full: "Ricetta Completa", like: "Metti like a questo commento così anche gli altri trovano la ricetta facilmente!", stop: "Smetti di scorrere!", topTags: ["#ricette", "#cucina", "#ricetta", "#cucinaitaliana", "#fattoincasa", "#buonissimo"] },
  nl: { flag: "🇳🇱", ingredients: "Belangrijkste ingrediënten:", label: "Netherlands", language: "Dutch", code: "nl", wordsPerSecond: 2.3, cta: "Het volledige recept staat in de eerste reactie!", full: "Volledig Recept", like: "Like deze reactie zodat anderen het recept makkelijk vinden!", stop: "Stop met scrollen!", topTags: ["#recepten", "#eten", "#koken", "#recept", "#lekker", "#zelfgemaakt"] },
  br: { flag: "🇧🇷", ingredients: "Ingredientes principais:", label: "Brazil", language: "Brazilian Portuguese", code: "pt", wordsPerSecond: 2.5, cta: "A receita completa está no primeiro comentário!", full: "Receita Completa", like: "Curta este comentário para que outras pessoas encontrem a receita facilmente!", stop: "Para de rolar!", topTags: ["#receitas", "#comida", "#receita", "#culinaria", "#receitasfaceis", "#comidacaseira"] },
} satisfies Record<string, MarketDef>;

export type Market = keyof typeof MARKETS;
export const MARKET_KEYS = Object.keys(MARKETS) as Market[];
export const isMarket = (m: unknown): m is Market => typeof m === "string" && m in MARKETS;
export const market = (m: string): MarketDef => (MARKETS as Record<string, MarketDef>)[m] || MARKETS.pl;

/** Merges the reel's own hashtags with the country's big ones: no duplicates, at most `max`. */
export function mergeTags(own: string[], top: string[], max = 10) {
  const norm = (h: string) => "#" + String(h).replace(/^#+/, "").replace(/\s+/g, "");
  const out: string[] = [];
  const add = (h: string) => { const t = norm(h); if (t.length > 1 && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t); };
  own.slice(0, 6).forEach(add);
  top.forEach((h) => { if (out.length < max) add(h); });
  return out.slice(0, max);
}
