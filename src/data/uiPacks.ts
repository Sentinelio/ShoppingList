import type { TranslationKey } from "./i18n";

// The app's own texts and category names in the enabled languages other than
// English, Spanish and Polish (those are in i18n.ts and categories.ts). One
// file per language, loaded before the first render. A new text needs a line
// in every one: the type check fails otherwise.

export interface LangPack {
  ui: Record<TranslationKey, string>;
  /** "fruits=Obst|vegetables=Gemüse…" */
  cats: string;
}

const LOADERS: Record<string, () => Promise<{ default: LangPack }>> = {
  de: () => import("./ui/de"),
  fr: () => import("./ui/fr"),
  pt: () => import("./ui/pt"),
  nl: () => import("./ui/nl"),
};

const texts: Record<string, Record<string, string>> = {};
const categories: Record<string, Record<string, string>> = {};

/** All of them: a list is also shown in the language of its country. */
export async function loadUiPacks(): Promise<void> {
  await Promise.all(Object.entries(LOADERS).map(async ([lang, load]) => {
    try {
      const { default: pack } = await load();
      texts[lang] = pack.ui;
      categories[lang] = Object.fromEntries(pack.cats.split("|").map(c => c.split("=") as [string, string]));
    } catch (err) { console.warn("[uiPacks]", lang, err); } // English meanwhile
  }));
}

export const packText = (lang: string, key: string): string | undefined => texts[lang]?.[key];
export const packCategory = (lang: string, cat: string): string | undefined => categories[lang]?.[cat];
