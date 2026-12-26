// Dictionary suggestions: matching, ranking and which name to show.
// Pure (no imports) so scripts/check-suggestions.mjs can check it against
// the whole dictionary with plain Node.

export interface SuggestEntry {
  key: string;                          // canonical english/original text
  translations: Record<string, string>; // language code → localized name
  category: string;
  /** Store type of the entry ("grocery", "hardware"…); grocery ranks first. */
  storeType?: string;
  /** Lowercased, accent-stripped concatenation of all language values — used
   *  for the substring match. Never shown to the user. */
  haystack: string;
  /** Set when this is another name of a product ("carne picada" of ground
   *  beef): it is only found by that name, the one it has in this language. */
  aliasLang?: string;
}

export interface RankedSuggestion extends SuggestEntry {
  /** Language whose name matched the query: that name is the one shown. */
  matchLang: string;
  /** The matched name equals the query (ignoring case and accents), in a
   *  language the person is likely to type (see langRank): it is what they
   *  mean. "salsa" typed in Spanish is not the Portuguese parsley. */
  exact: boolean;
  /** 0–5, see matchTier. */
  tier: number;
  /** Set when the match is the singular/plural of what was typed ("tomates"
   *  → tomate): the row shows, and the item keeps, the typed form. */
  typed?: string;
  /** Nothing matched, but this name is a slip away ("bastonsillos"). */
  fuzzy?: boolean;
}

// Letters that are not "a letter plus an accent", so NFD leaves them alone:
// "maslo" has to find "masło".
const LETTERS: Record<string, string> = { "ł": "l", "ø": "o", "đ": "d", "ı": "i", "ß": "ss", "æ": "ae", "œ": "oe" };

/** Lower case, without accents ("Śmietana 30 %" → "smietana 30%"). */
export function normalize(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[łøđıßæœ]/g, c => LETTERS[c]).replace(/\s+%/g, "%");
}

export function buildHaystack(translations: Record<string, string>): string {
  return Object.values(translations).map(normalize).join(" | ");
}

// Every search reads every name of the dictionary: they are normalized once.
const normalizedNames = new WeakMap<SuggestEntry, [lang: string, name: string][]>();
function namesOf(e: SuggestEntry): [lang: string, name: string][] {
  let names = normalizedNames.get(e);
  if (!names) {
    names = Object.entries(e.translations).filter(([l, n]) => n && (!e.aliasLang || l === e.aliasLang)).map(([l, n]) => [l, normalize(n).trim()]);
    normalizedNames.set(e, names);
  }
  return names;
}

/** How likely it is that someone typed in `lang`: mine, a regional variant of
 *  mine, English or the list country's (it is on the packet), any other. */
const OTHER = 3;
function langRank(lang: string, userLang: string, shelfLang: string): number {
  if (lang === userLang) return 0;
  if (lang.split("-")[0] === userLang) return 1;
  return lang === "en" || lang === shelfLang ? 2 : OTHER;
}

const words = (n: string) => n.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const wordStarts = (n: string, q: string) => n.startsWith(q) || words(n).some(w => w.startsWith(q));

