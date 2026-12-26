import { PRODUCT_EMOJIS } from '../data/productEmojis';

interface EmojiMatch {
  emoji: string;
  color: string;
}

// Pre-compile regex for fast matching. Short words only on their own (\b
// takes "ż" or "é" for the end of a word).
const COMPILED = PRODUCT_EMOJIS.map(([kw, emoji, color]) => {
  const parts = kw.split("|")
    .sort((a, b) => b.length - a.length)
    .map(k => k.length <= 3 ? `(?:^|[^\\p{L}\\p{N}])${k}s?(?![\\p{L}\\p{N}])` : k);
  return { rx: new RegExp(parts.join("|"), "iu"), emoji, color };
});

const cache: Record<string, EmojiMatch> = {};

/** Shown when no rule knows the product. */
export const NO_EMOJI = "🛒";

export function matchProductEmoji(name: string): EmojiMatch {
  const s = (name || "").toLowerCase();
  if (cache[s]) return cache[s];
  // The first rule that fits, unless a later one says more about the same
  // word: "pasta do zębów" isn't "pasta", nor "eggplant" "egg".
  let best: EmojiMatch | null = null, word = "";
  for (const { rx, emoji, color } of COMPILED) {
    const found = rx.exec(s)?.[0].trim();
    if (found && (!best || (found.length > word.length && found.includes(word)))) { best = { emoji, color }; word = found; }
  }
  if (best) return (cache[s] = best);
  cache[s] = { emoji: NO_EMOJI, color: "#7e85a0" };
  return cache[s];
}
