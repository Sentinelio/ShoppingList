// What someone ticks (or "No hay", quantities, notes, important) is written
// here first and then sent, so a shop with no signal, or closing the app too
// soon, doesn't lose it: it waits on this device and goes by itself when the
// connection is back. One entry per product, with the last value of each
// field; until it is sent, it is shown on top of what the server says.

import { ClientResponseError } from "pocketbase";
import { pb, updateItemRecord, type Item } from "./pocketbase";
import { isNetworkError } from "./netError";
import { logItemChanges, logItemHistory } from "./itemData";
import { clearCache } from "./deviceCache";

/** Fields where the last one to write wins, safe to send later. */
const KEEPABLE = ["checked", "checked_at", "unavailable", "unavailable_at", "important", "qty", "unit", "note", "substitute", "substitute_tr", "claimed_by", "claimed_at", "for_users"] as const;
export type KeptChanges = Partial<Item>;

interface Entry {
  listId: string;
  /** Added on this device and not on the server yet: all of it. Its id is
   *  already the final one, so sending it twice doesn't add it twice. */
  create?: Item;
  /** Deleted before the server answered whether it had it. */
  deleted?: boolean;
  changes: KeptChanges;
  /** How those fields were before, for the product's history. */
  was: KeptChanges;
  /** When it was last ticked, unticked or marked "No hay" (this device's
   *  clock): it may arrive hours later. */
  at: number;
  /** Grows with every change: one made while sending is sent again. */
  n: number;
}
type Box = Record<string, Entry>;

/** saved · kept (no connection: will be sent later) · failed (refused) ·
 *  gone (someone deleted the product). */
export type SendResult = "saved" | "kept" | "failed" | "gone";

/** Added here and still not on the server. */
export const isNew = (id: string) => !!read()[id]?.create;

export function canKeep(changes: Partial<Item>, id = ""): boolean {
  // Nobody else has seen a new one: anything can change in it.
  return isNew(id) || Object.keys(changes).every(k => (KEEPABLE as readonly string[]).includes(k));
}

const storageKey = () => `babelcart_outbox:${pb.authStore.record?.id ?? ""}`;
// When the device can't store anything, it is at least kept while open.
let memory: { key: string; box: Box } | null = null;

function read(key = storageKey()): Box {
  if (memory?.key === key) return structuredClone(memory.box);
  try { return JSON.parse(localStorage.getItem(key) ?? "{}") as Box; } catch { return {}; }
}

function write(box: Box, key = storageKey()) {
  const save = () => {
    if (Object.keys(box).length) localStorage.setItem(key, JSON.stringify(box));
    else localStorage.removeItem(key);
    memory = null;
  };
  // No room: what someone did matters more than the copies of what was seen.
  try { save(); } catch { clearCache(); try { save(); } catch { memory = { key, box }; } }
}
/** The device can't store anything: closing the app would lose the changes. */
export const onlyInMemory = () => !!memory && Object.keys(memory.box).length > 0;

// ── For the screens ─────────────────────────────────────

let waiting = false;
const watchers = new Set<() => void>();
const sentWatchers = new Set<(listId: string, refused: boolean) => void>();
/** Something couldn't be sent yet: the screen says so. */
export const isWaiting = () => waiting;
export function watchWaiting(fn: () => void): () => void { watchers.add(fn); return () => { watchers.delete(fn); }; }
/** Something that had been waiting has now been sent (or refused). */
export function onSentLater(fn: (listId: string, refused: boolean) => void): () => void { sentWatchers.add(fn); return () => { sentWatchers.delete(fn); }; }

function setWaiting(now: boolean) {
  if (waiting !== now) { waiting = now; watchers.forEach(fn => fn()); }
  if (now) retryLater();
}

/** The product with what this device has not sent yet on top. */
export function withKept(item: Item): Item {
  const e = read()[item.id];
  return e ? { ...item, ...e.changes } : item;
}
/** Deleted here, and the server doesn't know yet. */
export const isDropped = (id: string) => !!read()[id]?.deleted;

/** Added here, and the server doesn't have it yet. */
export const isUnsent = (id: string) => !!read()[id]?.create;

/** `listIds`: the lists being read, to put in what was added here to them. */
export function allWithKept(items: Item[], listIds: string[]): Item[] {
  const box = read();
  if (!Object.keys(box).length) return items;
  const there = new Set(items.map(i => i.id));
  const added = Object.entries(box).filter(([id, e]) => e.create && !e.deleted && !there.has(id) && listIds.includes(e.listId))
    .map(([, e]) => ({ ...e.create!, ...e.changes }));
  return [...items.filter(i => !box[i.id]?.deleted).map(i => (box[i.id] ? { ...i, ...box[i.id].changes } : i)), ...added];
}

// ── Sending ─────────────────────────────────────────────

