import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useThemeView } from "../lib/themeStore";
import { useAuth } from "../hooks/useAuth";
import { useListDetail, exitList, approveMember, rejectMember, removeMember, updateList, archiveList } from "../hooks/useList";
import { useSavedChanges } from "../hooks/useSavedChanges";
import { isGone } from "../lib/pocketbase";
import { toggleItem, updateItem, deleteItem, addItem } from "../hooks/useItems";
import { usePurchases, productKeyOf, type Purchase } from "../hooks/usePurchases";
import BoughtHistory from "../components/list/BoughtHistory";
import TopProductsSheet from "../components/list/TopProductsSheet";
import { logItemHistory, logAutoPurchase, removeRecentAutoPurchase } from "../lib/itemData";
import { setLocallyImportant } from "../lib/importantStore";
import { t } from "../data/i18n";
import { CATEGORY_ORDER } from "../data/categories";
import { getCountryFlag } from "../data/countries";
import { capitalize, listLangOf, categoryNames, primaryName, secondaryName } from "../lib/names";
import { matchesSearch } from "../lib/highlight";
import { dictionaryReady, dictionaryVariantsSync, onDictionaryUpdated } from "../lib/dictSuggest";

// Regional words an item already carries ("es-AR": "palta").
const pickVariants = (tr: Record<string, string> | null | undefined) =>
  Object.fromEntries(Object.entries(tr ?? {}).filter(([k, v]) => k.includes("-") && v));
import type { Item } from "../lib/pocketbase";
import ItemRow from "../components/items/ItemRow";
import AddItemSheet from "../components/items/AddItemSheet";
import ItemDetail from "../components/items/ItemDetail";
import BottomNav, { type ListTab } from "../components/list/BottomNav";
import { go, goBack, goBackOut, closeThenGo, backSteps, useBackToClose } from "../lib/router";
import { removeCache } from "../lib/deviceCache";
import StoreTab from "../components/list/StoreTab";
import MembersTab from "../components/list/MembersTab";
import ShareSheet from "../components/list/ShareSheet";
import ListMenu from "../components/list/ListMenu";
import ListSettingsSheet from "../components/list/ListSettingsSheet";
import ImportReceiptModal from "../components/receipts/ImportReceiptModal";
import { IconBack, IconCamera, IconChevronDown, IconClose, IconMore, IconPlus, IconSearch, IconShare } from "../components/ui/icons";

interface ListDetailPageProps {
  listId: string;
  /** From the URL (lib/router.ts): the open tab, and the product whose
   *  detail is open, if any. */
  tab: ListTab;
  itemId: string | null;
}

type Filter = "pending" | "bought" | "unavailable";

interface CategoryGroup {
  key: string;
  name: string;
  nameMine: string;
  items: Item[];
}

const statusOf = (i: Item): Filter => (i.unavailable ? "unavailable" : i.checked ? "bought" : "pending");

// Important first; otherwise keep the order they were added in.
const sortByImportance = (arr: Item[]) =>
  [...arr].sort((a, b) => (!!b.important === !!a.important ? 0 : b.important ? 1 : -1));

