import type { Purchase } from "../hooks/usePurchases";

const DAY = 86400_000;
const KEY = "babelcart_usual_no";
const NOT_NOW_MS = 14 * DAY;

/** What this list buys regularly and is due about now. `listed`: what is
 *  already in the list, bought or not. At most three. */
export function usuallyDue(purchases: Purchase[], listed: Set<string>, now = Date.now()): Purchase[] {
  const byProduct = new Map<string, Purchase[]>();
  for (const p of purchases) (byProduct.get(p.product_key) ?? byProduct.set(p.product_key, []).get(p.product_key)!).push(p);
  const due: Array<{ last: Purchase; late: number }> = [];
  for (const [key, rows] of byProduct) {
    if (listed.has(key)) continue;
    // Bought twice the same day is one time.
    const days = [...new Set(rows.map(r => Math.floor(new Date(r.bought_at.replace(" ", "T")).getTime() / DAY)))].sort((a, b) => a - b);
    if (days.length < 3) continue;
    const gaps = days.slice(1).map((d, i) => d - days[i]).sort((a, b) => a - b);
    const every = gaps[Math.floor(gaps.length / 2)];
    const since = now / DAY - days[days.length - 1];
    // Not yet, or they stopped buying it.
    if (since < Math.max(1, every * 0.8) || since > every * 3 + 7) continue;
    due.push({ last: rows.reduce((a, b) => (b.bought_at > a.bought_at ? b : a)), late: since / every });
  }
  return due.sort((a, b) => b.late - a.late).slice(0, 3).map(d => d.last);
}

function read(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
}
/** "Not now": not suggested again in this list for two weeks. */
export function notNow(listId: string, key: string): void {
  const kept = Object.fromEntries(Object.entries(read()).filter(([, until]) => until > Date.now()));
  try { localStorage.setItem(KEY, JSON.stringify({ ...kept, [`${listId}:${key}`]: Date.now() + NOT_NOW_MS })); } catch { /* suggested again */ }
}
export function saidNotNow(listId: string): Set<string> {
  return new Set(Object.entries(read()).filter(([k, until]) => k.startsWith(listId + ":") && until > Date.now()).map(([k]) => k.slice(listId.length + 1)));
}