// ── Singular / plural ────────────────────────────────────────────────────
// The dictionary keeps one form (mostly singular: "tomate", "manzana"; some
// plural: "patatas"), people type either. Without a full grammar, two words
// count as the same when the longer one is the shorter one plus a plural
// ending that the name's language ADDS to the singular. Endings that
// replace a vowel (it "mela/mele") are left out: they would make half-typed
// words ("tomat") match. The singular needs 4+ letters, so short words
// ("pan", "té") never pair up. Per language, so Spanish "taco" never
// pairs with "tacón" through the German -n.
// Polish and Italian change the last vowel instead (jabłko → jabłka, gruszka
// → gruszki, mela → mele): SWAPS_BY_LANG, where both words must have their
// ending, so a half-typed word never pairs up.
const ENDINGS_BY_LANG: Record<string, string[]> = {
  es: ["s", "es"], pt: ["s", "es"], en: ["s", "es"], fr: ["s", "x"], ca: ["s", "os"],
  de: ["n", "en", "s"], nl: ["en", "s"], pl: ["y"],
};
const SWAPS_BY_LANG: Record<string, [string, string][]> = {
  pl: [["a", "i"], ["a", "y"], ["a", "e"], ["o", "a"], ["", "i"], ["", "e"], ["y", "e"], ["ek", "ki"], ["iec", "ce"],
    // How many of them: "3 opak. ryżu", "2 kg ziemniaków", "10 jajek".
    ["", "u"], ["", "a"], ["", "ow"], ["i", "ow"], ["y", "ow"], ["ko", "ek"], ["ka", "ek"], ["ek", "kow"], ["ier", "ru"]],
  it: [["a", "e"], ["o", "i"], ["e", "i"]],
  es: [["z", "ces"]],
  pt: [["m", "ns"], ["ao", "oes"]],
};
const ALL_SWAPS = Object.values(SWAPS_BY_LANG).flat();
const DEFAULT_ENDINGS = ["s", "es"];
const ALL_ENDINGS = [...new Set(Object.values(ENDINGS_BY_LANG).flat())];
function stems(w: string): Set<string> {
  const out = new Set([w]);
  for (const e of ALL_ENDINGS) if (w.endsWith(e) && w.length - e.length >= 3) out.add(w.slice(0, -e.length));
  for (const e of new Set(ALL_SWAPS.flat())) if (e && w.endsWith(e) && w.length - e.length >= 3) out.add(w.slice(0, -e.length));
  return out;
}
function sameWord(a: string, b: string, lang?: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const base = (lang ?? "").split("-")[0];
  // Three letters are enough for a plain -s ("uvas", "bags").
  if (short.length === 3 && long === short + "s" && ((base === "en" && !short.endsWith("s")) || ((base === "es" || base === "pt") && /[aeiou]$/.test(short)))) return true;
  if (short.length >= 4 && (ENDINGS_BY_LANG[base] ?? DEFAULT_ENDINGS).some(e => long === short + e)) return true;
  return (SWAPS_BY_LANG[base] ?? []).some(([one, many]) => {
    const [single, plural] = a.endsWith(many) && b.endsWith(one) ? [b, a] : [a, b];
    if (!single.endsWith(one) || !plural.endsWith(many)) return false;
    const stem = single.slice(0, single.length - one.length);
    return stem.length >= (one || ["u", "a", "ow"].includes(many) ? 3 : 4) && stem === plural.slice(0, plural.length - many.length);
  });
}
// Stems of each word of the query, computed once per query (matchTier runs
// for every dictionary entry).
let stemCache: { q: string; stems: string[][] } = { q: "", stems: [] };
function queryStems(q: string): string[][] {
  if (stemCache.q !== q) stemCache = { q, stems: words(q).map(w => [...stems(w)]) };
  return stemCache.stems;
}

/** Same name up to singular/plural, word by word ("huevos de corral" =
 *  "huevo de corral"). Both normalized; `lang` is the language of the
 *  dictionary name (its plural endings are the ones that count). */
export function sameName(a: string, b: string, lang?: string): boolean {
  if (a === b) return true;
  const wa = words(a), wb = words(b);
  if (!wa.length || wa.length !== wb.length) return false;
  if (wa.every((w, i) => w === wb[i] || sameWord(w, wb[i], lang))) return true;
  // Polish puts the adjective on either side ("herbata zielona").
  return lang === "pl" && wa.length === 2 && sameWord(wa[0], wb[1], lang) && sameWord(wa[1], wb[0], lang);
}

/** Tier of `entry` for the normalized query `q` (lower is better), or -1
 *  when it doesn't match. The user's own language comes first, and only
 *  names (or words of them) that START with the query count:
 *    0. exact match in `userLang`
 *    1. exact match in another language
 *    2. the name in `userLang` starts with the query
 *    3. a word of the name in `userLang` starts with the query
 *    4. a name in another language, or one of its words, starts with it
 *    5. contained mid-word — only used when nothing else matched and the
 *       query has 4+ letters (see rankSuggestions). */
export function matchTier(entry: SuggestEntry, q: string, userLang: string): number {
  const contains = entry.haystack.includes(q);
  // A name that is the singular of what was typed is contained in it with
  // the ending removed ("tomates" → "tomate"); the other way round (typed
  // the singular) the plural contains the query itself.
  if (!contains && !queryStems(q).every(ws => ws.some(x => entry.haystack.includes(x)))) return -1;
  const mine = entry.translations[userLang] && (!entry.aliasLang || entry.aliasLang === userLang) ? normalize(entry.translations[userLang]) : "";
  // 0 and 1 also take the singular/plural of what was typed.
  if (mine && sameName(mine, q, userLang)) return 0;
  if (namesOf(entry).some(([l, n]) => sameName(n, q, l))) return 1;
  if (!contains) return -1;
  if (mine.startsWith(q)) return 2;
  if (mine && wordStarts(mine, q)) return 3;
  if (namesOf(entry).some(([, n]) => wordStarts(n, q))) return 4;
  return 5;
}

/** The language whose name explains `tier` — the one shown big:
 *  tiers 0, 2, 3 → mine; 1 → the exact one; 4 → the one whose name (or a
 *  word of it) starts with `q`; 5 → the one containing it. */
