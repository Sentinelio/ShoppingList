// From a recipe's lines ("2 cucharadas de aceite de oliva virgen extra") to
// products to buy, by rules and the dictionary: no AI, nothing guessed. A name
// that isn't in the dictionary stays as written.
// Pure, so Pruebas/recetas/medir.mjs can check it with real recipes in every
// language.

import type { SuggestEntry } from "./suggestRank";
import { ALSO, FOOD_CATEGORIES, METRIC, RECIPE_WORDS, STAPLES, type RecipeWords } from "./recipeWords.ts";

export interface Ingredient {
  /** The line, as the recipe says it. */
  line: string;
  /** Its name in the recipe's language. */
  name: string;
  /** From the dictionary; absent: not in it. */
  entry?: SuggestEntry;
  /** null when it isn't an amount to buy (spoonfuls, a pinch, to taste). */
  qty: number | null;
  /** g, ml, x, pack; "" without an amount. */
  unit: string;
  /** Which kind the recipe asks for, when the product was found without it. */
  note: string;
  /** Salt, pepper, oil. */
  staple: boolean;
}

export const RECIPE_LANGS = Object.keys(RECIPE_WORDS);

// Lower case, without accents.
function plain(s: string): string {
  return s.toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");
}

type Sets = Record<Exclude<keyof RecipeWords, "cut">, Set<string>>;
const SETS: Record<string, Sets> = {};
const CUTS: Record<string, RegExp> = {};
for (const [lang, words] of Object.entries(RECIPE_WORDS)) {
  SETS[lang] = Object.fromEntries(Object.entries(words).filter(([k]) => k !== "cut").map(([k, v]) => [k, new Set((v as string).split(" ").map(plain))])) as Sets;
  CUTS[lang] = new RegExp(String.raw`(?:^|[\s(])(?:${words.cut}).*$`, "iu");
}

// ── The same word in any of its forms ────────────────────────────────────
// Both the dictionary and the recipe go through it: the result needn't be a
// word, only the same for "ziemniaki" and "ziemniaków".
const trim = (w: string, re: RegExp, to = "") => { const x = w.replace(re, to); return x.length >= 3 ? x : w; };
const IRREGULAR: Record<string, Record<string, string>> = {
  de: { eier: "ei", eiern: "ei" },
  nl: { eieren: "ei", uien: "ui" },
  en: { leaves: "leaf", loaves: "loaf", halves: "half" },
  pl: { jaj: "jajk", jaja: "jajk", jajo: "jajk" },
};
function stem(word: string, lang: string): string {
  // Polish needs its letters: "mąka" (flour) is not "mak" (poppy seed).
  const w = lang === "pl" ? word.toLowerCase().replace(/ó/g, "o").replace(/ą$/, "a").replace(/ę$/, "e") : plain(word);
  const odd = IRREGULAR[lang]?.[w];
  if (odd) return odd;
  switch (lang) {
    case "es": return trim(trim(trim(w, /ces$/, "z"), /([^aeiou])es$/, "$1"), /(es|e|s)$/);
    case "pt": return trim(trim(trim(trim(w, /oes$/, "ao"), /ns$/, "m"), /([rzs])es$/, "$1"), /(es|e|s)$/);
    case "fr": return trim(trim(w, /[sx]$/), /e$/);
    case "en": return /ies$/.test(w) && w.length > 4 ? w.slice(0, -3) + "y" : trim(trim(w, /(ch|sh|s|x|z|o)es$/, "$1"), /([^s])s$/, "$1");
    case "de": return trim(w, /(en|er|em|es|e|n|s)$/);
    // "citroenen" and "citroen", "framboos" and "frambozen", "olijf" and "olijven".
    case "nl": return trim(trim(w, /(en|(?<=[lrnmtkp])s|e)$/), /en$/).replace(/([a-z])\1/g, "$1").replace(/v$/, "f").replace(/z$/, "s");
    case "pl": {
      const s = trim(w, /(iego|iemu|ego|emu|ymi|imi|ami|ach|iej|ych|ich|ow|ej|ym|im|om|ie|ia|iu|ii|y|i|a|e|o|u)$/);
      return s.length > 3 ? s.replace(/ier$/, "r").replace(/([^aeiouy])ek$/, "$1k").replace(/iec$/, "c") : s;
    }
    default: return w;
  }
}
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}%]+/u).filter(Boolean);
function keyOf(words: string[], lang: string): string {
  const stop = SETS[lang].stop;
  const out = words.filter((w, i) => i === 0 || !stop.has(plain(w))).map(w => stem(w, lang));
  // Polish puts the adjective on either side.
  return (lang === "pl" ? out.sort() : out).join(" ");
}