export default function ListDetailPage({ listId, tab, itemId }: ListDetailPageProps) {
  const { user } = useAuth();
  const userLang = user?.lang ?? "en";
  const lang = userLang;

  const { list, setList, members, setMembers, items, setItems, loading, gone, refresh } = useListDetail(listId);
  // Primary language of every name in this list: the list country's.
  const shelfLang = listLangOf(list, user?.country);
  const listCountry = list?.country || user?.country || "";
  const myCountry = user?.country || "";

  // Names as shown: where the list's country (or mine) has its own word for
  // a product (es-AR "palta", en-GB "sweets"), it replaces the language's
  // one — for display only; the items keep their data. Re-done once the
  // dictionary (where those words live) has loaded.
  const [dictLoaded, setDictLoaded] = useState(0);
  useEffect(() => {
    let alive = true;
    void dictionaryReady().then(() => { if (alive) setDictLoaded(n => n + 1); });
    // A newer catalog copy arrived (background refresh): recompute names.
    const off = onDictionaryUpdated(() => { if (alive) setDictLoaded(n => n + 1); });
    return () => { alive = false; off(); };
  }, []);
  const shown = useMemo(() => items.map(i => {
    const variants = { ...dictionaryVariantsSync(i.translations), ...pickVariants(i.translations) };
    const shelfWord = variants[`${shelfLang}-${listCountry}`];
    const myWord = variants[`${userLang}-${myCountry}`];
    if (!shelfWord && !myWord) return i;
    const translations = { ...i.translations };
    if (shelfWord) translations[shelfLang] = shelfWord;
    if (myWord) translations[userLang] = myWord;
    return { ...i, translations };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dictLoaded: re-run when the dictionary arrives
  }), [items, shelfLang, userLang, listCountry, myCountry, dictLoaded]);

  // Purchase log of this list (kept when bought items leave the list): the
  // history under "Bought", "Most bought", and the order of the categories.
  const { purchases: listPurchases, reload: reloadPurchases } = usePurchases({ listId, days: 120 });
  const [showTop, setShowTop] = useState(false);
  const purchaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Categories bought most often in the last 90 days first; the usual
  // supermarket order breaks ties and places the never-bought ones.
  const byBuying = useMemo(() => {
    const since = new Date(Date.now() - 90 * 86400000).toISOString().replace("T", " ");
    // Only days before today: ticking things while shopping must not move
    // the categories under your finger.
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const today = midnight.toISOString().replace("T", " ");
    const count: Record<string, number> = {};
    for (const p of listPurchases) if (p.bought_at >= since && p.bought_at < today) count[p.category || "other"] = (count[p.category || "other"] ?? 0) + 1;
    const base = (c: string) => { const i = CATEGORY_ORDER.indexOf(c); return i < 0 ? CATEGORY_ORDER.length : i; };
    return (a: string, b: string) => (count[b] ?? 0) - (count[a] ?? 0) || base(a) - base(b);
  }, [listPurchases]);
  const listedItemIds = useMemo(() => new Set(items.map(i => i.id)), [items]);
  const pendingKeys = useMemo(() => new Set(items.filter(i => !i.checked && !i.unavailable).map(productKeyOf)), [items]);
  // "Add again" from the history or "Most bought".
  const addAgain = async (p: Purchase) => {
    if (!user) return;
    try {
      const created = await addItem({
        listId, original: p.original, translations: p.translations, category: p.category || "other",
        qty: p.qty || "", unit: p.unit || "", note: "", addedBy: user.id, addedByName: user.name,
      });
      setItems(prev => (prev.some(i => i.id === created.id) ? prev : [...prev, created]));
      logItemHistory({ itemId: created.id, eventType: "created", icon: "➕", description: `${user.name} añadió ${created.original} a la lista`, byUserId: user.id, byUserName: user.name })
        .catch(err => console.error("[logItemHistory:created]", err));
    } catch (err) {
      console.error("[addAgain]", err);
      setSaveFailed(true);
    }
  };

  const editingItem = itemId ? items.find(i => i.id === itemId) ?? null : null;
  const listRoute = { page: "list" as const, listId, tab: "list" as const };
  const closeItem = () => goBack(listRoute);
  // Product the Store tab opens on ("Mostrar en la tienda").
  const [storeStartId, setStoreStartId] = useState<string | null>(null);
  // The Tienda tab has its own theme; Lista and Miembros share the list's.
  useThemeView(tab === "store" ? "store" : "list");
  const [filter, setFilter] = useState<Filter>("pending");
  const [showAdd, setShowAdd] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Collapsed categories, remembered per user and per list.
  const collapsedKey = `babelcart_collapsed_${user?.id ?? "anon"}_${listId}`;
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());
  useEffect(() => {
    try {
      const raw = localStorage.getItem(collapsedKey);
      setCollapsedCategories(raw ? new Set(JSON.parse(raw) as string[]) : new Set());
    } catch {
      setCollapsedCategories(new Set());
    }
  }, [collapsedKey]);
  const toggleCategory = (cat: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      try { localStorage.setItem(collapsedKey, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  };

  const [showMenu, setShowMenu] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showImportReceipt, setShowImportReceipt] = useState(false);

  // "Ordenar por categoría" (3.9), remembered per user and list.
  const sortKey = `babelcart_sort_by_category_${user?.id ?? "anon"}_${listId}`;
  const [sortByCategory, setSortByCategory] = useState(true);
  useEffect(() => {
    try { setSortByCategory(localStorage.getItem(sortKey) !== "0"); } catch { setSortByCategory(true); }
  }, [sortKey]);
  const toggleSort = () => {
    setSortByCategory(prev => {
      try { localStorage.setItem(sortKey, prev ? "0" : "1"); } catch { /* ignore */ }
      return !prev;
    });
  };

  const isOwner = !!user && !!list?.owners?.includes(user.id);

  // Admin mode (an admin in a list they are not a member of): read-only
  // unless "Edit lists I'm not a member of" is on in the profile. The
  // server enforces it (migration 1792540013); here a blocked change does
  // nothing and the admin banner says why.
  const adminMode = !!user?.is_admin && !!list && !(list.active_members ?? []).includes(user.id);
  const readOnly = adminMode && !user?.admin_edit;
  const [roNudge, setRoNudge] = useState(false);
  useEffect(() => {
    if (!roNudge) return;
    const id = setTimeout(() => setRoNudge(false), 4000);
    return () => clearTimeout(id);
  }, [roNudge]);
  const nudge = useCallback(() => setRoNudge(true), []);
  const ro = <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A): R | undefined => {
    if (readOnly) { nudge(); return undefined; }
    return fn(...args);
  };

  const pendingMembers = members.filter(m => m.status === "pending");

  // Counts per status. "No hay" items don't count in the progress total, so
  // the bar fills up once everything that could be bought is in the cart.
  const counts = useMemo(() => {
    const c = { pending: 0, bought: 0, unavailable: 0 };
    for (const i of items) c[statusOf(i)]++;
    return c;
  }, [items]);
  const progressTotal = counts.pending + counts.bought;
  const progressPct = progressTotal ? Math.round((counts.bought / progressTotal) * 100) : 0;

  // Just ticked: the row stays a moment where it was, crossed out, before it
  // goes to "Bought" (vanishing at once looked like it had been deleted), and
  // a notice says where it went and can undo it.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [justBought, setJustBought] = useState<{ id: string; name: string } | null>(null);
  // The crossed-out rows go all together, after a moment without touching the
  // list: moving it under a finger ticked the wrong product.
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitToLeave = useCallback(() => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setLeaving(prev => (prev.size ? new Set() : prev)), 1500);
  }, []);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);
  const lastTick = useRef({ id: "", at: 0 });
  useEffect(() => {
    if (!justBought) return;
    const id = setTimeout(() => setJustBought(null), 7000);
    return () => clearTimeout(id);
  }, [justBought]);
  // The first product was added from the big + in the middle: the small one
  // comes down from there to its corner, to show where it lives.
  const [wasEmpty, setWasEmpty] = useState(false);
  if (!loading && list && !items.length && !wasEmpty) setWasEmpty(true);
  const inFilter = useCallback((i: Item) => {
    const status = statusOf(i);
    return status === filter || (filter === "pending" && status === "bought" && leaving.has(i.id));
  }, [filter, leaving]);

  const categoryGroups = useMemo<CategoryGroup[]>(() => {
    if (!sortByCategory) {
      const all = sortByImportance(shown.filter(inFilter));
      return all.length ? [{ key: "all", name: "", nameMine: "", items: all }] : [];
    }
    const grouped: Record<string, Item[]> = {};
    for (const item of shown) {
      if (!inFilter(item)) continue;
      const cat = item.category || "other";
      (grouped[cat] ??= []).push(item);
    }
    const order = [...CATEGORY_ORDER, ...Object.keys(grouped).filter(c => !CATEGORY_ORDER.includes(c))].sort(byBuying);
    return order.filter(cat => grouped[cat]?.length).map(cat => {
      const names = categoryNames(cat, shelfLang, userLang);
      return { key: cat, name: names.primary, nameMine: names.secondary, items: sortByImportance(grouped[cat]) };
    });
  }, [shown, inFilter, shelfLang, userLang, sortByCategory, byBuying]);

  // Store tab (3.7): pending items in the same order as the list.
  const storeItems = useMemo(() => {
    const pending = sortByImportance(shown.filter(i => statusOf(i) === "pending"));
    if (!sortByCategory) return pending;
    return [...pending].sort((a, b) => byBuying(a.category || "other", b.category || "other"));
  }, [shown, sortByCategory, byBuying]);

  // 3.1.1 — search matches either of the two names shown (or the original).
  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    return shown.filter(i =>
      matchesSearch(primaryName(i, shelfLang), q) ||
      matchesSearch(secondaryName(i, shelfLang, userLang), q) ||
      matchesSearch(i.original, q),
    );
  }, [shown, searchQuery, shelfLang, userLang]);

  // A change the server didn't take: put back what was there and say so (it
  // used to look saved until the next reload).
  // When, so that a second one stays its own six seconds.
  const [saveFailed, setFailedAt] = useState(0);
  const setSaveFailed = useCallback((failed: boolean) => setFailedAt(failed ? Date.now() : 0), []);
  useEffect(() => {
    if (!saveFailed) return;
    const id = setTimeout(() => setSaveFailed(false), 6000);
    return () => clearTimeout(id);
  }, [saveFailed, setSaveFailed]);
  const { change, send } = useSavedChanges(items, setItems, refresh, useCallback(() => setSaveFailed(true), [setSaveFailed]));

  const handleToggle = useCallback(async (itemId: string, checked: boolean) => {
    // Buying a "No hay" item takes it out of "No hay" (the server does the same).
    const saved = await change(itemId, {
      checked, checked_at: checked ? new Date().toISOString() : null,
      ...(checked ? { unavailable: false, unavailable_at: null } : {}),
    }, () => toggleItem(itemId, checked));
    if (!saved) return;
    // The server has logged (or undone) the purchase: read the log again,
    // once for a burst of ticks.
    if (purchaseTimer.current) clearTimeout(purchaseTimer.current);
    purchaseTimer.current = setTimeout(() => { void reloadPurchases(); }, 2000);
    if (user) {
      // Log history event
      logItemHistory({
        itemId,
        eventType: checked ? "purchased" : "unpurchased",
        icon: checked ? "✅" : "🔄",
        description: checked ? `${user.name} marcó como comprado` : `${user.name} desmarcó`,
        byUserId: user.id,
        byUserName: user.name,
      }).catch(err => console.error("[logItemHistory:purchased]", err));
      // Auto-log purchase for stats (only when checking, not unchecking)
      if (checked) {
        logAutoPurchase({ itemId, byUserId: user.id, byUserName: user.name }).catch(err => console.error("[logAutoPurchase]", err));
      } else {
        // If user immediately unchecks, remove the recent auto-purchase
        removeRecentAutoPurchase({ itemId, byUserId: user.id }).catch(err => console.error("[removeRecentAutoPurchase]", err));
      }
    }
  }, [change, user, reloadPurchases]);

  // Ticking by hand, with its notice.
  const tick = useCallback((id: string, checked: boolean) => {
    // The second tap of a double tap.
    if (lastTick.current.id === id && Date.now() - lastTick.current.at < 350) return;
    lastTick.current = { id, at: Date.now() };
    waitToLeave();
    if (checked) {
      const item = items.find(i => i.id === id);
      setLeaving(prev => new Set(prev).add(id));
      if (item) setJustBought({ id, name: item.translations?.[userLang] || item.original });
    } else {
      setJustBought(prev => (prev?.id === id ? null : prev));
    }
    return handleToggle(id, checked);
  }, [handleToggle, items, userLang, waitToLeave]);
  // Not when it couldn't be saved, or someone has unticked or deleted it.
  const stillBought = justBought && items.some(i => i.id === justBought.id && i.checked) ? justBought : null;

  const handleUpdate = useCallback(async (
    itemId: string,
    updates: Partial<Pick<Item, "qty" | "unit" | "note" | "photo" | "important" | "original" | "translations" | "brand" | "checked_at">>,
  ) => {
    // Capture previous state for diff
    const prevItem = items.find(i => i.id === itemId);
    if (typeof updates.important === "boolean") setLocallyImportant(itemId, updates.important);
    if (!await change(itemId, updates, () => updateItem(itemId, updates))) {
      if (prevItem && "important" in updates) setLocallyImportant(itemId, !!prevItem.important);
      return false;
    }

    // Log history events for changes
    if (prevItem && user) {
      const byUserId = user.id;
      const byUserName = user.name;
      const tasks: Promise<unknown>[] = [];
      if ("qty" in updates && updates.qty !== prevItem.qty) {
        tasks.push(logItemHistory({ itemId, eventType: "qty_changed", icon: "✏️", description: `${byUserName} cambió cantidad: ${prevItem.qty || "—"} → ${updates.qty || "—"}`, byUserId, byUserName }));
      }
      if ("unit" in updates && updates.unit !== prevItem.unit) {
        tasks.push(logItemHistory({ itemId, eventType: "unit_changed", icon: "📏", description: `${byUserName} cambió unidad a ${updates.unit || "—"}`, byUserId, byUserName }));
      }
      if ("note" in updates && updates.note !== prevItem.note) {
        tasks.push(logItemHistory({ itemId, eventType: "note_changed", icon: "📝", description: updates.note ? `${byUserName} actualizó la nota` : `${byUserName} eliminó la nota`, byUserId, byUserName }));
      }
      if ("important" in updates && updates.important !== prevItem.important) {
        tasks.push(logItemHistory({ itemId, eventType: "important", icon: "❗", description: updates.important ? `${byUserName} marcó como importante` : `${byUserName} desmarcó importante`, byUserId, byUserName }));
      }
      if ("photo" in updates && updates.photo !== prevItem.photo) {
        tasks.push(logItemHistory({ itemId, eventType: "photo", icon: "📷", description: updates.photo ? `${byUserName} añadió foto` : `${byUserName} quitó foto`, byUserId, byUserName }));
      }
      if ("original" in updates && updates.original !== prevItem.original) {
        tasks.push(logItemHistory({ itemId, eventType: "name_changed", icon: "📝", description: `${byUserName} renombró "${prevItem.original}" → "${updates.original}"`, byUserId, byUserName }));
      }
      Promise.all(tasks).catch(err => console.error("[logItemHistory:update]", err));
    }
    return true;
  }, [change, items, user]);

  const handleDelete = useCallback(async (deletedId: string) => {
    const before = items.find(i => i.id === deletedId);
    setItems(prev => prev.filter(i => i.id !== deletedId));
    if (itemId === deletedId) goBack(listRoute);
    const deleted = await send(async () => {
      try { await deleteItem(deletedId); } catch (err) {
        if (!isGone(err)) throw err; // gone: someone else deleted it first
      }
    });
    if (!deleted && before) setItems(prev => (prev.some(i => i.id === deletedId) ? prev : [...prev, before]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listRoute is derived from listId
  }, [items, setItems, itemId, listId, send]);


  // "No hay": out of stock. Marking it takes the item out of the cart; the
  // server stamps unavailable_at and applies the list's policy later.
  const handleSetUnavailable = useCallback(async (itemId: string, unavailable: boolean) => {
    const prevItem = items.find(i => i.id === itemId);
    const cartUpdates = unavailable ? { checked: false, checked_at: null } : {};
    const saved = await change(itemId, { unavailable, unavailable_at: unavailable ? new Date().toISOString() : null, ...cartUpdates },
      () => updateItem(itemId, { unavailable, ...cartUpdates }));
    if (!saved) return;
    if (user) {
      logItemHistory({
        itemId,
        eventType: unavailable ? "unavailable" : "available",
        icon: unavailable ? "🚫" : "↩️",
        description: `${user.name} ${t(lang, unavailable ? "markedUnavailable" : "unmarkedUnavailable")}`,
        byUserId: user.id,
        byUserName: user.name,
      }).catch(err => console.error("[logItemHistory:unavailable]", err));
      if (unavailable && prevItem?.checked) {
        removeRecentAutoPurchase({ itemId, byUserId: user.id }).catch(err => console.error("[removeRecentAutoPurchase]", err));
      }
    }
  }, [change, items, user, lang]);

  // "Borrar comprados". With the "next_trip" policy it also closes the
  // shopping trip: "No hay" items go back to "to buy".
  const clearBought = () => {
    items.filter(i => statusOf(i) === "bought").forEach(i => handleDelete(i.id));
    if (list?.unavailable_policy === "next_trip") {
      items.filter(i => i.unavailable).forEach(i => handleSetUnavailable(i.id, false));
    }
  };

  // The detail is a screen of its own (#/list/ID/item/ITEM): Back closes it.
  const openItem = useCallback((item: Item) => {
    go({ page: "list", listId, tab: "list", itemId: item.id });
  }, [listId]);

  const closeSearch = () => {
    setSearching(false);
    setSearchQuery("");
  };
  // Back closes the search instead of leaving the list.
  useBackToClose(searching, closeSearch);

  const openTab = (next: ListTab) => {
    if (next !== "store") setStoreStartId(null);
    // Lista is the list's base screen; Tienda and Miembros open on top of
    // it, so Back (←, or the phone's) from them returns to Lista, and from
    // Lista leaves the list. Tienda ↔ Miembros replace each other.
    const toTab = () => {
      if (next === tab) return;
      if (tab === "list") go({ page: "list", listId, tab: next });
      else if (next === "list") goBack(listRoute);
      else go({ page: "list", listId, tab: next }, { replace: true });
    };
    // Closing the search goes back one entry; switch tab once it has.
    if (searching) closeThenGo(closeSearch, toTab);
    else toTab();
  };

  const showInStore = (item: Item) => {
    setStoreStartId(item.id);
    // Leave the product's page first (and the search it was opened from),
    // back to the Lista entry, then open the Store tab on top of it (Back
    // returns to Lista). go() waits for the back to land; the other way
    // round, the back undid the Store tab right after opening it.
    if (searching) {
      closeSearch();
      backSteps(2);
    } else {
      goBack(listRoute);
    }
    go({ page: "list", listId, tab: "store" });
  };

  // Optimistic list settings; the server enforces who may change what.
  const changeList = (updates: Parameters<typeof updateList>[1]) => {
    setList(prev => (prev ? { ...prev, ...updates } : prev));
    updateList(listId, updates).catch(err => {
      console.error("[updateList]", err);
      setSaveFailed(true);
      refresh();
    });
  };

  if (gone) {
    return (
      <div className="fixed inset-0 bg-bg flex flex-col items-center justify-center text-center px-6 gap-4">
        <div className="text-[48px]" aria-hidden="true">🔎</div>
        <h1 className="text-[20px] font-bold text-text">{t(lang, "listGone")}</h1>
        <p className="text-[15px] text-text-soft max-w-[300px]">{t(lang, "listGoneHint")}</p>
        <button type="button" onClick={() => goBackOut(r => r.page === "list" && r.listId === listId, { page: "lists", view: "home" })}
          className="min-h-12 px-6 rounded-xl text-[16px] font-bold cursor-pointer"
          style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
          {t(lang, "myLists")}
        </button>
      </div>
    );
  }

  const countryFlag = list ? getCountryFlag(list.country || user?.country || "") : "";

  const iconBtn = "shrink-0 w-10 min-[360px]:w-11 h-11 flex items-center justify-center rounded-full text-text-soft active:bg-text/5 cursor-pointer";
  const filters: Array<{ id: Filter; label: string }> = [
    { id: "pending", label: t(lang, "filterToBuy") },
    { id: "bought", label: t(lang, "filterBought") },
    { id: "unavailable", label: t(lang, "filterUnavailable") },
  ];

  return (
    <div className="fixed inset-0 bg-bg flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      {/* Top bar — becomes a search field in search mode (3.1.1) */}
      <header className="shrink-0 h-14 flex items-center gap-0.5 px-1.5">
        {searching ? (
          <>
            <button onClick={closeSearch} className={iconBtn} aria-label={t(lang, "back")}><IconBack /></button>
            <div className="flex-1 min-w-0 relative">
              <input
                autoFocus
                type="text"
                inputMode="search"
                autoComplete="off"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") closeSearch(); }}
                placeholder={t(lang, "searchInList")}
                aria-label={t(lang, "search")}
                className="w-full h-10 pl-3.5 pr-11 rounded-full bg-card border border-border-light text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-text-soft cursor-pointer"
                  aria-label={t(lang, "clear")}
                >
                  <IconClose size={18} />
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <button onClick={() => (tab === "list" ? goBack({ page: "lists", view: "home" }) : openTab("list"))} className={iconBtn} aria-label={t(lang, "back")}><IconBack /></button>
            <h1 className="flex-1 min-w-0 truncate text-[20px] font-bold text-text px-1">{list?.name ?? "…"}</h1>
            <button onClick={() => setSearching(true)} className={iconBtn} aria-label={t(lang, "search")}><IconSearch size={22} /></button>
            <button onClick={ro(() => setShowImportReceipt(true))} className={iconBtn} aria-label={t(lang, "importReceipt")}><IconCamera size={22} /></button>
            <button onClick={() => setShowShare(true)} className={iconBtn} aria-label={t(lang, "share")}><IconShare size={22} /></button>
            <button onClick={() => setShowMenu(true)} className={iconBtn} aria-label={t(lang, "more")} aria-haspopup="menu"><IconMore size={22} /></button>
          </>
        )}
      </header>
      {/* Admin mode: an admin working in a list they are not a member of. */}
      {adminMode && (
        <div className="shrink-0 mx-3 mb-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold text-center"
          style={{ background: "color-mix(in srgb, var(--color-accent) 14%, transparent)", color: "var(--color-accent-ink)" }}>
          🛡️ {t(lang, readOnly ? "adminReadOnlyBanner" : "adminModeBanner")}
          {roNudge && <div className="font-normal mt-0.5">{t(lang, "adminReadOnlyHint")}</div>}
        </div>
      )}

      {searching ? (
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {searchQuery.trim() && (
            <div className="text-[12px] text-text-muted px-1 pt-1 pb-2">
              {searchResults.length === 0
                ? t(lang, "noSearchResults")
                : `${searchResults.length} ${searchResults.length === 1 ? t(lang, "result") : t(lang, "results")}`}
            </div>
          )}
          {searchResults.length > 0 && (
            <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
              {searchResults.map(item => (
                <ItemRow key={item.id} item={item} listLang={shelfLang} userLang={userLang} query={searchQuery} onToggle={ro(tick)} onOpen={openItem} />
              ))}
            </div>
          )}
        </div>
      ) : tab === "store" ? (
        <StoreTab items={storeItems} startItemId={storeStartId} listLang={shelfLang} userLang={userLang} />
      ) : tab === "members" ? (
        <MembersTab
          list={list}
          members={members}
          userId={user?.id ?? ""}
          lang={lang}
          onApprove={async (uid) => {
            setMembers(prev => prev.map(x => x.user_id === uid ? { ...x, status: "active" as const } : x));
            try { await approveMember(listId, uid); } catch (err) { console.error("[approveMember]", err); setSaveFailed(true); }
            refresh();
          }}
          onReject={async (uid) => {
            setMembers(prev => prev.filter(x => x.user_id !== uid));
            try { await rejectMember(listId, uid); } catch (err) { console.error("[rejectMember]", err); setSaveFailed(true); }
            refresh();
          }}
          onRemove={(uid) => {
            setMembers(prev => prev.filter(x => x.user_id !== uid));
            removeMember(listId, uid).catch(err => { console.error("[removeMember]", err); setSaveFailed(true); refresh(); });
          }}
        />
      ) : (
        <>
          {/* Fixed: compact progress + filters. Only the categories scroll. */}
          <div className="shrink-0 px-4 pb-2">
            <div className="flex items-baseline justify-between text-[13px]">
              <span className="text-text-soft">
                {t(lang, "inCart").replace("{done}", String(counts.bought)).replace("{total}", String(progressTotal))}
              </span>
              <span className="font-semibold tabular-nums" style={{ color: "var(--color-accent-ink)" }}>{progressPct}%</span>
            </div>
            <div className="mt-1.5 h-[5px] rounded-full overflow-hidden" style={{ background: "color-mix(in srgb, var(--color-text) 8%, transparent)" }}>
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${progressPct}%`, background: "var(--color-accent)" }} />
            </div>
          </div>
          <div className="shrink-0 flex gap-1.5 px-3 pb-2" role="tablist">
            {filters.map(f => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(f.id)}
                  className="flex-1 min-w-0 min-h-[44px] rounded-full text-[12.5px] leading-tight font-semibold px-1.5 cursor-pointer transition-colors"
                  style={{
                    background: active ? "var(--color-accent-soft)" : "var(--color-card)",
                    color: active ? "var(--color-accent-ink)" : "var(--color-text-soft)",
                  }}
                >
                  {f.label} {counts[f.id]}
                </button>
              );
            })}
          </div>

          <main className="flex-1 overflow-y-auto px-3 pb-4" onPointerDown={waitToLeave} onScroll={waitToLeave}>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <p className="text-text-muted animate-pulse">{t(lang, "translating")}</p>
              </div>
            ) : items.length === 0 && filter === "pending" ? (
              <div className="flex flex-col items-center justify-center min-h-full pb-10 text-center px-6 gap-5">
                <p className="text-[20px] font-bold text-text">{t(lang, "emptyList")}</p>
                <button type="button" onClick={ro(() => setShowAdd(true))} aria-label={t(lang, "addFirstProduct")}
                  className="first-add w-24 h-24 rounded-[28px] flex items-center justify-center text-on-accent cursor-pointer"
                  style={{ background: "var(--color-accent)" }}>
                  <IconPlus size={52} strokeWidth={2.6} />
                </button>
                <p className="text-[16px] text-text-soft max-w-[280px]">{t(lang, "addFirstProduct")}</p>
              </div>
            ) : categoryGroups.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center px-6">
                <div className="text-5xl mb-3 opacity-40">{filter === "pending" && items.length > 0 && !counts.unavailable ? "🎉" : "🛒"}</div>
                <p className="text-text-soft font-medium">
                  {filter !== "pending" ? t(lang, "emptyFilter") : counts.unavailable ? t(lang, "onlyUnavailable").replace("{n}", String(counts.unavailable)) : t(lang, "allBought")}
                </p>
              </div>
            ) : (
              categoryGroups.map(group => {
                const collapsed = collapsedCategories.has(group.key);
                return (
                  <section key={group.key} className="mb-3">
                    {group.key !== "all" && <button
                      onClick={() => toggleCategory(group.key)}
                      aria-expanded={!collapsed}
                      className="w-full min-h-[44px] flex items-center gap-2 px-1 cursor-pointer"
                    >
                      <span className="text-[14px] font-bold truncate" style={{ color: "var(--color-accent-ink)" }}>{group.name}</span>
                      {group.nameMine && (
                        <span className="text-[12px] truncate" style={{ color: "var(--color-secondary-name)" }}>{group.nameMine}</span>
                      )}
                      <span className="flex-1" />
                      <span className="text-[12px] text-text-muted tabular-nums">{group.items.length}</span>
                      <IconChevronDown size={18} className={`text-text-muted transition-transform ${collapsed ? "-rotate-90" : ""}`} />
                    </button>}
                    {(!collapsed || group.key === "all") && (
                      <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
                        {group.items.map(item => (
                          <ItemRow key={item.id} item={item} listLang={shelfLang} userLang={userLang} onToggle={ro(tick)} onOpen={openItem} />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })
            )}
            {filter === "bought" && !loading && (
              <BoughtHistory purchases={listPurchases} listLang={shelfLang} userLang={userLang} lang={lang}
                pendingKeys={pendingKeys} listedItemIds={listedItemIds} onAddAgain={p => void addAgain(p)} />
            )}
          </main>
        </>
      )}

      {saveFailed > 0 && (
        <div role="alert" className="fixed left-3 right-3 z-[60] mx-auto max-w-[460px] rounded-xl px-4 py-3 text-[15px] font-semibold shadow-lg"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 60px)", background: "var(--color-danger-strong)", color: "#fff" }}>
          {t(lang, "saveFailed")}
        </div>
      )}

      {stillBought && !showAdd && !itemId && (
        <div role="status" className="shrink-0 mx-3 mb-2 pl-4 pr-1 min-h-[52px] rounded-xl flex items-center gap-2 bg-card border border-border-light">
          <span className="flex-1 min-w-0 truncate text-[15px] font-semibold text-text">
            <span style={{ color: "var(--color-success)" }}>✓ </span>{t(lang, "boughtToast").replace("{name}", capitalize(stillBought.name))}
          </span>
          <button type="button" onClick={() => void tick(stillBought.id, false)}
            className="shrink-0 min-h-[44px] px-4 rounded-lg text-[15px] font-bold cursor-pointer" style={{ color: "var(--color-accent-ink)" }}>
            {t(lang, "undo")}
          </button>
        </div>
      )}

      <BottomNav tab={tab} onLanded={() => setWasEmpty(false)}
        plus={loading || tab !== "list" || searching || filter !== "pending" ? "still" : !items.length || (wasEmpty && showAdd) ? "hidden" : wasEmpty ? "landing" : "still"} onTab={openTab} onAdd={ro(() => setShowAdd(true))} lang={lang} pendingCount={pendingMembers.length} />

      {user && (
        <AddItemSheet
          open={showAdd}
          onClose={() => setShowAdd(false)}
          listId={listId}
          items={items}
          userLang={userLang}
          shelfLang={shelfLang}
          userId={user.id}
          userName={user.name}
          onPutBack={(item, amount) => {
            void handleSetUnavailable(item.id, false);
            if (amount.qty) void handleUpdate(item.id, amount);
          }}
          onSaveFailed={() => setSaveFailed(true)}
          onItemAdded={(newItem) => {
            if (newItem && user) {
              logItemHistory({
                itemId: newItem.id,
                eventType: "created",
                icon: "➕",
                description: `${user.name} añadió ${newItem.original} a la lista`,
                byUserId: user.id,
                byUserName: user.name,
              }).catch(err => console.error("[logItemHistory:created]", err));
            }
          }}
        />
      )}

      {/* Item detail modal */}
      <ItemDetail
        item={editingItem}
        open={editingItem !== null}
        onClose={closeItem}
        listName={list?.name}
        userLang={userLang}
        shelfLang={shelfLang}
        countryFlag={countryFlag}
        listCountry={list?.country || user?.country || ""}
        onUpdate={ro(handleUpdate)}
        onDelete={ro(handleDelete)}
        onShowStore={showInStore}
        onSetUnavailable={ro(handleSetUnavailable)}
        readOnly={readOnly}
        onReadOnly={nudge}
      />

      <ListMenu
        open={showMenu}
        onClose={() => setShowMenu(false)}
        lang={lang}
        sortByCategory={sortByCategory}
        onToggleSort={toggleSort}
        boughtCount={counts.bought}
        onClearBought={ro(clearBought)}
        onArchive={async () => {
          // Personal: hides the list from my home only.
          try { await archiveList(listId, true); } catch (err) { console.error("[archiveList]", err); }
          go({ page: "lists", view: "home" }, { replace: true });
        }}
        onSettings={() => setShowSettings(true)}
        onMostBought={() => setShowTop(true)}
      />

      {user && (
        <TopProductsSheet open={showTop} onClose={() => setShowTop(false)} listId={listId} userId={user.id}
          listLang={shelfLang} userLang={userLang} lang={lang} pendingKeys={pendingKeys} onAdd={ro(addAgain)} />
      )}

      <ShareSheet
        open={showShare}
        onClose={() => setShowShare(false)}
        list={list}
        items={storeItems}
        listLang={shelfLang}
        userLang={userLang}
        isOwner={isOwner}
        onRequireApproval={(v) => changeList({ require_approval: v })}
      />

      <ListSettingsSheet
        open={showSettings}
        onClose={() => setShowSettings(false)}
        list={list}
        lang={lang}
        userCountry={user?.country ?? ""}
        isOwner={isOwner}
        onChange={changeList}
        onDeleteOrLeave={async () => {
          try { if (user) await exitList(listId, user.id); } catch (err) {
            if (!isGone(err)) { // gone already: nothing left to do
              console.error("[exitList]", err);
              setShowSettings(false);
              setSaveFailed(true);
              return;
            }
          }
          removeCache(`list:${listId}`);
          // Closing the sheet goes back one entry; leave for home once it has
          // (navigating at once, that back returned to the deleted list).
          closeThenGo(() => setShowSettings(false), () => goBackOut(r => r.page === "list" && r.listId === listId, { page: "lists", view: "home" }));
        }}
      />

      {/* Import receipt modal */}
      {user && (
        <ImportReceiptModal
          open={showImportReceipt}
          onClose={() => setShowImportReceipt(false)}
          listId={listId}
          items={items}
          userLang={userLang}
          shelfLang={shelfLang}
          userId={user.id}
          userName={user.name}
          onApplied={() => refresh()}
        />
      )}
    </div>
  );
}
