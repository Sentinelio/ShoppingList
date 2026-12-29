import type { ItemRecipes } from '../data/i18n';
import PocketBase, { ClientResponseError, type RecordModel, type RecordSubscription } from 'pocketbase';

// VITE_PB_URL: the server's address, or "same-origin" for the copy of the
// app the server serves itself (pb_public/ShoppingList, deploy-app.ps1):
// app and API on one address, which browsers don't block when Tailscale is
// on (the server then has a private 100.x address).
const rawPbUrl = (import.meta.env.VITE_PB_URL as string | undefined) ?? '';
export const IS_SERVER_COPY = rawPbUrl === 'same-origin';
const pbUrl = IS_SERVER_COPY ? window.location.origin : rawPbUrl;

/** Where the server serves the app (e.g. https://server…/ShoppingList/). */
export const SERVER_APP_URL = pbUrl ? `${pbUrl.replace(/\/$/, '')}${import.meta.env.BASE_URL}` : '';

/** This device's saved credentials (random, app-generated). */
export const CREDS_KEY = 'babelcart_pb_credentials';

// Demo mode: no real backend connection
export const IS_DEMO = !pbUrl || pbUrl.includes('placeholder');

export const pb = IS_DEMO
  ? (null as unknown as PocketBase)
  : new PocketBase(pbUrl);

if (!IS_DEMO) {
  // The SDK cancels duplicated in-flight requests by default; the app fires
  // several identical reads in parallel (lists, members, items…).
  pb.autoCancellation(false);
  // A network that never answers (a shop's wifi asking to log in) would leave
  // the app waiting for ever. (Receipts and photos may take minutes.)
  pb.beforeSend = (url, options) => {
    if (!options.signal) {
      const stop = new AbortController();
      setTimeout(() => stop.abort(), url.includes('/auth-') ? 20_000 : url.includes('/api/babelcart/') || options.body instanceof FormData ? 240_000 : 45_000);
      options.signal = stop.signal;
    }
    return { url, options };
  };
  // Normalize every record that comes back (see fromPb).
  pb.afterSend = (_response, data) => normalizeDeep(data);
}

// ── Normalization ────────────────────────────────────────
// PocketBase never returns NULL: empty text/date/relation fields are "" and
// empty numbers are 0. The app (written for Postgres) relies on null for
// "no value", so the fields that were nullable are mapped back here. Dates
// come as "YYYY-MM-DD HH:MM:SS.sssZ", which Safari can't parse, so they are
// rewritten as ISO-8601.

const NULLABLE: Record<string, string[]> = {
  users: ['last_seen_at'],
  items: ['checked_at', 'photo', 'unavailable_at'],
  lists: ['last_checked_at'],
  item_prices: ['store', 'added_by', 'added_by_name', 'unit', 'bought_at'],
  product_prices: ['brand', 'store', 'added_by', 'added_by_name', 'source_item_price_id'],
  item_comments: ['added_by', 'added_by_name', 'added_by_lang'],
  item_history: ['icon', 'by_user_id', 'by_user_name'],
  receipts: ['store', 'store_address', 'nip', 'receipt_date', 'raw_json', 'added_by', 'added_by_name'],
  receipt_items: ['matched_item_id', 'expanded_name', 'brand', 'unit', 'tax_category', 'confidence'],
  store_phrases: ['last_used_at'],
};

// Numbers where 0 means "not set" (NULL in Postgres). A price of exactly 0
// is treated as "no price".
const ZERO_IS_NULL: Record<string, string[]> = {
  item_prices: ['price_value', 'qty', 'unit_price'],
  receipts: ['total'],
  receipt_items: ['qty', 'unit_price', 'total_price'],
};

const PB_DATE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)$/;

function fixDate(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const m = PB_DATE.exec(v);
  return m ? `${m[1]}T${m[2]}` : v;
}

