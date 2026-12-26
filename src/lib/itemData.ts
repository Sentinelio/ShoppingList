// CRUD + computed stats for per-item data: prices, comments, history.
// All operations go straight to PocketBase. Collection rules ensure only
// active list members can read/write data for items in their lists.

import { t } from "../data/i18n";
import { pb, IS_DEMO, type Item, type ItemPrice, type ItemComment, type ItemHistoryEvent } from "./pocketbase";

// ── PURCHASES / PRICES ─────────────────────────────────────────────────
// item_prices stores purchase events. A row can represent:
//   - A manual price entry (store + price set)
//   - An auto-logged purchase (store + price both empty) when user marks done

export async function addItemPrice(params: {
  itemId: string;
  store: string;
  price: number;
  currency: string;
  addedBy: string;
  addedByName: string;
}): Promise<ItemPrice | null> {
  if (IS_DEMO) return null;
  return pb.collection("item_prices").create<ItemPrice>({
    item_id: params.itemId,
    store: params.store,
    price_value: params.price,
    currency: params.currency,
    added_by: params.addedBy,
    added_by_name: params.addedByName,
  });
}

/** Auto-log a purchase when user marks an item as done (no price/store). */
export async function logAutoPurchase(params: {
  itemId: string;
  byUserId: string;
  byUserName: string;
}): Promise<ItemPrice | null> {
  if (IS_DEMO) return null;
  return pb.collection("item_prices").create<ItemPrice>({
    item_id: params.itemId,
    store: null,
    price_value: null,
    currency: "EUR",
    added_by: params.byUserId,
    added_by_name: params.byUserName,
  });
}

/** Remove the auto-logged purchase by this user of the minute before
 *  unticking it (which may be sent later). */
export async function removeRecentAutoPurchase(params: {
  itemId: string;
  byUserId: string;
  at: number;
}): Promise<void> {
  if (IS_DEMO) return;
  const cutoff = new Date(params.at - 60 * 1000).toISOString().replace("T", " ");
  const newest = await pb.collection("item_prices").getList<ItemPrice>(1, 1, {
    filter: pb.filter(
      "item_id = {:itemId} && added_by = {:userId} && price_value = 0 && store = '' && created_at >= {:cutoff}",
      { itemId: params.itemId, userId: params.byUserId, cutoff },
    ),
    sort: "-created_at",
  });
  if (newest.items.length > 0) {
    await pb.collection("item_prices").delete(newest.items[0].id);
  }
}

export async function deleteItemPrice(priceId: string): Promise<void> {
  if (IS_DEMO) return;
  await pb.collection("item_prices").delete(priceId);
}

// ── Product memory ─────────────────────────────────────────────────────
// Prices, comments and history belong to the product in its list (every
// "Mleko" ever added there), so they outlive each item: the scope is the
// list + product key, plus the item itself for rows written before.
export interface ProductScope { itemId: string; listId?: string; productKey?: string }
export function scopeFilter(s: ProductScope): string {
  return s.listId && s.productKey
    ? pb.filter("(list_id = {:list} && product_key = {:key}) || item_id = {:item}", { list: s.listId, key: s.productKey, item: s.itemId })
    : pb.filter("item_id = {:item}", { item: s.itemId });
}
const asScope = (s: string | ProductScope): ProductScope => (typeof s === "string" ? { itemId: s } : s);

export async function getItemPrices(scope: string | ProductScope): Promise<ItemPrice[]> {
  if (IS_DEMO) return [];
  try {
    return await pb.collection("item_prices").getFullList<ItemPrice>({
      filter: scopeFilter(asScope(scope)),
      sort: "-created_at",
    });
  } catch {
    return [];
  }
}

// ── COMMENTS ───────────────────────────────────────────────────────────

export async function addItemComment(params: {
  itemId: string;
  text: string;
  addedBy: string;
  addedByName: string;
  addedByLang: string;
}): Promise<ItemComment | null> {
  if (IS_DEMO) return null;
  return pb.collection("item_comments").create<ItemComment>({
    item_id: params.itemId,
    text: params.text,
    added_by: params.addedBy,
    added_by_name: params.addedByName,
    added_by_lang: params.addedByLang,
  });
}

export async function deleteItemComment(commentId: string): Promise<void> {
  if (IS_DEMO) return;
  await pb.collection("item_comments").delete(commentId);
}

export async function getItemComments(scope: string | ProductScope): Promise<ItemComment[]> {
  if (IS_DEMO) return [];
  try {
    return await pb.collection("item_comments").getFullList<ItemComment>({
      filter: scopeFilter(asScope(scope)),
      sort: "created_at",
    });
  } catch {
    return [];
  }
}

