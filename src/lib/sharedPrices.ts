// What a product costs in each shop, with the prices of everybody. The server
// (pb_hooks/lib/shared_prices.js) says which ones I can see, without names.
import { capitalize } from "./names";
import { pb, IS_DEMO } from "./pocketbase";
import { perUnit, type Per } from "./unitPrice";

export interface SharedPrice {
  store: string; price: number; currency: string; qty: number; unit: string; each: number;
  receipt: boolean;
  kind: Record<string, string>;
  /** Of this list. */
  here: boolean;
  /** The day; of my lists, also the time. */
  at: string;
  /** "me", a name of my lists, or "" for anyone else. */
  who: string;
  person?: string;
}
/** What a product costs on average in the country, by its statistics office. */
export interface AveragePrice {
  /** "2026-11" */
  month: string; price: number; currency: string; qty: number; unit: string;
  /** What exactly was measured ("wheat and rye"), by language; {} if it is clear. */
  note: Record<string, string>;
}
export interface PriceRow extends SharedPrice { value: number; counts: boolean }
export interface StorePrice {
  key: string; store: string; kind: string; per: Per; currency: string;
  /** The usual price now: the middle one of the recent ones. */
  value: number; low: number; high: number;
  /** Nobody has seen it in two months. */
  old: boolean;
  best: boolean;
  rows: PriceRow[];
}

export async function getSharedPrices(listId: string, key: string): Promise<{ prices: SharedPrice[]; average?: AveragePrice | null }> {
  if (IS_DEMO) return { prices: [] };
  return pb.send("/api/babelcart/prices", { method: "POST", body: { list_id: listId, key }, requestKey: null });
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const time = (s: string) => new Date(s.replace(" ", "T")).getTime();
const RECENT = 60 * 864e5, WEEK = 7 * 864e5;

/** By shop, and by kind if the receipts tell them apart ("cheese": gouda...). */
export function byStore(prices: SharedPrice[], key: string, lang: string, now: number): StorePrice[] {
  const groups = new Map<string, PriceRow[]>();
  for (const p of prices) {
    const u = perUnit(p.price, p.qty, p.unit, p.each), kind = plain(p.kind.en ?? "");
    const id = [plain(p.store), kind === plain(key) ? "" : kind, u.per, p.currency].join("|");
    groups.set(id, [...(groups.get(id) ?? []), { ...p, value: u.value, counts: true }]);
  }
  const all = [...groups].map(([id, rows]): StorePrice => {
    rows.sort((a, b) => time(b.at) - time(a.at));
    // Receipts count over what is typed, and each person once a week.
    const printed = rows.some(r => r.receipt), seen = new Set<string>();
    for (const r of rows) {
      const once = r.person && `${r.person} ${Math.floor(time(r.at) / WEEK)}`;
      r.counts = (r.receipt || !printed) && !(once && seen.has(once));
      if (once && r.counts) seen.add(once);
    }
    const good = rows.filter(r => r.counts), recent = good.filter(r => now - time(r.at) < RECENT), used = recent.length ? recent : good.slice(0, 1);
    const values = used.map(r => r.value).sort((a, b) => a - b), named = rows.find(r => r.kind.en);
    return {
      key: id, store: rows[0].store, kind: id.split("|")[1] && named ? capitalize(named.kind[lang] || named.kind.en) : "", per: perUnit(1, 1, rows[0].unit).per, currency: rows[0].currency,
      value: values[Math.floor((values.length - 1) / 2)], low: values[0], high: values[values.length - 1], old: !recent.length, best: false, rows,
    };
  });
  // The cheapest among the same thing: same kind, unit and currency.
  for (const x of all) {
    const same = all.filter(y => !y.old && y.key.split("|").slice(1).join() === x.key.split("|").slice(1).join());
    x.best = !x.old && same.length > 1 && same.every(y => y === x || y.value > x.value);
  }
  return all.sort((a, b) => Number(a.old) - Number(b.old) || a.value - b.value);
}