const TIMEOUT_MS = 15_000;
// The last one could not be sent because there is no connection (or session),
// not because the server had trouble with that product.
let cut = false;
const sending = new Map<string, Promise<SendResult>>();

/** Keeps the change and sends it. */
export function keepAndSend(item: Item, changes: KeptChanges): Promise<SendResult> {
  const box = read();
  const e = box[item.id] ?? { listId: item.list_id, changes: {}, was: {}, at: 0, n: 0 };
  for (const k of Object.keys(changes) as (keyof Item)[]) {
    if (!(k in e.was)) Object.assign(e.was, { [k]: item[k] });
  }
  Object.assign(e.changes, changes);
  if (!e.at || "checked" in changes || "unavailable" in changes) e.at = Date.now();
  e.n++;
  retryIn = 10_000;
  box[item.id] = e;
  write(box);
  return sendOne(item.id);
}

function newId(): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(15)), n => abc[n % 36]).join("");
}

// As the server saved them (it may fill in the brand of the last time).
const created = new Map<string, Item | null>();

/** Adds a product, now or when there is a connection. Fails only if the
 *  server doesn't want it. */
export async function keepNew(product: Omit<Item, "id" | "created_at" | "checked" | "checked_at">): Promise<Item> {
  const item: Item = { ...product, id: newId(), checked: false, checked_at: null, created_at: new Date().toISOString() };
  const box = read();
  box[item.id] = { listId: item.list_id, create: item, changes: {}, was: {}, at: 0, n: 1 };
  retryIn = 10_000;
  write(box);
  created.set(item.id, null); // waited for
  const result = await sendOne(item.id);
  const saved = created.get(item.id);
  created.delete(item.id);
  if (result === "failed" || result === "gone") throw refusal ?? new Error("refused");
  return saved ?? item;
}
let refusal: unknown = null;

/** Deletes one that the server may not have yet. False: it does have it. */
export function dropNew(id: string): boolean {
  const box = read();
  const e = box[id];
  if (!e?.create) return false;
  e.deleted = true;
  e.n++;
  write(box);
  void sendOne(id);
  return true;
}

/** The server answers that it already has that id: an earlier try got there. */
const alreadyThere = (err: unknown) => {
  const code = ((err as ClientResponseError).response?.data as Record<string, { code?: string }> | undefined)?.id?.code ?? "";
  return /unique|exists|pk/i.test(code);
};

async function create(item: Item, signal: AbortSignal): Promise<Item> {
  const row: Record<string, unknown> = {
    id: item.id, list_id: item.list_id, original: item.original, translations: item.translations, category: item.category,
    qty: item.qty, unit: item.unit, note: item.note, added_by: item.added_by, added_by_name: item.added_by_name,
  };
  if (item.photo) row.photo = item.photo;
  if (item.important) row.important = true;
  if (item.brand) row.brand = item.brand;
  try { return await pb.collection("items").create<Item>(row, { signal, requestKey: null }); }
  catch (err) { if (alreadyThere(err)) return item; throw err; }
}

/** Changes to the same product go one after another. */
function sendOne(id: string): Promise<SendResult> {
  const current = sending.get(id);
  if (current) return current;
  const p = (async (): Promise<SendResult> => {
    let result: SendResult;
    try {
      // The same person may have the app open twice (browser and installed):
      // only one of them sends it.
      result = navigator.locks ? await navigator.locks.request(`babelcart-send:${id}`, () => drain(id)) : await drain(id);
    } finally { sending.delete(id); }
    // Changed again just as the last one was finishing.
    return result !== "kept" && read()[id] ? sendOne(id) : result;
  })();
  sending.set(id, p);
  return p;
}

/** The server answers 404 both for a deleted product and to a session it no
 *  longer accepts: only a session that can be renewed tells them apart. */
export async function sessionWorks(): Promise<boolean> {
  try { await pb.collection("users").authRefresh(); return true; } catch { return false; }
}

let sent = 0;
/** How many times something kept has been sent: what was read from the server
 *  meanwhile may be from before. */
export const sentCount = () => sent;