// ── HISTORY ────────────────────────────────────────────────────────────

export async function logItemHistory(params: {
  itemId: string;
  eventType: string;
  description: string;
  icon?: string;
  byUserId: string;
  byUserName: string;
}): Promise<void> {
  if (IS_DEMO) return;
  await pb.collection("item_history").create({
    item_id: params.itemId,
    event_type: params.eventType,
    description: params.description,
    icon: params.icon ?? null,
    by_user_id: params.byUserId,
    by_user_name: params.byUserName,
  });
}

export async function getItemHistory(scope: string | ProductScope): Promise<ItemHistoryEvent[]> {
  if (IS_DEMO) return [];
  try {
    return await pb.collection("item_history").getFullList<ItemHistoryEvent>({
      filter: scopeFilter(asScope(scope)),
      sort: "-created_at",
    });
  } catch {
    return [];
  }
}

/** The product's history (and the purchases of its page) after changes that
 *  have been saved. `was`: how those fields were before. */
export function logItemChanges(itemId: string, was: Partial<Item>, now: Partial<Item>, at = Date.now()): void {
  const me = IS_DEMO ? null : pb.authStore.record;
  if (!me) return;
  const byUserId = me.id, byUserName = String(me.name ?? "");
  const log = (eventType: string, icon: string, what: string) =>
    logItemHistory({ itemId, eventType, icon, description: `${byUserName} ${what}`, byUserId, byUserName });
  const changed = (k: keyof Item) => k in now && (now[k] || "") !== (was[k] || "");
  const tasks: Promise<unknown>[] = [];
  if (changed("checked")) {
    // "No hay" takes it out of the cart: that is said below.
    if (now.checked) tasks.push(log("purchased", "✅", "marcó como comprado"), logAutoPurchase({ itemId, byUserId, byUserName }));
    else {
      if (!now.unavailable) tasks.push(log("unpurchased", "🔄", "desmarcó"));
      tasks.push(removeRecentAutoPurchase({ itemId, byUserId, at }));
    }
  }
  if (changed("unavailable") && !now.checked) {
    tasks.push(now.unavailable ? log("unavailable", "🚫", t("es", "markedUnavailable")) : log("available", "↩️", t("es", "unmarkedUnavailable")));
  }
  if (changed("qty")) tasks.push(log("qty_changed", "✏️", `cambió cantidad: ${was.qty || "—"} → ${now.qty || "—"}`));
  if (changed("unit")) tasks.push(log("unit_changed", "📏", `cambió unidad a ${now.unit || "—"}`));
  if (changed("note")) tasks.push(log("note_changed", "📝", now.note ? "actualizó la nota" : "eliminó la nota"));
  if (changed("important")) tasks.push(log("important", "❗", now.important ? "marcó como importante" : "desmarcó importante"));
  if (changed("photo")) tasks.push(log("photo", "📷", now.photo ? "añadió foto" : "quitó foto"));
  if (changed("original")) tasks.push(log("name_changed", "📝", `renombró "${was.original}" → "${now.original}"`));
  Promise.all(tasks).catch(err => console.error("[logItemChanges]", err));
}

// ── COMPUTED STATS ─────────────────────────────────────────────────────

export interface ItemStats {
  totalPurchases: number;
  totalSpent: number;
  averagePrice: number;
  /** Purchases whose price is known (in `currency`). */
  pricedCount: number;
  bestPrice: number | null;
  bestStore: string | null;
  worstPrice: number | null;
  worstStore: string | null;
  currency: string;
  frequencyDays: number | null;
  lastPurchase: string | null;
  favoriteStore: string | null;
  favoriteStoreCount: number;
  byUser: Array<{ name: string; count: number; pct: number }>;
  byStore: Array<{ store: string; count: number }>;
}

function mainCurrency(rows: ItemPrice[]): string {
  const by = new Map<string, { n: number; last: string }>();
  for (const r of rows) {
    const c = r.currency || "EUR", e = by.get(c) ?? { n: 0, last: "" };
    by.set(c, { n: e.n + 1, last: r.created_at > e.last ? r.created_at : e.last });
  }
  return [...by].sort(([, a], [, b]) => b.n - a.n || b.last.localeCompare(a.last))[0]?.[0] ?? "EUR";
}

