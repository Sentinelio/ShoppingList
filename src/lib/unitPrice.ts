// What a price is for: "6.83 for 0.805 kg" is 8.49 a kilo. Prices are only
// compared with others for the same (a kilo with a kilo). The server does the
// same sum in pb_hooks/lib/purchases.js: change both together.
import { t } from "../data/i18n";
import type { ItemPrice } from "./pocketbase";
import { formatPrice } from "./itemData";

export type Per = "kg" | "L" | "pack" | "x";
const UNITS: Record<string, [Per, number]> = { kg: ["kg", 1], g: ["kg", 0.001], l: ["L", 1], ml: ["L", 0.001], cl: ["L", 0.01], pack: ["pack", 1], packs: ["pack", 1] };

/** The price of one kilo, litre, pack or piece. Without an amount, of one piece.
 *  `printed`: the one on the receipt, if it agrees (6.83 / 0.805 isn't exactly 8.49). */
export function perUnit(price: number, qty?: number | null, unit?: string | null, printed?: number | null): { value: number; per: Per } {
  const [per, size] = UNITS[(unit ?? "").toLowerCase()] ?? ["x", 1];
  if (!qty || qty <= 0) return { value: price, per };
  const each = printed && Math.abs(printed * qty - price) < 0.011 ? printed : price / qty;
  return { value: each / size, per };
}

export function perText(value: number, per: Per, currency: string, lang: string): string {
  return `${formatPrice(value, currency)}/${per === "x" ? t(lang, "unitPcsOne").replace(/\.$/, "") : per === "pack" ? t(lang, "unitPackOne").replace(/\.$/, "") : per}`;
}

/** Whether it needs saying what the price is for: one piece goes without. */
export const isPlain = (qty: number | null | undefined, per: Per) => per === "x" && (!qty || qty === 1);

/** When it was bought (receipts are often added days later). */
export const pricedAt = (p: ItemPrice) => p.bought_at || p.created_at;

/** Average and cheapest among the prices that can be compared: those in the
 *  same currency and for the same (kilos, pieces...) as most of them. */
export function comparePrices(rows: ItemPrice[]) {
  const groups = new Map<string, { row: ItemPrice; value: number; per: Per }[]>();
  for (const row of [...rows].sort((a, b) => pricedAt(b).localeCompare(pricedAt(a)))) {
    const u = perUnit(Number(row.price_value), row.qty, row.unit, row.unit_price), key = `${row.currency || "EUR"} ${u.per}`;
    groups.set(key, [...(groups.get(key) ?? []), { row, ...u }]);
  }
  const main = [...groups.values()].sort((a, b) => b.length - a.length)[0]; // tied: the latest
  if (!main) return null;
  return {
    per: main[0].per, currency: main[0].row.currency || "EUR", count: main.length,
    average: main.reduce((sum, x) => sum + x.value, 0) / main.length,
    cheapest: main.reduce((a, b) => (b.value < a.value ? b : a)).row.id,
  };
}
