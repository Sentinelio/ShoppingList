export interface ParsedQty {
  qty: string | null;
  unit: string | null;
  text: string;
}

const HALVES: Record<string, string> = { "½": "1/2", "¼": "1/4", "¾": "3/4" };

/** "1,5" → "1.5", "1/2" or "½" → "0.5", "1 1/2" → "1.5"; "" for none, zero
 *  or nonsense. */
export function parseAmount(text: string): string {
  const s = text.replace(/[½¼¾]/g, c => " " + HALVES[c]).replace(/,/g, ".").replace(/\s*\/\s*/g, "/").trim();
  const half = /^(?:(\d+)\s+)?(\d+)\/(\d*)$/.exec(s);
  const n = half ? Number(half[1] || 0) + Number(half[2]) / (Number(half[3]) || 1) : Number(/^\d*\.?\d*/.exec(s)?.[0] || 0);
  return Number.isFinite(n) && n > 0 ? String(Number(n.toFixed(3))) : "";
}

// Words people write for each unit, in the app's languages.
const UNITS: [unit: string, words: string][] = [
  ["pack", String.raw`paquetes?|packs?|packets?|opak|opakowani[ae]|opakowań|paczk[aię]|paczek`],
  ["kg", String.raw`kg|kilogramos?|kilos?|kilograms?|kilogram(?:y|a|ów)?`],
  ["dag", String.raw`dag|dkg|deka`],
  ["g", String.raw`g|gr|gramos?|grams?|gram(?:y|a|ów)?`],
  ["L", String.raw`l|litros?|lit(?:er|re)s?|litr(?:y|a|ów)?`],
  ["cl", String.raw`cl`],
  ["ml", String.raw`ml|mililitros?|mililitr(?:y|a|ów)?`],
  ["dozen", String.raw`docenas?|dozens?|tuzin(?:y|a|ów)?`],
  ["x", String.raw`x|×|uds?|un|unidad(?:es)?|pcs|pieces?|szt|sztuk[ai]?`],
];
const AMOUNT = String.raw`\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+\s*[½¼¾]|\d+(?:[.,]\d+)?|[½¼¾]`;
const UNIT = String.raw`(?:${UNITS.map(([, w]) => w).join("|")})(?![\p{L}\p{N}])`;
const rx = (source: string) => new RegExp(source, "iu");
const START = rx(String.raw`^(${AMOUNT})\s*(${UNIT})\.?\s*(?:(?:de|of)\s+)?[-–]?\s*(.+)$`);
const START_X = rx(String.raw`^(${AMOUNT})\s*([x×])(?=\p{L}{3})(.+)$`); // "3xleche", but not "2xl"
// Without a unit the number stands apart: "7up" and "30%" are names.
const START_NUMBER = rx(String.raw`^(${AMOUNT})\s+()[-–]?\s*(?!%)(.+)$`);
const END = rx(String.raw`^(.+?)\s+([x×]\s*)?(${AMOUNT})(?:\s*(${UNIT})\.?)?$`);
const DOZEN = rx(String.raw`^(?:(media|half|pół)\s+)?(?:una?\s+|an?\s+)?(?:docena|dozen|tuzin(?:a)?)\s+(?:(?:de|of)\s+)?(.+)$`);
// The number is part of the name: "mąka typ 500", "crema solar 50", "3 en 1".
const NUMBERED = rx(String.raw`(?:^|\s)(?:typ|tipo|type|spf|fps|factor|solar|sunscreen|en|in|w|n[º°o]\.?|nr\.?|talla|size|rozmiar)$`);
// "1. leche", "2) pan": a numbered list.
const BULLET = rx(String.raw`^\d+[.)]\s+(?=\p{L})`);

const unitOf = (word: string | undefined) => (word && UNITS.find(([, w]) => rx(`^(?:${w})$`).test(word))?.[0]) || "x";

export function parseQty(text: string): ParsedQty {
  const s = text.trim().replace(BULLET, "");
  const none = { qty: null, unit: null, text: s };
  const dozen = DOZEN.exec(s);
  if (dozen) return { qty: dozen[1] ? "6" : "12", unit: "x", text: dozen[2].trim() };

  const start = START.exec(s) ?? START_X.exec(s) ?? START_NUMBER.exec(s);
  const end = start ? null : END.exec(s);
  if (end && !end[2] && !end[4] && NUMBERED.test(end[1])) return none;
  const [amount, word, name] = start ? [start[1], start[2], start[3]] : end ? [end[3], end[4], end[1]] : ["", "", s];
  let unit = unitOf(word);
  // "1.000 g" is a thousand; "1.000 kg" isn't.
  let qty = parseAmount((unit === "g" || unit === "ml") && /^\d{1,3}[.,]\d{3}$/.test(amount) ? amount.replace(/[.,]/, "") : amount);
  if (unit === "dozen") { qty = qty && String(Number(qty) * 12); unit = "x"; }
  // "12" alone, or a name with no letters, isn't a quantity of something.
  if (!qty || !/\p{L}/u.test(name)) return none;
  return { qty, unit, text: name.trim() };
}