export function computeItemStats(prices: ItemPrice[]): ItemStats {
  // Total purchases: ALL rows (manual prices + auto-logged from check)
  const totalPurchases = prices.length;

  // For money/store stats, only use rows with actual price + store
  // Euros and zlotys don't add up: only the currency used most (the latest
  // one, if tied) counts for the money figures.
  const allPriced = prices.filter(p => p.price_value !== null);
  const currency = mainCurrency(allPriced);
  const pricedRows = allPriced.filter(p => (p.currency || "EUR") === currency);
  const storedRows = prices.filter(p => p.store !== null && p.store !== "");

  if (totalPurchases === 0) {
    return {
      totalPurchases: 0,
      totalSpent: 0,
      averagePrice: 0,
      pricedCount: 0,
      bestPrice: null,
      bestStore: null,
      worstPrice: null,
      worstStore: null,
      currency: "EUR",
      frequencyDays: null,
      lastPurchase: null,
      favoriteStore: null,
      favoriteStoreCount: 0,
      byUser: [],
      byStore: [],
    };
  }

  // Money stats from priced rows only
  const total = pricedRows.reduce((s, p) => s + Number(p.price_value), 0);
  const avg = pricedRows.length > 0 ? total / pricedRows.length : 0;

  let bestPrice: number | null = null;
  let bestStore: string | null = null;
  let worstPrice: number | null = null;
  let worstStore: string | null = null;
  if (pricedRows.length > 0) {
    const sorted = [...pricedRows].sort((a, b) => Number(a.price_value) - Number(b.price_value));
    const cheapest = sorted[0];
    const most_expensive = sorted[sorted.length - 1];
    bestPrice = Number(cheapest.price_value);
    bestStore = cheapest.store;
    worstPrice = Number(most_expensive.price_value);
    worstStore = most_expensive.store;
  }

  // Frequency: days between first and last purchase (any kind)
  let frequencyDays: number | null = null;
  if (totalPurchases > 1) {
    const sortedByDate = [...prices].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const totalDays = (new Date(sortedByDate[sortedByDate.length - 1].created_at).getTime()
      - new Date(sortedByDate[0].created_at).getTime()) / (1000 * 60 * 60 * 24);
    frequencyDays = Math.max(0, Math.round(totalDays / (totalPurchases - 1)));
  }

  // Group by store (only rows with a store)
  const byStoreMap: Record<string, number> = {};
  for (const p of storedRows) {
    if (p.store) byStoreMap[p.store] = (byStoreMap[p.store] || 0) + 1;
  }
  const byStore = Object.entries(byStoreMap)
    .map(([store, count]) => ({ store, count }))
    .sort((a, b) => b.count - a.count);
  const favoriteStore = byStore[0]?.store ?? null;
  const favoriteStoreCount = byStore[0]?.count ?? 0;

  // Group by user (all purchases count)
  const byUserMap: Record<string, number> = {};
  for (const p of prices) {
    const name = p.added_by_name || "Unknown";
    byUserMap[name] = (byUserMap[name] || 0) + 1;
  }
  const byUser = Object.entries(byUserMap)
    .map(([name, count]) => ({ name, count, pct: Math.round((count / totalPurchases) * 100) }))
    .sort((a, b) => b.count - a.count);

  return {
    totalPurchases,
    totalSpent: total,
    averagePrice: avg,
    pricedCount: pricedRows.length,
    bestPrice,
    bestStore,
    worstPrice,
    worstStore,
    currency,
    frequencyDays,
    lastPurchase: [...prices].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0].created_at,
    favoriteStore,
    favoriteStoreCount,
    byUser,
    byStore,
  };
}