export function fromPb<T = RecordModel>(rec: RecordModel): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    out[k] = k === 'expand' && v && typeof v === 'object' ? normalizeExpand(v as Record<string, unknown>) : fixDate(v);
  }
  const name = rec.collectionName;
  for (const f of NULLABLE[name] ?? []) {
    if (out[f] === '' || out[f] === undefined) out[f] = null;
  }
  for (const f of ZERO_IS_NULL[name] ?? []) {
    if (out[f] === 0 || out[f] === undefined) out[f] = null;
  }
  if (name === 'receipts') {
    out.photo_url = rec.photo ? pb.files.getURL(rec, rec.photo as string) : null;
  }
  return out as T;
}

function normalizeExpand(expand: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(expand)) {
    out[k] = Array.isArray(v)
      ? v.map(r => (isRecord(r) ? fromPb(r) : r))
      : isRecord(v) ? fromPb(v) : v;
  }
  return out;
}

function isRecord(v: unknown): v is RecordModel {
  return !!v && typeof v === 'object' && typeof (v as RecordModel).collectionName === 'string';
}

function normalizeDeep(data: unknown): unknown {
  if (!data || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data.map(normalizeDeep);
  if (isRecord(data)) return fromPb(data);
  const obj = data as Record<string, unknown>;
  // List results ({ items: [...] }) and auth responses ({ token, record }).
  if (Array.isArray(obj.items)) return { ...obj, items: obj.items.map(normalizeDeep) };
  if (isRecord(obj.record)) return { ...obj, record: fromPb(obj.record) };
  return data;
}

// ── Helpers ──────────────────────────────────────────────

/** First record matching `filter`, or null when there is none. */
export async function pbFirst<T>(collection: string, filter: string, params?: Record<string, unknown>): Promise<T | null> {
  try {
    return await pb.collection(collection).getFirstListItem<T & RecordModel>(pb.filter(filter, params));
  } catch (err) {
    if (err instanceof ClientResponseError && err.status === 404) return null;
    throw err;
  }
}

/** Create or update the record whose `key` field equals `key` (PocketBase
 *  has no upsert; dictionary, store_phrases and app_config are keyed by it). */
export async function upsertByKey<T>(collection: string, key: string, data: Record<string, unknown>): Promise<T> {
  const existing = await pbFirst<RecordModel>(collection, 'key = {:key}', { key });
  if (existing) return pb.collection(collection).update<T & RecordModel>(existing.id, data);
  return pb.collection(collection).create<T & RecordModel>({ ...data, key });
}

let connecting: Promise<void> | null = null;
let connects = 0;
let asGuest = false;
const reconnectWatchers = new Set<() => void>();

/** Realtime is back after a cut: what changed meanwhile has to be read. */
export function onReconnect(fn: () => void): () => void {
  reconnectWatchers.add(fn);
  return () => { reconnectWatchers.delete(fn); };
}

/** The realtime connection, retried until there is one. */
function connected(): Promise<void> {
  connecting ??= (async () => {
    const onConnect = () => {
      asGuest = !pb.authStore.isValid;
      if (connects++) reconnectWatchers.forEach(fn => fn());
    };
    for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
      try {
        await pb.realtime.subscribe('PB_CONNECT', onConnect);
        break;
      } catch {
        await pb.realtime.unsubscribe('PB_CONNECT').catch(() => {});
        connects = 1; // whatever was read before this may be old
        await new Promise<void>(resolve => {
          const done = () => { clearTimeout(id); window.removeEventListener('online', done); resolve(); };
          const id = setTimeout(done, wait);
          window.addEventListener('online', done);
        });
      }
    }
    // Connected with an expired session, the server sends nothing private:
    // connect again once it has been renewed.
    pb.authStore.onChange(() => {
      if (!asGuest || !pb.authStore.isValid) return;
      asGuest = false;
      (pb.realtime as unknown as { initConnect: () => void }).initConnect();
    });
  })();
  return connecting;
}

/** Realtime subscription with normalized records. Returns a synchronous
 *  cleanup for useEffect; it also works if called before subscribe resolves. */