/** Every product by the names it has in one language. */
export type RecipeIndex = Map<string, SuggestEntry>;
export function buildIndex(entries: SuggestEntry[], lang: string): RecipeIndex {
  const out: RecipeIndex = new Map();
  // Only what is eaten or drunk: "sapateira" is a crab in a recipe, and a
  // shoe rack in the furniture shop.
  const food = entries.filter(e => FOOD_CATEGORIES.has(e.category || "other") && (e.storeType || "grocery") !== "pet");
  const main = food.filter(e => !e.aliasLang);
  // "Egg" and "eggs" are one product, or two recipes wouldn't add up.
  const one = new Map<string, SuggestEntry>();
  const english = (name: string) => wordsOf(name).map(w => stem(w, "en")).join(" ");
  for (const e of main) { const k = english(e.translations.en || e.key); if (!one.has(k)) one.set(k, e); }
  const put = (e: SuggestEntry | undefined, name: string | undefined) => {
    const key = e && name ? keyOf(wordsOf(name), lang) : "";
    if (e && key && !out.has(key)) out.set(key, e.aliasLang ? e : one.get(english(e.translations.en || e.key)) ?? e);
  };
  // First, what recipes mean by it: "papryka słodka" is the spice.
  for (const [name, en] of ALSO[lang] ?? []) put(one.get(english(en)), name);
  for (const e of main) for (const n of (e.translations[lang] ?? "").split("/")) put(e, n);
  for (const e of main) for (const [l, n] of Object.entries(e.translations)) if (l.startsWith(lang + "-")) put(e, n);
  for (const e of food) if (e.aliasLang === lang) put(e, e.translations[lang]);
  return out;
}

// ── Reading a line ───────────────────────────────────────────────────────
const FRACTIONS: Record<string, string> = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8", "⅕": "1/5", "⅖": "2/5", "⅙": "1/6", "⅚": "5/6" };
const ENTITIES: Record<string, string> = {
  amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", frac12: "½", frac14: "¼", frac34: "¾", frac13: "⅓", frac23: "⅔", frac18: "⅛", frac38: "⅜", frac58: "⅝", frac78: "⅞",
  deg: "°", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", szlig: "ß", oelig: "œ",
};
// "&eacute;", "&Ntilde;": the letter and its accent.
const ACCENTS: Record<string, string> = { acute: "́", grave: "̀", circ: "̂", tilde: "̃", uml: "̈", cedil: "̧" };