async function drain(id: string): Promise<SendResult> {
  const me = pb.authStore.record?.id, key = storageKey();
  let refused = false;
  for (;;) {
    if (pb.authStore.record?.id !== me) return "saved"; // another account now
    const e = read(key)[id];
    if (!e) return refused ? "failed" : "saved";
    // Without a session the server answers as if the product didn't exist.
    if (!pb.authStore.isValid) { cut = true; setWaiting(true); return "kept"; }
    const stop = new AbortController(); // AbortSignal.timeout is missing in older phones
    const clock = setTimeout(() => stop.abort(), TIMEOUT_MS);
    let saved: Item;
    try {
      // The server works out when it was done from the two times, whatever
      // this device's clock says (babelcart_purchases.pb.js).
      if (e.deleted) {
        await pb.collection("items").delete(id, { signal: stop.signal });
        cut = false;
        sent++;
        forgetKept(id, undefined, key);
        return "saved";
      }
      if (e.create) {
        const made = await create(e.create, stop.signal);
        cut = false;
        sent++;
        const box = read(key);
        if (box[id]) {
          delete box[id].create;
          if (!Object.keys(box[id].changes).length && !box[id].deleted) { delete box[id]; if (created.has(id)) created.set(id, made); }
          write(box, key);
        }
        void logItemHistory({
          itemId: id, eventType: "created", icon: "➕", description: `${made.added_by_name} añadió ${made.original} a la lista`,
          byUserId: made.added_by, byUserName: made.added_by_name,
        }).catch(err => console.error("[logItemHistory:created]", err));
        if (waiting && !flushing) setTimeout(() => void flushKept(), 0);
        continue;
      }
      saved = await updateItemRecord(id, { ...e.changes, touched_at: e.at, sent_at: Date.now() }, stop.signal);
      cut = false;
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      if ((err instanceof ClientResponseError && isNetworkError(err)) || status === 401 || status === 408 || status === 429 || status >= 500 || !pb.authStore.isValid) {
        cut = status === 0 || status === 401 || !pb.authStore.isValid;
        setWaiting(true);
        return "kept";
      }
      // (To a guest that adds, it answers 400.)
      if ((status !== 400 || e.create) && !await sessionWorks()) { cut = true; setWaiting(true); return "kept"; }
      console.error("[outbox] refused", err);
      // Only the fields it says are wrong are given up; the rest is sent.
      const wrong = Object.keys((err as ClientResponseError).response?.data ?? {}).filter(k => k in e.changes);
      refusal = err;
      if (status !== 400 || !wrong.length || e.create) { forgetKept(id, undefined, key); return status === 404 ? "gone" : "failed"; }
      forgetKept(id, wrong, key);
      refused = true;
      continue;
    } finally {
      clearTimeout(clock);
    }
    sent++;
    const box = read(key);
    const now = box[id];
    if (now) {
      if (now.n === e.n) delete box[id];
      else now.was = { ...now.was, ...e.changes }; // changed while sending: again
      write(box, key);
    }
    if (pb.authStore.record?.id !== me) return "saved";
    // Someone did something else after this was touched: theirs stays.
    if (("checked" in e.changes && !!saved.checked !== !!e.changes.checked) ||
      ("claimed_by" in e.changes && (saved.claimed_by || "") !== e.changes.claimed_by)) sentWatchers.forEach(fn => setTimeout(() => fn(e.listId, false), 0));
    else logItemChanges(id, e.was, e.changes, e.at);
    // There is a connection: what was waiting can go too.
    if (waiting && !flushing) setTimeout(() => void flushKept(), 0);
  }
}

/** The product is gone, or these fields have been saved another way. */
export function forgetKept(id: string, keys?: string[], key = storageKey()) {
  const box = read(key);
  const e = box[id];
  if (!e) return;
  if (keys) for (const k of keys) delete e.changes[k as keyof Item];
  if (!keys || (!e.create && !Object.keys(e.changes).length)) delete box[id];
  write(box, key);
}

/** Waits for what is being sent for this product right now. */
export async function settled(id: string): Promise<void> {
  await sending.get(id);
}

let flushing: Promise<void> | null = null;
/** Sends everything that was waiting. */
export function flushKept(): Promise<void> {
  return flushing ??= flush().finally(() => { flushing = null; });
}
async function flush(): Promise<void> {
  const box = read();
  const ids = Object.keys(box);
  if (!ids.length) { setWaiting(false); return; }
  if (!pb.authStore.isValid) return;
  const lists = new Map<string, boolean>();
  try {
    for (const id of ids) {
      const result = await sendOne(id);
      // No connection: neither for the others. Trouble with this one: go on.
      if (result === "kept") { if (cut) return; continue; }
      retryIn = 10_000;
      lists.set(box[id].listId, result === "failed" || !!lists.get(box[id].listId));
    }
    if (!Object.keys(read()).length) setWaiting(false);
  } finally {
    lists.forEach((refused, l) => sentWatchers.forEach(fn => fn(l, refused)));
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
// Less and less often, up to two minutes, while nothing gets through.
let retryIn = 10_000;
function retryLater() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushKept().then(() => { if (waiting) retryLater(); });
  }, retryIn);
  retryIn = Math.min(retryIn * 1.5, 120_000);
}

/** Once, when the app starts. */
export function startOutbox(onReconnect: (fn: () => void) => void): void {
  const go = () => { retryIn = 10_000; void flushKept(); };
  onReconnect(go);
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") go(); });
  pb.authStore.onChange(token => { if (token) go(); });
  if (Object.keys(read()).length) { setWaiting(true); go(); }
}