export function subscribe<T>(
  collection: string,
  filter: string,
  cb: (action: 'create' | 'update' | 'delete', record: T) => void,
): () => void {
  let unsub: (() => Promise<void>) | null = null;
  let closed = false;
  // Only once connected: the SDK gives up on a subscription whose first
  // connection fails, and keeps the rest across later cuts.
  void connected().then(() => closed ? undefined : pb.collection(collection)
    .subscribe('*', (e: RecordSubscription<RecordModel>) => {
      if (!closed) cb(e.action as 'create' | 'update' | 'delete', fromPb<T>(e.record));
    }, { filter }))
    .then(fn => {
      if (!fn) return;
      if (closed) fn().catch(() => {});
      else unsub = fn;
    })
    .catch(err => console.error(`[realtime:${collection}]`, err));
  return () => {
    closed = true;
    if (unsub) unsub().catch(() => {});
  };
}

/** Updates a product, giving up when `signal` says so. */
export function updateItemRecord(id: string, changes: Partial<Item> & { touched_at: number; sent_at: number }, signal: AbortSignal): Promise<Item> {
  return pb.collection('items').update<Item & RecordModel>(id, changes, { signal });
}

/** POST to a custom route under /api/babelcart/. Errors become plain Error
 *  objects carrying the server message (e.g. "not_a_receipt"). */
export async function callRoute<T>(path: string, body: unknown): Promise<T> {
  try {
    return await pb.send<T>(`/api/babelcart/${path}`, { method: 'POST', body });
  } catch (err) {
    throw toError(err);
  }
}

export function toError(err: unknown): Error {
  if (err instanceof ClientResponseError) {
    const msg = (err.response?.message as string | undefined) || err.message;
    const e = new Error(msg || `HTTP ${err.status}`);
    (e as Error & { status?: number }).status = err.status;
    return e;
  }
  return err instanceof Error ? err : new Error(String(err));
}

// ── Database types ───────────────────────────────────────

export interface User {
  id: string;
  name: string;
  lang: string;
  country: string;
  avatar_color: string;
  /** Public ID ("K7M-2QX"), set by the server, never changes. */
  tag?: string;
  /** { <notification type>: false } turns a type off (lib/notifications.ts). */
  notification_prefs?: Record<string, boolean> | null;
  is_admin?: boolean;
  /** Admins: may write in lists they are not a member of (off = read-only; migration 1792540013). */
  admin_edit?: boolean;
  /** Prices are also shown in it (lib/money.ts); "" = guessed. */
  home_currency?: string;
  created_at: string;
  last_seen_at: string | null;
}

export interface List {
  id: string;
  name: string;
  code: string;
  created_by: string;
  created_at: string;
  require_approval: boolean;
  who_can_approve: 'owner' | 'any_member';
  who_can_remove: 'owner' | 'any_member';
  // Country the list is used in (its language is the primary one). Empty on
  // lists created before the field existed: use the viewer's country.
  country?: string;
  // What happens to "No hay" items: "" / "keep" (default), "next_trip", "next_day"
  unavailable_policy?: '' | 'keep' | 'next_trip' | 'next_day';
  /** When bought items leave the list (empty = daily). */
  clear_bought?: '' | 'daily' | 'weekly' | 'manual';
  /** Accounts between its people (only its owners turn them on). */
  split_costs?: boolean;
  last_checked_at?: string | null;
  // Maintained by the server (pb_hooks), read-only for clients
  active_members?: string[];
  owners?: string[];
}

export interface ListMember {
  id?: string;
  list_id: string;
  user_id: string;
  role: 'owner' | 'member';
  status: 'active' | 'pending' | 'rejected';
  joined_at: string;
  // Enriched from users relation
  user_name?: string;
  user_lang?: string;
  user_country?: string;
  user_last_seen_at?: string;
}

