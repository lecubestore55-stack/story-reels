"use client";

import { createContext, useContext, type ReactNode } from "react";
import { DICT } from "./i18n-dict";

export type Lang = "en" | "fr" | "ar";
const Ctx = createContext<Lang>("en");

export function I18n({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <Ctx.Provider value={lang}>{children}</Ctx.Provider>;
}

/** Translate an English text: t("Hello {name}", { name }). Missing translations fall back to English. */
export function translate(lang: Lang, s: string, vars?: Record<string, string | number>) {
  const row = lang === "en" ? undefined : DICT[s];
  let out = row ? row[lang === "fr" ? 0 : 1] || s : s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

export function useT() {
  const lang = useContext(Ctx);
  const t = (s: string, vars?: Record<string, string | number>) => translate(lang, s, vars);
  return Object.assign(t, { lang });
}

const NAMES: Record<Lang, string> = { en: "English", fr: "Français", ar: "العربية" };

export function LangSelect() {
  const { lang } = useT();
  return (
    <select className="lang-select" aria-label="Language" value={lang} onChange={(e) => {
      document.cookie = `lang=${e.target.value}; path=/; max-age=31536000; samesite=lax`;
      window.location.reload();
    }}>
      {(Object.keys(NAMES) as Lang[]).map((l) => <option key={l} value={l}>{NAMES[l]}</option>)}
    </select>
  );
}
