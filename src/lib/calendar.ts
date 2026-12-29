// The shopping calendar: the purchase log by day, and each day by receipt.
import type { Purchase, ReceiptLine } from "../hooks/usePurchases";
import { capitalize } from "./names";
import { dayKey } from "./days";

export interface TripProduct { key: string; name: string; original: string; paid: number; currency: string; lines: (ReceiptLine & { name: string })[] }
export interface Trip {
  /** The receipt; or, ticked without one, "list-" and the list. */
  id: string;
  day: string;
  at: string;
  store: string;
  listId: string;
  hasReceipt: boolean;
  products: TripProduct[];
  totals: Money;
  /** What the receipt adds to its products: bottle deposits, a line left out... */
  rest: number;
}
export type Money = Record<string, number>;

const cents = (n: number) => Math.round(n * 100) / 100;
export const addMoney = (all: Money[]): Money => {
  const sum: Money = {};
  for (const m of all) for (const [c, n] of Object.entries(m)) sum[c] = cents((sum[c] ?? 0) + n);
  return sum;
};

/** `receipts`: the total printed on each one. */
export function tripsOf(purchases: Purchase[], receipts: Map<string, number>, lang: string): Trip[] {
  const groups = new Map<string, Purchase[]>();
  for (const p of purchases) {
    const key = `${dayKey(p.bought_at)} ${p.receipt || `list-${p.list_id}`}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups].map(([key, rows]) => {
    const [day, id] = key.split(" "), products = new Map<string, TripProduct>();
    for (const p of rows) {
      const name = capitalize(p.translations?.[lang] || p.original), currency = p.currency || "EUR";
      const at = `${p.product_key} ${currency}`, own = products.get(at) ?? { key: at, name, original: p.original, paid: 0, currency, lines: [] };
      const lines = p.lines?.length ? p.lines : [{ n: "", tr: {}, q: Number(String(p.qty).replace(",", ".")) || 0, u: p.unit, e: 0, p: p.price }];
      own.paid = cents(own.paid + p.price);
      own.lines.push(...lines.map(l => ({ ...l, name: capitalize(l.tr?.[lang] || l.n) })));
      products.set(at, own);
    }
    const sum = addMoney([...products.values()].filter(p => p.paid).map(p => ({ [p.currency]: p.paid })));
    const printed = receipts.get(id) ?? 0, only = Object.keys(sum).length === 1 ? Object.keys(sum)[0] : "";
    return {
      id, day, at: rows[0].bought_at, store: rows[0].store || "", listId: rows[0].list_id, hasReceipt: !!rows[0].receipt,
      products: [...products.values()].sort((a, b) => b.paid - a.paid), totals: printed && only ? { [only]: printed } : sum, rest: printed && only ? cents(printed - sum[only]) : 0,
    };
  }).sort((a, b) => Number(b.hasReceipt) - Number(a.hasReceipt) || b.at.localeCompare(a.at));
}
