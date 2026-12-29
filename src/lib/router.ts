// Screens live in the URL hash and in the browser history, so the phone's
// Back (button, gesture or browser) goes to the previous screen or closes
// the open sheet instead of leaving the app.
//
//   #/                         Mis listas
//   #/archived                 archived lists
//   #/notifications            notifications
//   #/settings                 my profile
//   #/calendar[/2026-12[-29[/TRIP]]]  the shopping calendar: month, day, one trip
//   #/list/ID[/store|/members] a list (tab)
//   #/list/ID/item/ITEM        the Store tab on that product
//   #/list/ID/item/ITEM/edit   one of the product's screens (PRODUCT_PANES)
//   #admin[/section]           admin (AdminPage handles the section)
//   #join=CODE                 invite link (ListsPage opens the join dialog)
//
// Every entry the app pushes carries history.state.bcDepth (1, 2, …), so
// goBack() knows whether the previous entry is still inside the app.

import { useEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type ListTab = "list" | "store" | "members";
/** The product's screens, over it. */
const PRODUCT_PANES = ["edit", "price", "comm", "trans", "hist", "recipes", "del"] as const;
export type ProductPane = (typeof PRODUCT_PANES)[number];
export type HomeView = "home" | "archived" | "notifications" | "settings" | "calendar";

export type AppRoute =
  | { page: "lists"; view: HomeView; at?: string; trip?: string }
  | { page: "list"; listId: string; tab: ListTab; itemId?: string; pane?: ProductPane }
  | { page: "admin" };

// A cut or mistyped link ("%E0%A4%A") must not stop the app from opening.
function decode(part: string): string {
  try { return decodeURIComponent(part); } catch { return part; }
}

export function parseHash(hash: string): AppRoute {
  if (hash.startsWith("#admin")) return { page: "admin" };
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decode);
  if (parts[0] === "list" && parts[1]) {
    if (parts[2] === "item" && parts[3]) return { page: "list", listId: parts[1], tab: "store", itemId: parts[3], pane: PRODUCT_PANES.find(p => p === parts[4]) };
    const tab: ListTab = parts[2] === "store" || parts[2] === "members" ? parts[2] : "list";
    return { page: "list", listId: parts[1], tab };
  }
  if (parts[0] === "archived" || parts[0] === "notifications" || parts[0] === "settings") return { page: "lists", view: parts[0] };
  if (parts[0] === "calendar") {
    const at = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(parts[1] ?? "") ? parts[1] : undefined;
    return { page: "lists", view: "calendar", at, trip: at && at.length > 7 ? parts[2] : undefined };
  }
  return { page: "lists", view: "home" };
}

export function routeToHash(r: AppRoute): string {
  if (r.page === "admin") return "#admin";
  if (r.page === "list") {
    const id = encodeURIComponent(r.listId);
    if (r.itemId) return `#/list/${id}/item/${encodeURIComponent(r.itemId)}${r.pane ? `/${r.pane}` : ""}`;
    return r.tab === "list" ? `#/list/${id}` : `#/list/${id}/${r.tab}`;
  }
  if (r.view === "calendar") return ["#/calendar", r.at, r.at && r.trip && encodeURIComponent(r.trip)].filter(Boolean).join("/");
  return r.view === "home" ? "#/" : `#/${r.view}`;
}

// ── History bookkeeping ─────────────────────────────────────────────────

const depth = () => (history.state && typeof history.state.bcDepth === "number" ? history.state.bcDepth : 0);

// Backs the app triggered itself (closing a sheet from its ✕) are pending
// until their popstate arrives; pushes wait for them, otherwise the late
// popstate would undo the new entry.
let pendingBacks = 0;
// Where those backs lead (its depth), while they are on their way.
let target: number | null = null;
// Entries of sheets already closed that still have others above: they are
// skipped as soon as they come up, or Back would seem to do nothing.
const dead = new Set<number>();
const afterBacks: (() => void)[] = [];
const listeners = new Set<() => void>();

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (pendingBacks > 0 && --pendingBacks === 0) target = null;
    for (const d of [...dead]) if (d > depth()) dead.delete(d);
    if (pendingBacks === 0) {
      if (dead.delete(depth())) programmaticBack();
      else afterBacks.splice(0).forEach(fn => fn());
    }
    listeners.forEach(fn => fn());
  });
  window.addEventListener("hashchange", () => listeners.forEach(fn => fn()));
}