export function matchedLang(entry: SuggestEntry, q: string, userLang: string, tier: number, shelfLang = "en"): { lang: string; exact: boolean } {
  const rank = (l: string) => langRank(l, userLang, shelfLang);
  if (tier === 0 || tier === 2 || tier === 3) return { lang: userLang, exact: tier === 0 };
  if (entry.aliasLang) return { lang: entry.aliasLang, exact: tier <= 1 && rank(entry.aliasLang) < OTHER };
  if (tier === 1) {
    // The likeliest language; in it, the name equal to what was typed, else
    // its singular/plural.
    const same = namesOf(entry).filter(([l, n]) => sameName(n, q, l))
      .sort((a, b) => rank(a[0]) - rank(b[0]) || Number(a[1] !== q) - Number(b[1] !== q))[0];
    if (same) return { lang: same[0], exact: rank(same[0]) < OTHER };
  }
  const test: (n: string) => boolean = tier === 4 ? n => wordStarts(n, q) : n => n.includes(q);
  for (const [lang, name] of Object.entries(entry.translations)) {
    if (name && test(normalize(name))) return { lang, exact: false };
  }
  return { lang: userLang, exact: false };
}

const isExactName = (e: SuggestEntry, q: string, lang: string) => namesOf(e).some(([l, n]) => l === lang && n === q);

export function rankSuggestions(entries: SuggestEntry[], query: string, userLang: string, limit: number, shelfLang = "en"): RankedSuggestion[] {
  const q = normalize(query).trim();
  if (q.length < 2) return [];
  const tiers: SuggestEntry[][] = [[], [], [], [], [], []];
  for (const entry of entries) {
    const tier = matchTier(entry, q, userLang);
    if (tier >= 0) tiers[tier].push(entry);
  }
  // Within a tier, supermarket products before hardware, pharmacy…
  // (sort is stable, so the dictionary order is kept otherwise).
  const nonGrocery = (e: SuggestEntry) => (e.storeType && e.storeType !== "grocery" ? 1 : 0);
  for (const tier of tiers) tier.sort((a, b) => nonGrocery(a) - nonGrocery(b));
  // Mid-word matches are noise unless nothing starts with the query.
  const startsCount = tiers.slice(0, 5).reduce((n, t) => n + t.length, 0);
  const useMidWord = startsCount === 0 && q.length >= 4;
  const out: RankedSuggestion[] = [];
  // Several entries can collapse to the same typed form (the dictionary has
  // both "patata" and "patatas"): show it once, the exact one first.
  for (const t of [0, 1]) {
    // The likeliest language first; in it, the very name before its plural
    // ("manga" the comic, not the plural of "mango").
    const rank = new Map(tiers[t].map(e => {
      const { lang } = matchedLang(e, q, userLang, t, shelfLang);
      return [e, langRank(lang, userLang, shelfLang) * 2 + Number(!isExactName(e, q, lang))];
    }));
    tiers[t].sort((a, b) => rank.get(a)! - rank.get(b)!);
  }
  let typedShown = false;
  for (let tier = 0; tier < tiers.length && out.length < limit; tier++) {
    if (tier === 5 && !useMidWord) break;
    for (const e of tiers[tier]) {
      if (out.length >= limit) break;
      const m = matchedLang(e, q, userLang, tier, shelfLang);
      const row: RankedSuggestion = { ...e, matchLang: m.lang, exact: m.exact, tier };
      if (tier <= 1) {
        // Singular/plural of the name: keep the form that was typed.
        if (normalize(e.translations[m.lang] || "").trim() !== q) row.typed = query.trim();
        if (typedShown) continue; // what was typed is already offered
        typedShown = true;
      }
      out.push(row);
    }
  }
  return out.length ? out : closestNames(entries, q, userLang);
}

/** Letters to add, drop, change or swap to turn `a` into `b`; more than
 *  `max` is returned as max + 1. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev;
    prev = row;
  }
  return Math.min(prev[b.length], max + 1);
}

/** Up to 3 names a slip away from what was typed: one letter, or two in
 *  long words. Digits must be the same ("30%" is not "20%"). Offered, never
 *  chosen for the user. */
function closestNames(entries: SuggestEntry[], q: string, userLang: string): RankedSuggestion[] {
  if (q.length < 5) return [];
  const max = q.length >= 8 ? 2 : 1;
  const digits = q.replace(/\D/g, "");
  const found: { row: RankedSuggestion; score: number }[] = [];
  for (const e of entries) {
    let best: { lang: string; score: number } | null = null;
    for (const [lang, n] of namesOf(e)) {
      if (Math.abs(n.length - q.length) > max || n.replace(/\D/g, "") !== digits) continue;
      const d = editDistance(q, n, max);
      const score = d * 2 + (lang === userLang ? 0 : 1);
      if (d <= max && (!best || score < best.score)) best = { lang, score };
    }
    if (best) found.push({ row: { ...e, matchLang: best.lang, exact: false, tier: 5, fuzzy: true }, score: best.score });
  }
  return found.sort((a, b) => a.score - b.score).slice(0, 3).map(f => f.row);
}