/** What a piece of a page says, without its tags and codes. */
export function plainText(html: string): string {
  let s = html;
  // Twice: some pages write "&amp;frac12;".
  for (let i = 0; i < 2; i++) {
    s = s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z0-9]{2,8}));/gi, (all, dec, hex, name) => {
      if (name) {
        const accent = /^([a-z])(acute|grave|circ|tilde|uml|cedil)$/i.exec(name);
        return accent ? (accent[1] + ACCENTS[accent[2].toLowerCase()]).normalize("NFC") : ENTITIES[name.toLowerCase()] ?? all;
      }
      const n = dec ? Number(dec) : parseInt(hex, 16);
      return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    });
  }
  return s.replace(/<[^<>]{0,300}>/g, " ").replace(/[’`´]/g, "'").replace(/[–—−]/g, "-").replace(/\s+/g, " ").trim();
}

const NUMBER = String.raw`\d+(?:[.,]\d+)?`;
const ONE = String.raw`(?:\d+\s*(?:e|y|and|i|et|en|und)?\s*\d+\s*/\s*\d+|\d+\s*/\s*\d+|${NUMBER})`;
const UNITS = String.raw`(?:${Object.keys(METRIC).join("|")}|sztuk[ai]?|szt)(?![\p{L}\p{N}])`;
const AMOUNT = new RegExp(String.raw`^(?:(?:ca\.?|ok\.?|c\.|approx\.?|about|unos|unas|environ|cerca de|ongeveer|około|circa|etwa)\s+)?(${ONE})(?:\s*(?:-|a|to|à|bis|tot|do|ou|o|or|lub|oder|of)\s*(${ONE}))?(?=\s|\p{L}|$|\()`, "iu");
const LATER = new RegExp(String.raw`(?:^|\s|\()(${ONE})\s*(${UNITS})`, "iu");
const LATER_ON = new RegExp(String.raw`(?:\s-)?\s+${ONE}\s*${UNITS}.*$`, "iu");
const MULTIPLE = /^(\d{1,3})\s*[x×]\s*(\d+(?:[.,]\d+)?)(?=\s*-?\s*(?:kg|gr?|ml|cl|dl|l|oz|lbs?|ounces?|pounds?)(?![\p{L}\p{N}]))/iu;
const COMPOUND = /^(\d+(?:[.,]\d+)?)\s*(kg|lbs?|l)\s+(\d+(?:[.,]\d+)?)\s*(gr?|oz|ml)(?![\p{L}\p{N}])/iu;
const OTHER_SYSTEM = /^(\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?\s*(?:kg|gr?|ml|cl|dl|l))\s*\/\s*[\d.,/]+(?:\s+\d+\/\d+)?\s*(?:lbs?|fl\.?\s*oz|oz|pints?|cups?)(?![\p{L}\p{N}])\.?(?:\s*\d+(?:[.,]\d+)?\s*oz(?![\p{L}\p{N}]))?/iu;
function toNumber(text: string): number {
  const f = /^(?:(\d+)\D+)?(\d+)\s*\/\s*(\d+)$/.exec(text.trim());
  if (f) return Number(f[1] ?? 0) + Number(f[2]) / (Number(f[3]) || 1);
  // "1.000 g" is a thousand.
  return Number(/^\d{1,3}[.,]\d{3}$/.test(text) ? text.replace(/[.,]/, "") : text.replace(",", "."));
}

const tidy = (x: string) => x.replace(/^[\s,;.:/-]+|[\s,;.:/-]+$/g, "").replace(/\s+/g, " ");

/** The products a line of a recipe names: none (water, a heading), one, or
 *  two ("salt and pepper"). */
export function readLine(raw: string, lang: string, index: RecipeIndex): Ingredient[] {
  const line = plainText(raw.slice(0, 1000)).slice(0, 200);
  const L = SETS[lang];
  let s = line.replace(/[½¼¾⅓⅔⅛⅜⅝⅞⅕⅖⅙⅚]/g, c => ` ${FRACTIONS[c]}`).replace(/^[\s\-•*·▢□+]+/, "").replace(/(\d)\s+%/g, "$1%").trim();
  if (!/\p{L}/u.test(s) || /:$/.test(s)) return [];
  // "1 000 g", "2 x 400g tins", "2 x onions", "1 kg 200 g", "500g/1lb 2oz".
  s = s.replace(/^(\d{1,3}) (\d{3})(?=\s*(?:g|gr|ml)\b)/i, "$1$2")
    .replace(MULTIPLE, (_, n: string, each: string) => String(Number(n) * toNumber(each)))
    .replace(/^(\d+)\s*[x×]\s+(?=\p{L})/iu, "$1 ")
    .replace(COMPOUND, (_, a: string, u: string, b: string, v: string) => {
      const big = METRIC[u.toLowerCase()], small = METRIC[v.toLowerCase()];
      return `${toNumber(a) * big[1] + toNumber(b) * small[1]} ${big[0]}`;
    })
    .replace(OTHER_SYSTEM, "$1 ");

  // How much.
  let qty: number | null = null, unit = "", spoon = false;
  const m = AMOUNT.exec(s);
  if (m) {
    qty = toNumber(m[2] ?? m[1]);
    unit = "x";
    s = s.slice(m[0].length).trim();
    // "1/4 de xícara", "1 caixa e meia de".
    const of = /^\p{L}+(?=\s+(\p{L}+))/u.exec(s);
    if (of && L.link.has(plain(of[0])) && [L.spoon, L.x, L.pack].some(k => k.has(plain(of[1])))) s = s.slice(of[0].length).trim();
  }
  // "A pinch of salt", "un puñado de perejil", "eine Prise Salz".
  const one = qty === null ? /^(?:an?|una?|uma?|une|eine?|een)\s+(?=(\p{L}+))/iu.exec(s) : null;
  if (one && [L.spoon, L.x, L.pack].some(k => k.has(plain(one[1])))) s = s.slice(one[0].length);
  // "1 (14-ounce) can": the brackets only count when nothing else does.
  const inside = [...s.matchAll(/\(([^()]*)\)?/g)].map(b => b[1]).join(" ");
  s = s.replace(/\([^()]*\)?/g, " ").replace(/\)/g, " ").replace(/\s+/g, " ").trim();
  for (let first = true; ; first = false) {
    const word = /^(\p{L}+)(?:\.|(?=['\s-])|$)/u.exec(s);
    if (!word || word[0].length === s.length) break;
    const w = plain(word[1]);
    const metric = qty !== null && first ? METRIC[w] : undefined;
    // "Liść laurowy", "noix de muscade": the name itself starts like that.
    if (!metric && index.has(keyOf(wordsOf(s.split(",")[0]), lang))) { if (L.spoon.has(w)) spoon = true; break; }
    if (metric) { qty = qty! * metric[1]; unit = metric[0]; }
    else if (L.spoon.has(w)) spoon = true;
    else if (L.pack.has(w) && m) { if (unit === "x") unit = "pack"; }
    else if (!(L.x.has(w) && m) && !(m && L.safe.has(w) && [...L.spoon, ...L.x, ...L.pack].includes(plain(/^\S+\s+(\p{L}+)/u.exec(s)?.[1] ?? "")))) break;
    s = s.slice(word[0].length).trim();
    // "of", "c. à soupe de", "colheres (sopa) de".
    for (;;) {
      const link = /^(d'|\p{L}+)(?:\.\s*|\s+|(?<=')\s*)/iu.exec(s);
      if (!link || !L.link.has(plain(link[1])) || s.length === link[0].length) break;
      s = s.slice(link[0].length).trim();
    }
  }
  // English says it last: "3 garlic cloves", "thyme leaves", "1 cinnamon stick".
  const last = lang === "en" ? /^(.+?)\s+(\p{L}+)(\s+(?:finely |roughly )?(?:crushed|chopped|minced|sliced|grated)|,.*)?$/u.exec(s) : null;
  if (last && (L.spoon.has(last[2]) || L.x.has(last[2])) && !index.has(keyOf(wordsOf(`${last[1]} ${last[2]}`), lang))) {
    if (L.spoon.has(last[2])) spoon = true;
    s = last[1];
  }
  if (spoon && unit !== "g" && unit !== "ml") { qty = null; unit = ""; }
  // "1 szklanka mąki - 160 g", "twaróg 1 kg", "sugar (200 g)".
  if (qty === null) {
    const later = LATER.exec(s) ?? LATER.exec(inside);
    if (later) {
      const metric = METRIC[plain(later[2])];
      qty = toNumber(later[1]) * (metric?.[1] ?? 1);
      unit = metric?.[0] ?? "x";
    }
  }
  s = tidy(s.replace(LATER_ON, "").replace(/\s-\s.*$/, ""));
  if (qty === null || !(qty > 0 && qty <= 100_000)) { qty = null; unit = ""; }
  else qty = unit === "g" || unit === "ml" ? Math.round(qty * 10) / 10 : Math.round(qty * 1000) / 1000;
  if (!s || isWater(s.split(",")[0], L)) return [];

  const make = (f: Found, amount = true): Ingredient => ({
    line, ...f, qty: amount ? qty : null, unit: amount ? unit : "",
    staple: !!f.entry && STAPLES.has(plain(f.entry.translations.en || f.entry.key)),
  });
  const found = findName(s, lang, index);
  if (found) return [make(found)];
  // "Salt and pepper": both, when both are products.
  const both = splitAt(s, L.and)?.map(p => findName(tidy(p), lang, index));
  if (both?.every(Boolean)) return both.map(b => make(b!, false));
  return [make({ name: tidy(shorten(s, lang)) || s, note: "" })];
}

function isWater(s: string, L: Sets): boolean {
  const w = wordsOf(s).map(plain).filter(x => !L.stop.has(x) && !L.safe.has(x));
  if (!L.water.has(w[0]) && !(w.length === 2 && L.water.has(w[1]))) return false;
  const rest = w.filter(x => !L.water.has(x));
  return rest.every(x => /^(filtrad|przegotowan|gorac|wrzac|ciepl|zimn|lodowat|boiling|ice|lukewarm|tap|cubes|bouillant|froid|tied|chaud|kokend|heet|kaltes|heiss|kochend|quente|fria|caliente|hirviendo|mineral|picado)/.test(x));
}
function splitAt(s: string, words: Set<string>): [string, string] | null {
  const all = s.split(" ");
  const at = all.findIndex((w, i) => i > 0 && i < all.length - 1 && words.has(plain(w)));
  return at < 0 ? null : [all.slice(0, at).join(" "), all.slice(at + 1).join(" ")];
}
/** Without what comes after a comma, an "or", or "to taste". */
function shorten(s: string, lang: string): string {
  const head = s.split(/[,;]/)[0];
  // Not when only "tinned" would be left of "tinned chopped tomatoes".
  const start = head.replace(CUTS[lang], "").trim();
  const name = wordsOf(start).some(w => !SETS[lang].safe.has(plain(w)) && !SETS[lang].spec.has(plain(w))) ? start : head;
  return (splitAt(name.replace(/\s*\/\s*/g, ` ${[...SETS[lang].or][0]} `), SETS[lang].or)?.[0] ?? name).trim();
}

interface Found { entry?: SuggestEntry; name: string; note: string }
function findName(s: string, lang: string, index: RecipeIndex): Found | null {
  const L = SETS[lang];
  const look = (words: string[]) => (words.length ? index.get(keyOf(words.flatMap(wordsOf), lang)) : undefined);
  for (const text of new Set([s.replace(/,/g, " "), s.split(",")[0], shorten(s, lang)])) {
    const words = text.split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, "")).filter(Boolean);
    const whole = look(words);
    if (whole) return { entry: whole, name: words.join(" "), note: "" };
    // Only without words that say how it is, never what it is: "coconut
    // milk" is not milk.
    const same = words.filter(w => !L.safe.has(plain(w)) && !/^\d+([.,]\d+)?%$/.test(w));
    const entry = look(ends(same, L));
    if (entry) return { entry, name: ends(same, L).join(" "), note: "" };
    // "Gruyere cheese", "ser feta": what it is besides its own name.
    const own = ends(same.filter(w => !L.kind.has(plain(w))), L);
    const named = own.length < same.length ? look(own) : undefined;
    if (named) return { entry: named, name: ends(same, L).join(" "), note: "" };
    const kept = ends(same.filter(w => !L.spec.has(plain(w))), L);
    const loose = look(kept);
    if (loose) return { entry: loose, name: kept.join(" "), note: same.filter(w => L.spec.has(plain(w))).join(" ") };
  }
  return null;
}
/** Without an "of" left hanging at either end. */
function ends(words: string[], L: Sets): string[] {
  const out = [...words];
  while (out.length > 1 && L.stop.has(plain(out[out.length - 1]))) out.pop();
  while (out.length > 1 && L.stop.has(plain(out[0]))) out.shift();
  return out;
}

/** The whole recipe, in the language its page says or, if it isn't, the one
 *  in which more of it is understood. */
export function readRecipe(lines: string[], hint: string, indexOf: (lang: string) => RecipeIndex): { lang: string; items: Ingredient[] } {
  const read = (lang: string) => {
    const items = lines.slice(0, 80).flatMap(l => readLine(l, lang, indexOf(lang)));
    return { lang, items, known: items.filter(i => i.entry).length };
  };
  if (RECIPE_LANGS.includes(hint)) {
    const r = read(hint);
    if (r.known * 3 >= r.items.length) return r;
  }
  return RECIPE_LANGS.map(read).sort((a, b) => b.known - a.known)[0];
}

/** How many it is for, in what its page says; 0: it doesn't, or in grams. */
export function readServings(text: string): number {
  const n = Number(/\d{1,3}/.exec(text)?.[0] ?? 0);
  return n > 0 && n <= 100 && !/\d\s*(g|ml|kg|l|cm)\b/i.test(text) ? n : 0;
}
