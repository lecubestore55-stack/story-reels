import { cookies, headers } from "next/headers";

export type Lang = "en" | "fr" | "ar";
export const LANGS: Lang[] = ["en", "fr", "ar"];

/** The language saved by the selector, or the browser's language (Arabic / French), or English. */
export async function currentLang(): Promise<Lang> {
  const c = (await cookies()).get("lang")?.value;
  if (c && (LANGS as string[]).includes(c)) return c as Lang;
  const al = ((await headers()).get("accept-language") || "").toLowerCase();
  if (al.startsWith("ar")) return "ar";
  if (al.startsWith("fr")) return "fr";
  return "en";
}
