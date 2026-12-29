import { useCallback, useEffect, useRef, useState } from "react";
import { pb, IS_DEMO } from "../lib/pocketbase";
import { useRefreshOnReturn } from "./useRefreshOnReturn";

// The purchase log (collection "purchases"): one row each time something was
// ticked as bought, kept when the list clears its bought items. Written only
// by the server; see pocketbase/pb_hooks/babelcart_purchases.pb.js.
export interface Purchase {
  id: string;
  list_id: string;
  user_id: string;
  item_id: string;
  product_key: string;
  original: string;
  translations: Record<string, string>;
  category: string;
  qty: string;
  unit: string;
  price: number;
  currency: string;
  rate_day?: string;
  bought_at: string;
  /** The recipes it was bought for. */
  recipes?: { n: string; q: number; u: string; url: string }[] | null;
  /** The receipt it comes from, its shop, and its lines ("cheese": gouda, brie...). */
  receipt?: string;
  store?: string;
  lines?: ReceiptLine[] | null;
  expand?: { user_id?: { name?: string } };
}

/** A line of a receipt: name (and by language), how much, price of each, paid. */
export interface ReceiptLine { n: string; tr: Record<string, string>; q: number; u: string; e: number; p: number }

export interface PurchaseQuery {
  /** One list; omitted = all the lists I'm a member of. */
  listId?: string;
  /** One product (its product_key). */
  productKey?: string;
  /** Only the last N days. */
  days?: number;
  /** Bought between these two moments (the second, not included). */
  from?: string;
  to?: string;
  /** Me (for "all my lists"). */
  userId?: string;
  enabled?: boolean;
}

/** The product a purchase or an item is about: its English name, lower-cased. */
export function productKeyOf(x: { original?: string; translations?: Record<string, string> | null }): string {
  return String(x.translations?.en || x.original || "").trim().toLowerCase();
}

export function usePurchases({ listId, productKey, days, from, to, userId, enabled = true }: PurchaseQuery) {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const asked = useRef(0);

  const load = useCallback(async () => {
    if (!enabled || IS_DEMO) { setPurchases([]); setLoading(false); return; }
    const parts: string[] = [];
    const params: Record<string, string> = {};
    if (listId) { parts.push("list_id = {:list}"); params.list = listId; }
    else if (userId) { parts.push("list_id.active_members.id ?= {:me}"); params.me = userId; } // never what I bought in a list I'm not in
    if (productKey) { parts.push("product_key = {:key}"); params.key = productKey; }
    if (days) { parts.push("bought_at >= {:since}"); params.since = new Date(Date.now() - days * 86400000).toISOString().replace("T", " "); }
    if (from && to) { parts.push("bought_at >= {:from} && bought_at < {:to}"); params.from = from; params.to = to; }
    const mine = ++asked.current; // a later question may be answered first
    try {
      const rows = await pb.collection("purchases").getFullList<Purchase>({
        filter: parts.length ? pb.filter(parts.join(" && "), params) : "",
        sort: "-bought_at",
        expand: "user_id",
        fields: "id,list_id,user_id,item_id,product_key,original,translations,category,qty,unit,price,currency,rate_day,bought_at,recipes,receipt,store,lines,expand.user_id.name",
        batch: 1000,
      });
      if (mine !== asked.current) return;
      setPurchases(rows);
      setFailed(false);
    } catch (err) {
      console.error("[usePurchases]", err);
      if (mine !== asked.current) return;
      setFailed(true);
    }
    setLoading(false);
  }, [listId, productKey, days, from, to, userId, enabled]);

  useEffect(() => { void load(); }, [load]);
  useRefreshOnReturn(load);

  return { purchases, loading, failed, reload: load };
}

export interface ProductTally {
  key: string;
  last: Purchase;
  count: number;
  /** Average days between purchases (null with a single one). */
  everyDays: number | null;
}

/** Purchases grouped by product, most bought first. */
export function tallyByProduct(purchases: Purchase[]): ProductTally[] {
  const map = new Map<string, Purchase[]>();
  for (const p of purchases) (map.get(p.product_key) ?? map.set(p.product_key, []).get(p.product_key)!).push(p);
  return [...map.entries()].map(([key, rows]) => {
    const times = rows.map(r => new Date(r.bought_at.replace(" ", "T")).getTime()).sort((a, b) => a - b);
    const span = times.length > 1 ? (times[times.length - 1] - times[0]) / 86400000 : 0;
    return { key, last: rows[0], count: rows.length, everyDays: times.length > 1 ? Math.max(1, Math.round(span / (times.length - 1))) : null };
  }).sort((a, b) => b.count - a.count || b.last.bought_at.localeCompare(a.last.bought_at));
}