export interface Item {
  id: string;
  list_id: string;
  original: string;
  translations: Record<string, string>;
  category: string;
  qty: string;
  unit: string;
  note: string;
  brand: string;
  photo: string | null;
  important: boolean;
  checked: boolean;
  checked_at: string | null;
  // "No hay": out of stock at the shop. Independent of `checked`.
  unavailable?: boolean;
  unavailable_at?: string | null;
  /** What to take when there isn't any, and its names in the dictionary. */
  substitute?: string;
  substitute_tr?: Record<string, string> | null;
  /** "I'll get it": who and since when (for 24 h; the server sets the time). */
  claimed_by?: string;
  claimed_at?: string | null;
  /** Whom it is for; nobody, for everyone. */
  for_users?: string[];
  /** What the recipes in the list ask for of it (written by the server). */
  recipes?: ItemRecipes | null;
  added_by: string;
  added_by_name: string;
  created_at: string;
}

export interface ItemPrice {
  id: string;
  item_id: string;
  // Nullable: rows with null price_value/store represent purchases logged
  // by toggling the item as done, without entering a price.
  store: string | null;
  price_value: number | null;
  currency: string;
  /** What price_value pays for: 0.805 kg. Not known in older rows. */
  qty?: number | null;
  unit?: string | null;
  /** The price per unit printed on the receipt. */
  unit_price?: number | null;
  /** From a receipt: its date, and price_value is what was paid. */
  bought_at?: string | null;
  /** Whose exchange rates count for it (set by the server). */
  rate_day?: string;
  added_by: string | null;
  added_by_name: string | null;
  created_at: string;
}

export interface ProductPrice {
  id: string;
  product_key: string;
  product_name: string;
  brand: string | null;
  store: string | null;
  price_value: number;
  currency: string;
  added_by: string | null;
  added_by_name: string | null;
  source_item_price_id: string | null;
  created_at: string;
}

export interface ItemComment {
  id: string;
  item_id: string;
  text: string;
  added_by: string | null;
  added_by_name: string | null;
  added_by_lang: string | null;
  created_at: string;
}

export interface ItemHistoryEvent {
  id: string;
  item_id: string;
  event_type: string;
  description: string;
  icon: string | null;
  by_user_id: string | null;
  by_user_name: string | null;
  created_at: string;
}

export interface DictEntry {
  id?: string;
  key: string;
  translations: Record<string, string>;
  category: string;
  store_type?: string;
  is_brand?: boolean;
  created_at: string;
}

export interface Receipt {
  id: string;
  list_id: string;
  store: string | null;
  store_address: string | null;
  nip: string | null;
  receipt_date: string | null;
  currency: string;
  total: number | null;
  /** File name, only on the raw row (as created). */
  photo?: string;
  // Derived from the `photo` file field (see fromPb)
  photo_url: string | null;
  raw_json: unknown;
  added_by: string | null;
  added_by_name: string | null;
  created_at: string;
}

export interface ReceiptItem {
  id: string;
  receipt_id: string;
  matched_item_id: string | null;
  raw_name: string;
  expanded_name: string | null;
  brand: string | null;
  qty: number | null;
  unit: string | null;
  unit_price: number | null;
  total_price: number | null;
  discount: number;
  tax_category: string | null;
  confidence: string | null;
  created_at: string;
}

// Response shape returned by /api/babelcart/parse-receipt.
// Not persisted directly; the UI maps this into Receipt + ReceiptItem rows
// after the user reviews and confirms.
export interface ParsedReceiptLine {
  raw_name: string;
  expanded_name: string | null;
  translations: Record<string, string>;
  category: string;
  brand: string | null;
  qty: number | null;
  unit: string | null;
  unit_price: number | null;
  total_price: number | null;
  discount: number;
  tax_category: string | null;
  confidence: string | null;
}

export interface ParsedReceipt {
  store: string | null;
  store_address: string | null;
  nip: string | null;
  date: string | null;
  currency: string;
  total: number | null;
  lines: ParsedReceiptLine[];
}

/** The server says it no longer exists. Without a valid session everything is
 *  a 404 (the rules hide it): that says nothing. */
export function isGone(err: unknown): boolean {
  return (err as { status?: number } | null)?.status === 404 && pb.authStore.isValid;
}
