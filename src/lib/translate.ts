import { IS_DEMO } from './pocketbase';
import { lookupProduct } from './dictSuggest';
import { LOCAL_DICTIONARY, type DictEntry } from '../data/localDictionary';

export interface TranslateResult {
  translations: Record<string, string>;
  category: string;
  isBrand?: boolean;
}

// Collapse brand spelling variants down to the same key: strip spaces,
// hyphens, underscores, dots and punctuation, then lowercase. This makes
// "coca-cola", "Coca Cola", "cocacola", "COCA-COLA" and "coca.cola" all
// resolve to the same dictionary entry.
function normalizeKey(s: string): string {
  return s.toLowerCase().trim().replace(/[\s\-_.·'"]+/g, "");
}

// Build reverse lookup index: normalized word → dict entry
const DICT_INDEX: Record<string, DictEntry> = {};
const LANG_KEYS: (keyof DictEntry)[] = ['en', 'es', 'pl', 'de', 'fr', 'it', 'pt', 'nl'];

// Initialize index — store both the lowercased form AND the fully-normalized
// form (punctuation-stripped) so we can match brand variants.
LOCAL_DICTIONARY.forEach(entry => {
  for (const k of LANG_KEYS) {
    const v = entry[k];
    if (typeof v === 'string') {
      DICT_INDEX[v.toLowerCase()] = entry;
      DICT_INDEX[normalizeKey(v)] = entry;
    }
  }
});

interface LocalMatch {
  translations?: Record<string, string>;
  category: string;
  exact: boolean;
}

function depluralForms(w: string): string[] {
  const forms: string[] = [];
  if (w.endsWith("ies")) forms.push(w.slice(0, -3) + "y");
  if (w.endsWith("ves")) forms.push(w.slice(0, -3) + "f");
  if (w.endsWith("es")) forms.push(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss")) forms.push(w.slice(0, -1));
  return forms;
}

function tryMatch(w: string): DictEntry | null {
  if (DICT_INDEX[w]) return DICT_INDEX[w];
  // Try punctuation-stripped form ("coca-cola" → "cocacola")
  const collapsed = normalizeKey(w);
  if (collapsed !== w && DICT_INDEX[collapsed]) return DICT_INDEX[collapsed];
  for (const d of depluralForms(w)) {
    if (DICT_INDEX[d]) return DICT_INDEX[d];
  }
  return null;
}

function dictToTranslations(entry: DictEntry): Record<string, string> {
  const tr: Record<string, string> = {};
  for (const k of LANG_KEYS) {
    const v = entry[k];
    if (typeof v === 'string') tr[k] = v;
  }
  return tr;
}

export function findInLocalDict(text: string): LocalMatch | null {
  const s = text.toLowerCase().trim();

  // 1. Exact or deplural match → full translation + category
  const exact = tryMatch(s);
  if (exact) return { translations: dictToTranslations(exact), category: exact.cat, exact: true };

  // 2. Strip prefixes → category ONLY
  const stripped = s
    .replace(/^(one|two|three|a |an |the |some |un |una |dos |tres |big |small |large |fresh |natural |organic |green |red |white |brown |raw |baked |powder |whole |half |sliced |maybe )/gi, "")
    .replace(/^(box of |bag of |pack of |bottle of |can of |jar of |piece of |slice of |bunch of |head of |for )/gi, "")
    .trim();
  if (stripped !== s) {
    const strippedMatch = tryMatch(stripped);
    if (strippedMatch) return { category: strippedMatch.cat, exact: false };
  }

  // 3. Word subsequence → category ONLY
  const words = s.split(/\s+/);
  for (let len = words.length; len >= 1; len--) {
    for (let start = 0; start <= words.length - len; start++) {
      const sub = words.slice(start, start + len).join(" ");
      const subMatch = tryMatch(sub);
      if (subMatch) return { category: subMatch.cat, exact: false };
    }
  }

  return null;
}

/** Names and category of a product, from the dictionary (all languages at
 *  once, kept on the device). A name it doesn't have is kept as typed, and the
 *  server notes it to be translated later (pb_hooks/lib/pending.js): no
 *  paid AI, nothing to wait for. */
export async function translateProduct(
  text: string,
  targetLangs: string[],
  userLang: string = 'en',
  shelfLang?: string,
): Promise<TranslateResult> {
  const typed = text.trim();
  const found = await lookupProduct(typed, userLang, shelfLang);
  if (found) {
    const translations = { ...found.translations };
    // Typed in my language: my word stays ("tomates", dictionary "tomate").
    if (found.matchLang === userLang) translations[userLang] = typed;
    // A brand is the same everywhere: the languages it lacks get it too.
    const names = Object.values(found.translations);
    const isBrand = names.length >= 3 && names.every(n => n === names[0]);
    if (isBrand) for (const lang of targetLangs) translations[lang] ||= names[0];
    return { translations, category: found.category || 'other', isBrand };
  }
  const translations: Record<string, string> = { [userLang]: typed, en: typed };
  if (IS_DEMO) for (const lang of targetLangs) translations[lang] = typed;
  return { translations, category: findInLocalDict(typed)?.category ?? 'other' };
}