// "5 min ago" in the reader's language.
export function relativeTime(iso: string, lang: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (Number.isNaN(mins)) return "";
  let rtf: Intl.RelativeTimeFormat;
  try { rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" }); }
  catch { rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" }); }
  if (mins < 1) return rtf.format(0, "second");
  if (mins < 60) return rtf.format(-mins, "minute");
  if (mins < 1440) return rtf.format(-Math.floor(mins / 60), "hour");
  const days = Math.floor(mins / 1440);
  if (days < 30) return rtf.format(-days, "day");
  if (days < 365) return rtf.format(-Math.floor(days / 30), "month");
  return rtf.format(-Math.floor(days / 365), "year");
}

// ── SHARED PRODUCT PRICES ──────────────────────────────────────────────
// Cross-user/global price book keyed by a normalized product identity.
// Mirrored from item_prices by a PocketBase hook (pocketbase/pb_hooks/babelcart_data.pb.js).

// Must stay in sync with computeProductKey() in pocketbase/pb_hooks/lib/products.js.
export function productKey(name: string, brand?: string | null): string {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const base = norm(name ?? "");
  const b = brand ? norm(brand) : "";
  return b ? `${base}|${b}` : base;
}

export interface ProductAvg {
  avg: number;
  currency: string;
  count: number;
}

export async function getProductAvgsByKeys(
  keys: string[],
): Promise<Record<string, ProductAvg>> {
  if (IS_DEMO || keys.length === 0) return {};
  const unique = Array.from(new Set(keys.filter(Boolean)));
  if (unique.length === 0) return {};
  const data: Array<{ product_key: string; price_value: number; currency: string }> = [];
  try {
    // Chunk the OR filter so the query string stays reasonably short.
    for (let i = 0; i < unique.length; i += 40) {
      const chunk = unique.slice(i, i + 40);
      const filter = chunk.map((_, j) => `product_key = {:k${j}}`).join(" || ");
      const params = Object.fromEntries(chunk.map((k, j) => [`k${j}`, k]));
      const rows = await pb.collection("product_prices").getFullList<{ product_key: string; price_value: number; currency: string }>({
        filter: pb.filter(filter, params),
        fields: "product_key,price_value,currency",
      });
      data.push(...rows);
    }
  } catch {
    return {};
  }
  const groups: Record<string, { sum: number; count: number; currency: string }> = {};
  for (const row of data) {
    const g = groups[row.product_key] || { sum: 0, count: 0, currency: row.currency };
    g.sum += Number(row.price_value);
    g.count += 1;
    // Prefer the most common currency seen — first wins is fine for now.
    if (!g.currency) g.currency = row.currency;
    groups[row.product_key] = g;
  }
  const out: Record<string, ProductAvg> = {};
  for (const [key, g] of Object.entries(groups)) {
    out[key] = { avg: g.sum / g.count, currency: g.currency, count: g.count };
  }
  return out;
}

// Helper to format currency
export function formatPrice(value: number, currency: string): string {
  // As written in the person's language ("3,49 zł"); App.tsx keeps it in <html lang>.
  try {
    return new Intl.NumberFormat(document.documentElement.lang || "en", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`; // not a currency code
  }
}

// Map country code → default currency
const COUNTRY_CURRENCY: Record<string, string> = {
  // Eurozone
  ES: "EUR", FR: "EUR", DE: "EUR", IT: "EUR", PT: "EUR", NL: "EUR", BE: "EUR",
  AT: "EUR", IE: "EUR", FI: "EUR", GR: "EUR", LU: "EUR", MT: "EUR", CY: "EUR",
  SK: "EUR", SI: "EUR", EE: "EUR", LV: "EUR", LT: "EUR", HR: "EUR",
  // Non-euro EU
  PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", DK: "DKK", SE: "SEK",
  // Others
  GB: "GBP", US: "USD", CA: "CAD", MX: "MXN", AR: "ARS", BR: "BRL", CL: "CLP",
  CO: "COP", PE: "PEN", JP: "JPY", CN: "CNY", KR: "KRW", IN: "INR", AU: "AUD",
  NZ: "NZD", CH: "CHF", NO: "NOK", TR: "TRY", RU: "RUB", UA: "UAH", ZA: "ZAR",
};

export function getCountryCurrency(countryCode: string | undefined): string {
  if (!countryCode) return "EUR";
  return COUNTRY_CURRENCY[countryCode.toUpperCase()] ?? "EUR";
}

// Most popular grocery store per country — used as placeholder example
const COUNTRY_POPULAR_STORE: Record<string, string> = {
  ES: "Mercadona", FR: "Carrefour", DE: "Edeka", IT: "Conad", PT: "Continente",
  NL: "Albert Heijn", BE: "Colruyt", AT: "Billa", IE: "Tesco", FI: "K-Market",
  GR: "Sklavenitis", LU: "Cactus", SE: "ICA", DK: "Netto", NO: "Rema 1000",
  PL: "Biedronka", CZ: "Albert", HU: "Tesco", RO: "Lidl", BG: "Billa",
  SK: "Tesco", SI: "Mercator", HR: "Konzum", EE: "Selver", LV: "Rimi", LT: "Maxima",
  GB: "Tesco", US: "Walmart", CA: "Loblaws", MX: "Walmart", AR: "Carrefour",
  BR: "Carrefour", CL: "Jumbo", CO: "Éxito", PE: "Plaza Vea",
  JP: "Aeon", CN: "Walmart", KR: "E-Mart", IN: "Big Bazaar",
  AU: "Woolworths", NZ: "Countdown", CH: "Migros", TR: "Migros",
  RU: "Pyaterochka", UA: "Silpo", ZA: "Pick n Pay",
};

export function getCountryPopularStore(countryCode: string | undefined): string {
  if (!countryCode) return "Supermercado";
  return COUNTRY_POPULAR_STORE[countryCode.toUpperCase()] ?? "Supermercado";
}