function whenSettled(fn: () => void) {
  if (pendingBacks === 0) fn();
  else afterBacks.push(fn);
}

/** Loads the app again from the start. Needed when the account changes: the
 *  server refuses the open realtime connection for another person, so the
 *  new one would get no live updates. */
export function restartApp(route?: AppRoute) {
  whenSettled(() => {
    if (route) history.replaceState(history.state, "", routeToHash(route));
    window.location.reload();
  });
}

function programmaticBack() {
  pendingBacks++;
  target = (target ?? depth()) - 1;
  history.back();
}

/** A new entry on top: whatever was at that depth or above is gone. */
function push(state: Record<string, unknown>, hash?: string) {
  const at = depth() + 1;
  for (const d of [...dead]) if (d >= at) dead.delete(d);
  history.pushState({ ...state, bcDepth: at }, "", hash);
  return at;
}

// Loaded again with sheets open: they are closed now, so back to the screen
// they were on.
if (typeof window !== "undefined" && history.state?.bcOver > 0) {
  pendingBacks = 1;
  history.go(-history.state.bcOver);
  // Some browsers ignore it this early: don't wait for ever.
  setTimeout(() => { if (pendingBacks > 0) { pendingBacks = 0; target = null; afterBacks.splice(0).forEach(fn => fn()); } }, 1500);
}

/** Opens a screen (a new history entry). replace: swap the current one. */
export function go(route: AppRoute, opts: { replace?: boolean } = {}) {
  whenSettled(() => {
    const hash = routeToHash(route);
    if (opts.replace) history.replaceState({ ...history.state, bcOver: undefined, bcDepth: depth() }, "", hash);
    else push({}, hash);
    listeners.forEach(fn => fn());
  });
}

/** To close a sheet / the search AND navigate in the same tap, close it
 *  with closeThenGo(() => close(), () => go(...)): the sheet's own back
 *  (useBackToClose cleanup) must be registered before navigating, or that
 *  back lands after the navigation and undoes it. flushSync commits the
 *  close (and runs that cleanup) right away; go()/goBack() then wait for
 *  the back to land. */
export function closeThenGo(close: () => void, navigate: () => void) {
  flushSync(close);
  navigate();
}

/** The app's own ← : back in history when the previous entry is ours,
 *  else (opened from a link or a reload) straight to `parent`. */
export function goBack(parent: AppRoute) {
  // Waits for a back already on its way (e.g. a sheet just closed), so it
  // goes back from where that one lands instead of racing it.
  whenSettled(() => {
    if (depth() > 0) programmaticBack();
    else go(parent, { replace: true });
  });
}

/** Leaves a screen that no longer exists for me (a list just left or
 *  deleted): back until the route is no longer `stillHere`, skipping any
 *  other entries of it on the way (a tab, a product, a stale overlay); with
 *  no app entry left, replaces it with `parent`. A single goBack() could
 *  land on another entry of the same list and leave the user inside it. */
export function goBackOut(stillHere: (r: AppRoute) => boolean, parent: AppRoute) {
  const step = () => {
    if (!stillHere(snapshot())) return;
    if (depth() > 0) { programmaticBack(); afterBacks.push(step); }
    else go(parent, { replace: true });
  };
  whenSettled(step);
}

let cached: { hash: string; route: AppRoute } | null = null;
function snapshot(): AppRoute {
  const hash = window.location.hash;
  if (!cached || cached.hash !== hash) cached = { hash, route: parseHash(hash) };
  return cached.route;
}

export function useRoute(): AppRoute {
  return useSyncExternalStore(
    fn => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    snapshot,
    () => ({ page: "lists", view: "home" }) as AppRoute,
  );
}

/** While `open`, the sheet / dialog owns a history entry: Back closes it
 *  (calls onClose) and closing it any other way removes the entry. */
export function useBackToClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    let mine = 0;            // depth of our entry once pushed
    let poppedByBack = false;
    let cancelled = false;
    whenSettled(() => {
      if (cancelled) return;
      mine = push({ ...history.state, bcOver: (history.state?.bcOver ?? 0) + 1 });
    });
    const onPop = () => {
      if (mine && depth() < mine && !poppedByBack) {
        poppedByBack = true;
        onCloseRef.current();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => {
      cancelled = true;
      window.removeEventListener("popstate", onPop);
      if (!mine || poppedByBack) return;
      const at = target ?? depth();
      if (at === mine) programmaticBack();
      else if (at > mine) dead.add(mine);
    };
  }, [open]);
}