/** The name a suggestion row shows big: the one in the language that was
 *  typed, else mine. */
export function shownName(s: RankedSuggestion, userLang: string): string {
  if (s.typed) return s.typed;
  return s.translations[s.matchLang] || s.translations[userLang] || s.key;
}

/** Names shown small under it: the list country's and mine, when different. */
export function otherNames(s: RankedSuggestion, userLang: string, shelfLang: string): string[] {
  const shown = normalize(shownName(s, userLang)).trim();
  // Typed as a plural of mine: mine adds nothing ("tomates" / "tomate").
  const mine = s.typed && s.matchLang === userLang ? undefined : s.translations[userLang] || s.key;
  return [...new Set([s.translations[shelfLang], mine].filter((n): n is string => !!n))]
    .filter(n => normalize(n).trim() !== shown);
}

/** The suggestion that is what was typed (then no
 *  «as typed» row is shown and Enter adds it). */
export function exactSuggestion(suggestions: RankedSuggestion[]): RankedSuggestion | undefined {
  return suggestions.find(s => s.exact);
}

const collapsed = (s: string) => normalize(s).replace(/[\s\-_.·'"]+/g, "");

/** The dictionary product that `text` names, in my language, English or the
 *  list country's, in the singular or the plural, and however a brand is spaced
 *  ("coca cola", "COCA-COLA"). Never a guess. */
export function findProduct(entries: SuggestEntry[], text: string, userLang: string, shelfLang = "en"): RankedSuggestion | undefined {
  const exact = exactSuggestion(rankSuggestions(entries, text, userLang, 8, shelfLang));
  if (exact) return exact;
  const key = collapsed(text);
  if (key.length < 3) return undefined;
  for (const e of entries) {
    for (const [lang, name] of namesOf(e)) {
      if (collapsed(name) === key && langRank(lang, userLang, shelfLang) < OTHER) return { ...e, matchLang: lang, exact: true, tier: 1 };
    }
  }
  return undefined;
}

/** Whether a product has no name of its own in `lang`: it is missing, or it
 *  was added as typed and the English one is just that same text. */
export function isUntranslated(translations: Record<string, string> | null | undefined, lang: string): boolean {
  const tr = translations ?? {};
  if (!tr[lang]) return true;
  const langs = Object.keys(tr);
  return lang === "en" && langs.length === 2 && langs.some(l => l !== "en" && normalize(tr[l]) === normalize(tr.en));
}

// ── Building the searchable entries (the app and the check script) ──────

const LANG_KEYS = ["en", "es", "pl", "de", "fr", "it", "pt", "nl"] as const;

/** An entry of LOCAL_DICTIONARY (src/data/localDictionary.ts). */
export function localToEntry(e: { en: string; cat: string } & Partial<Record<(typeof LANG_KEYS)[number], string>>): SuggestEntry {
  const tr: Record<string, string> = {};
  for (const k of LANG_KEYS) {
    const v = e[k];
    if (typeof v === "string" && v.trim()) tr[k] = v;
  }
  return { key: e.en || Object.values(tr)[0] || "", translations: tr, category: e.cat, storeType: "grocery", haystack: buildHaystack(tr) };
}

export interface DictionaryRow {
  key: string;
  translations?: Record<string, string> | null;
  category: string;
  store_type?: string;
  /** Other names, by language: { es: ["carne picada"] }. */
  aliases?: Record<string, string[]> | null;
}

/** The other names of a dictionary row, each as an entry of its own. */
export function aliasEntries(row: DictionaryRow): SuggestEntry[] {
  return Object.entries(row.aliases ?? {}).flatMap(([lang, names]) => names.map(name => ({
    key: row.key,
    translations: { ...row.translations, [lang]: name },
    category: row.category,
    storeType: row.store_type || "grocery",
    haystack: normalize(name),
    aliasLang: lang,
  })));
}

/** A row of the dictionary collection. */
export function remoteToEntry(row: DictionaryRow): SuggestEntry {
  const translations = row.translations || {};
  return { key: row.key, translations, category: row.category, storeType: row.store_type || "grocery", haystack: buildHaystack(translations) };
}

/** Local + remote, deduplicated by the English name (remote keys are often
 *  in another language: "puerro" = "leek"); remote entries win. */
export function mergeEntries(local: SuggestEntry[], remote: SuggestEntry[]): SuggestEntry[] {
  const byKey = new Map<string, SuggestEntry>();
  const dedupeKey = (s: SuggestEntry) => normalize(s.translations.en || s.key).trim();
  for (const s of local) if (s.key) byKey.set(dedupeKey(s), s);
  for (const s of remote) if (s.key) byKey.set(dedupeKey(s), s);
  return Array.from(byKey.values());
}
