import { useState, useMemo, useEffect, useCallback, useRef, useSyncExternalStore, lazy, Suspense } from "react";
import { useThemeView } from "../lib/themeStore";
import { useAuth } from "../hooks/useAuth";
import { useListDetail, exitList, approveMember, rejectMember, removeMember, updateList, archiveList } from "../hooks/useList";
import { useShopping } from "../hooks/useShopping";
import { useAisles } from "../hooks/useAisles";
import { translateProduct } from "../lib/translate";
import { getEnabledLangs } from "../lib/langConfig";
import { forgetShared, sharedRecipe } from "../lib/sharedRecipe";
import AisleSheet from "../components/list/AisleSheet";
import { isUnsent } from "../lib/outbox";
import { nameList, shoppingText } from "../lib/people";
import { forgetWanted, forText, wantsAccounts } from "../lib/accounts";
import ShoppingQuestion from "../components/list/ShoppingQuestion";
import { useSavedChanges } from "../hooks/useSavedChanges";
import { IS_DEMO, isGone } from "../lib/pocketbase";
import { canKeep, dropNew, forgetKept, isWaiting, keepAndSend, onlyInMemory, onSentLater, settled, watchWaiting } from "../lib/outbox";
import { updateItem, deleteItem, addItemKept } from "../hooks/useItems";
import { usePurchases, productKeyOf, type Purchase } from "../hooks/usePurchases";
import BoughtHistory from "../components/list/BoughtHistory";
import UsualProducts from "../components/list/UsualProducts";
import TopProducts from "../components/list/TopProducts";
import { getCountryCurrency, logItemChanges } from "../lib/itemData";
import { amountOf, t } from "../data/i18n";
import { CATEGORY_ORDER } from "../data/categories";
import { getCountryFlag } from "../data/countries";
import { capitalize, listLangOf, categoryNames, primaryName, secondaryName, substituteText } from "../lib/names";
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
import { nextStep, startTour } from "../lib/tour";
import { asked, tooSoon } from "../lib/doubleTap";
import { flyToBought } from "../lib/onScreen";
import type { ProductPane } from "../components/items/ProductOptions";
import { removeCache } from "../lib/deviceCache";
import Tour from "../components/ui/Tour";
import StoreTab from "../components/list/StoreTab";
import MembersTab from "../components/list/MembersTab";
import JoinListModal from "../components/lists/JoinListModal";
import ShareSheet from "../components/list/ShareSheet";
import ListMenu from "../components/list/ListMenu";
import ListSettingsSheet from "../components/list/ListSettingsSheet";
import ImportReceiptModal from "../components/receipts/ImportReceiptModal";
import { IconBack, IconCamera, IconChevronDown, IconClose, IconMore, IconPlus, IconSearch } from "../components/ui/icons";

// With the words of recipes in every language: only when it is opened.
const RecipesSheet = lazy(() => import("../components/list/RecipesSheet"));
const AccountsSheet = lazy(() => import("../components/accounts/AccountsSheet"));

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
  // My own order, if I have given one; what isn't in it goes last.
  const { order: aisles, setOrder: setAisles } = useAisles(listId, user?.id ?? "");
  const byAisle = useMemo(() => {
    if (!aisles) return byBuying;
    const at = (c: string) => { const i = aisles.indexOf(c); return i < 0 ? aisles.length : i; };
    return (a: string, b: string) => at(a) - at(b) || byBuying(a, b);
  }, [aisles, byBuying]);
  const [showAisles, setShowAisles] = useState(false);
  // null: closed; "" or the link it opens with (sent from another app).
  const [recipes, setRecipes] = useState<string | null>(() => sharedRecipe() || null);
  useEffect(forgetShared, []);
  // "split": straight to sharing out a shopping.
  const [accounts, setAccounts] = useState<"open" | "split" | null>(() => (wantsAccounts(listId) ? "open" : null));
  useEffect(forgetWanted, []);
  // The usual ones of a supermarket, and whatever this list has had.
  const aisleList = useMemo(() => showAisles
    ? [...new Set([...CATEGORY_ORDER.slice(0, 10), ...(aisles ?? []), ...items.map(i => i.category || "other"), ...listPurchases.map(p => p.category || "other")])].sort(byAisle)
    : [], [showAisles, aisles, items, listPurchases, byAisle]);
  const listedItemIds = useMemo(() => new Set(items.map(i => i.id)), [items]);
  const pendingKeys = useMemo(() => new Set(items.filter(i => !i.checked && !i.unavailable).map(productKeyOf)), [items]);
  const listedKeys = useMemo(() => new Set(items.filter(i => !i.checked).map(productKeyOf)), [items]);
  // "Add again" from the history or "Most bought".
  const addAgain = async (p: Purchase) => {
    if (!user) return;
    try {
      const created = await addItemKept({
        listId, original: p.original, translations: p.translations, category: p.category || "other",
        qty: p.qty || "", unit: p.unit || "", note: "", addedBy: user.id, addedByName: user.name,
      });
      setItems(prev => (prev.some(i => i.id === created.id) ? prev : [...prev, created]));
    } catch (err) {
      console.error("[addAgain]", err);
      setSaveFailed(true);
    }
  };

  const created = user?.created_at;
  useEffect(() => { if (created) startTour(created); }, [created]);

  const editingItem = itemId ? items.find(i => i.id === itemId) ?? null : null;
  const listRoute = { page: "list" as const, listId, tab: "list" as const };
  const closeItem = () => goBack(listRoute);
  // Product the Store tab opens on ("Mostrar en la tienda").
  const [storeStartId, setStoreStartId] = useState<string | null>(null);
  // …filling the screen ("Mostrar en la tienda"), not just open on it.
  const [storeShow, setStoreShow] = useState(false);
  const [showScan, setShowScan] = useState(false);
  // One of the product's screens, opened from the Store tab.
  const [startPane, setStartPane] = useState<{ id: string; pane: ProductPane } | null>(null);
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

  // Who is buying right now, and what is added meanwhile.
  const shopping = useShopping(listId, user?.id ?? "");
  const { on: buying, mine: myShopping, seen: seenNews, finish: finishBuying, alive: stillBuying } = shopping;
  const nameOf = (id: string) => members.find(m => m.user_id === id && m.status === "active")?.user_name ?? "";
  const buyers = shopping.others.filter(s => nameOf(s.user_id));
  const buyersText = shoppingText(buyers.map(s => nameOf(s.user_id)), lang);
  // Added by others since I last looked (told until I look).
  const news = buying && myShopping
    ? shown.filter(i => i.added_by !== user?.id && !i.checked && !i.unavailable && i.created_at > myShopping.seen_at) : [];
  const shared = members.some(m => m.status === "active" && m.user_id !== user?.id);
  // Accounts between them, where an owner has turned them on.
  const splits = !!list?.split_costs && !IS_DEMO;
  const people = useMemo(() => members.filter(m => m.status === "active").map(m => ({ id: m.user_id, name: m.user_name || "?" })), [members]);
  // "I'll get it", for 24 h, while it is still to buy.
  const claimOf = (i: Item) => {
    if (!i.claimed_by || i.checked || i.unavailable || !i.claimed_at || Date.now() - new Date(i.claimed_at.replace(" ", "T")).getTime() > 24 * 3600_000) return null;
    const mine = i.claimed_by === user?.id, name = nameOf(i.claimed_by);
    return mine || name ? { mine, name } : null; // no longer in the list
  };
  const claimProps = (i: Item) => {
    const c = claimOf(i);
    return c ? { claim: c.mine ? t(lang, "claimMine") : t(lang, "claimBy").replace("{name}", c.name), claimMine: c.mine } : {};
  };
  const tagOf = (i: Item) => {
    if (i.unavailable && i.substitute) return `↪ ${t(lang, "substituteLine").replace("{name}", substituteText(i, shelfLang, userLang))}`;
    if (i.checked || i.unavailable) return undefined;
    if (i.added_by !== user?.id) return buying && myShopping && i.created_at > myShopping.started_at ? t(lang, "newBy").replace("{name}", i.added_by_name) : undefined;
    const by = buyers.filter(s => i.created_at > s.started_at && i.created_at <= s.seen_at);
    return by.length && !isUnsent(i.id) ? `👁 ${t(lang, "seenBy").replace("{names}", nameList(by.map(s => nameOf(s.user_id)), lang))}` : undefined;
  };
  const newsCount = useRef(0);
  useEffect(() => {
    if (news.length > newsCount.current) navigator.vibrate?.(200);
    newsCount.current = news.length;
  }, [news.length]);
  const newsText = () => {
    const names = news.slice(0, 3).map(i => i.translations?.[userLang] || i.original).join(", ") + (news.length > 3 ? ` +${news.length - 3}` : "");
    const one = news.every(i => i.added_by === news[0].added_by);
    return t(lang, one ? "addedNew" : "addedNewMany").replace("{name}", news[0].added_by_name).replace("{items}", names);
  };
  // All bought for a while: finished.
  const allDone = buying && items.length > 0 && !counts.pending;
  useEffect(() => {
    if (!allDone) return;
    const id = setTimeout(finishBuying, 10 * 60_000);
    return () => clearTimeout(id);
  }, [allDone, finishBuying]);
  // Adding or buying? Asked on entering a list shared with someone (and on
  // coming back to it after a while), if there is anything to buy.
  const doingKey = `babelcart_doing_${user?.id ?? "anon"}_${listId}`;
  const [doing, setDoing] = useState<"unknown" | "asking" | "said">("unknown");
  const canAsk = doing === "unknown" && !loading && shopping.loaded && members.length > 0 && tab === "list" && !itemId;
  const worthAsking = !buying && !adminMode && counts.pending > 0 && shared;
  useEffect(() => {
    if (!canAsk) return;
    let lately = false;
    try { lately = Date.now() - Number(localStorage.getItem(doingKey) ?? 0) < 30 * 60_000; } catch { /* ask */ }
    const inTour = !!nextStep({ add: true, tick: true, open: true, store: true, menu: true });
    setDoing(worthAsking && !lately && !inTour ? "asking" : "said");
  }, [canAsk, worthAsking, doingKey]);
  const said = (buy: boolean) => {
    try { localStorage.setItem(doingKey, String(Date.now())); } catch { /* asked again next time */ }
    setDoing("said");
    if (buy) shopping.start();
  };
  useEffect(() => {
    let left = 0;
    const onChange = () => {
      if (document.visibilityState === "hidden") left = Date.now();
      else if (left && Date.now() - left > 30 * 60_000) setDoing(d => (d === "said" ? "unknown" : d));
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  // Just ticked: the row stays a moment where it was, crossed out, before it
  // goes to "Bought" (vanishing at once looked like it had been deleted), and
  // a notice says where it went and can undo it.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [justBought, setJustBought] = useState<{ id: string; name: string; unavailable?: boolean } | null>(null);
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
    const id = setTimeout(() => setJustBought(null), 15_000);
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
    const order = [...CATEGORY_ORDER, ...Object.keys(grouped).filter(c => !CATEGORY_ORDER.includes(c))].sort(byAisle);
    return order.filter(cat => grouped[cat]?.length).map(cat => {
      const names = categoryNames(cat, shelfLang, userLang);
      return { key: cat, name: names.primary, nameMine: names.secondary, items: sortByImportance(grouped[cat]) };
    });
  }, [shown, inFilter, shelfLang, userLang, sortByCategory, byAisle]);

  // Store tab (3.7): pending items in the same order as the list.
  const storeItems = useMemo(() => {
    const pending = sortByImportance(shown.filter(i => statusOf(i) === "pending"));
    if (!sortByCategory) return pending;
    return [...pending].sort((a, b) => byAisle(a.category || "other", b.category || "other"));
  }, [shown, sortByCategory, byAisle]);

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
  // When, so that a second one stays its own ten seconds.
  const [saveFailed, setFailedAt] = useState(0);
  const setSaveFailed = useCallback((failed: boolean) => setFailedAt(failed ? Date.now() : 0), []);
  useEffect(() => {
    if (!saveFailed) return;
    const id = setTimeout(() => setSaveFailed(false), 10_000);
    return () => clearTimeout(id);
  }, [saveFailed, setSaveFailed]);
  const { change, send } = useSavedChanges(items, setItems, refresh, useCallback(() => setSaveFailed(true), [setSaveFailed]));

  const waiting = useSyncExternalStore(watchWaiting, isWaiting);
  // Ticks, quantities and notes are kept on this device until they are sent
  // (lib/outbox.ts). null: not one of those, it has to be saved now.
  const keep = useCallback(async (itemId: string, changes: Partial<Item>) => {
    const item = items.find(i => i.id === itemId);
    if (IS_DEMO || !item || !canKeep(changes, itemId)) return null;
    setItems(prev => prev.map(i => (i.id === itemId ? { ...i, ...changes } : i)));
    const result = await keepAndSend(item, changes);
    if (result === "failed") setSaveFailed(true);
    if (result === "failed" || result === "gone") void refresh();
    return result;
  }, [items, setItems, refresh, setSaveFailed]);
  useEffect(() => onSentLater((id, refused) => { if (id === listId) { if (refused) setSaveFailed(true); void refresh(); void reloadPurchases(); } }), [listId, refresh, reloadPurchases, setSaveFailed]);

  const handleToggle = useCallback(async (itemId: string, checked: boolean) => {
    navigator.vibrate?.(10);
    // Buying a "No hay" item takes it out of "No hay" (the server does the same).
    const changes = {
      checked, checked_at: checked ? new Date().toISOString() : null,
      ...(checked ? { unavailable: false, unavailable_at: null } : {}),
    };
    const result = await keep(itemId, changes) ?? (await change(itemId, changes, () => updateItem(itemId, changes)) ? "saved" : "failed");
    if (result !== "saved") return;
    // The server has logged (or undone) the purchase: read the log again,
    // once for a burst of ticks.
    if (purchaseTimer.current) clearTimeout(purchaseTimer.current);
    purchaseTimer.current = setTimeout(() => { void reloadPurchases(); }, 2000);
  }, [keep, change, reloadPurchases]);

  // Ticking by hand, with its notice.
  const tick = useCallback((id: string, checked: boolean) => {
    // The second tap of a double tap.
    if (lastTick.current.id === id && Date.now() - lastTick.current.at < 350) return;
    lastTick.current = { id, at: Date.now() };
    waitToLeave();
    stillBuying();
    if (checked) {
      const item = items.find(i => i.id === id);
      setLeaving(prev => new Set(prev).add(id));
      // Once it has been seen crossed out.
      setTimeout(() => flyToBought(id), 200);
      if (item) setJustBought({ id, name: item.translations?.[userLang] || item.original });
    } else {
      setJustBought(prev => (prev?.id === id ? null : prev));
    }
    return handleToggle(id, checked);
  }, [handleToggle, items, userLang, waitToLeave, stillBuying]);
  // Not when it couldn't be saved, or someone has unticked or deleted it.
  const stillBought = justBought && items.some(i => i.id === justBought.id && (justBought.unavailable ? i.unavailable : i.checked)) ? justBought : null;

  // …and what to take instead, when there isn't any.
  const instead = stillBought?.unavailable ? items.find(i => i.id === stillBought.id && i.substitute) : undefined;

  const handleUpdate = useCallback(async (
    itemId: string,
    updates: Partial<Pick<Item, "qty" | "unit" | "note" | "photo" | "important" | "original" | "translations" | "brand" | "checked_at" | "substitute" | "substitute_tr" | "claimed_by" | "claimed_at" | "for_users">>,
  ) => {
    const kept = await keep(itemId, updates);
    if (kept) return kept !== "failed" && kept !== "gone";
    const prevItem = items.find(i => i.id === itemId);
    if (!await change(itemId, updates, () => updateItem(itemId, updates))) return false;
    if (prevItem) logItemChanges(itemId, prevItem, updates);
    return true;
  }, [keep, change, items]);

  const handleDelete = useCallback(async (deletedId: string) => {
    const before = items.find(i => i.id === deletedId);
    setItems(prev => prev.filter(i => i.id !== deletedId));
    if (itemId === deletedId) goBack(listRoute);
    if (dropNew(deletedId)) return true;
    const deleted = await send(async () => {
      try { await settled(deletedId); await deleteItem(deletedId); } catch (err) {
        if (!isGone(err)) throw err; // gone: someone else deleted it first
      }
    });
    if (deleted) forgetKept(deletedId);
    if (!deleted && before) setItems(prev => (prev.some(i => i.id === deletedId) ? prev : [...prev, before]));
    return deleted;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listRoute is derived from listId
  }, [items, setItems, itemId, listId, send]);


  // "No hay": out of stock. Marking it takes the item out of the cart; the
  // server stamps unavailable_at and applies the list's policy later.
  const handleSetUnavailable = useCallback(async (itemId: string, unavailable: boolean) => {
    const changes = {
      unavailable, unavailable_at: unavailable ? new Date().toISOString() : null,
      ...(unavailable ? { checked: false, checked_at: null } : {}),
    };
    if (await keep(itemId, changes) === null) await change(itemId, changes, () => updateItem(itemId, changes));
  }, [keep, change]);

  // By hand, with its notice: it leaves the list it was in.
  const markUnavailable = useCallback((id: string, unavailable: boolean) => {
    const item = items.find(i => i.id === id);
    // The double tap on "No hay" would land on "I'll take it".
    if (unavailable && item?.substitute) asked();
    if (unavailable && item) setJustBought({ id, unavailable, name: item.translations?.[userLang] || item.original });
    else setJustBought(prev => (prev?.id === id ? null : prev));
    return handleSetUnavailable(id, unavailable);
  }, [handleSetUnavailable, items, userLang]);

  // There wasn't any, and I take what the list says instead: into the cart.
  const takeSubstitute = async (item: Item) => {
    if (!user || !item.substitute || tooSoon()) return;
    const name = item.substitute;
    setJustBought(null);
    const found = await translateProduct(name, getEnabledLangs(), userLang, shelfLang).catch(() => null);
    const translations = found?.translations ?? item.substitute_tr ?? { [userLang]: name };
    const key = productKeyOf({ original: name, translations });
    const changes = { checked: true, checked_at: new Date().toISOString() };
    const there = items.find(i => statusOf(i) === "pending" && productKeyOf(i) === key);
    if (there) { void tick(there.id, true); return; }
    try {
      const made = await addItemKept({
        listId, original: name, translations, category: found && found.category !== "other" ? found.category : item.category || "other",
        qty: item.qty || "", unit: item.unit || "", note: amountOf(item, userLang).split(" + ").slice(1).map(x => `+ ${x}`).join(" "), addedBy: user.id, addedByName: user.name,
      });
      setItems(prev => [...prev.filter(i => i.id !== made.id), { ...made, ...changes }]);
      setJustBought({ id: made.id, name: made.translations?.[userLang] || made.original });
      stillBuying();
      if (IS_DEMO) await updateItem(made.id, changes);
      else if (await keepAndSend(made, changes) === "saved") setTimeout(() => { void reloadPurchases(); }, 2000);
    } catch (err) {
      console.error("[takeSubstitute]", err);
      setSaveFailed(true);
    }
  };

  // "Borrar comprados". With the "next_trip" policy it also closes the
  // shopping trip: "No hay" items go back to "to buy".
  const clearBought = async () => {
    const gone = await Promise.all(items.filter(i => statusOf(i) === "bought").map(i => handleDelete(i.id)));
    if (gone.every(Boolean) && list?.unavailable_policy === "next_trip") {
      items.filter(i => i.unavailable).forEach(i => handleSetUnavailable(i.id, false));
    }
  };

  // The detail is a screen of its own (#/list/ID/item/ITEM): Back closes it.
  const openItem = useCallback((item: Item) => {
    setStartPane(null);
    go({ page: "list", listId, tab: "list", itemId: item.id });
  }, [listId]);
  // From the Store tab, which is still on that product when coming back.
  const openPane = (item: Item, pane: ProductPane) => {
    setStoreStartId(item.id);
    setStoreShow(false);
    setStartPane({ id: item.id, pane });
    go({ page: "list", listId, tab: "list", itemId: item.id });
  };

  const closeSearch = () => {
    setSearching(false);
    setSearchQuery("");
  };
  // Back closes the search instead of leaving the list.
  useBackToClose(searching, closeSearch);

  const openTab = (next: ListTab) => {
    setStoreShow(false);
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

  // What was added while I'm buying: straight to it.
  const showNews = () => {
    const first = news[0];
    if (!first) return;
    seenNews(news.reduce((max, i) => (i.created_at > max ? i.created_at : max), ""));
    setSearching(false);
    setSearchQuery("");
    setFilter("pending");
    const folded = first.category || "other";
    if (collapsedCategories.has(folded)) toggleCategory(folded);
    if (tab !== "list") openTab("list");
    setTimeout(() => document.querySelector(`[data-item="${first.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 400);
  };
  const showInStore = (item: Item) => {
    setStoreStartId(item.id);
    setStoreShow(true);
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
    <div inert={editingItem !== null} className="fixed inset-0 bg-bg flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      {/* Top bar — becomes a search field in search mode (3.1.1) */}
      <header className="shrink-0 min-h-14 flex items-center gap-0.5 px-1.5">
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
                className="w-full h-11 pl-3.5 pr-11 rounded-full bg-card border border-border-light text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent"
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
            <h1 className={`flex-1 min-w-0 line-clamp-2 break-words leading-[1.15] ${(list?.name.length ?? 0) > 9 ? "text-[16px]" : "text-[20px]"} font-bold text-text px-1`}>{list?.name ?? "…"}</h1>
            {/* With bigger letters these stay the same size: the name needs the room. */}
            <div className="shrink-0 flex items-center gap-0.5" style={{ zoom: "calc(1 / var(--letters, 1))" }}>
            <button onClick={() => setSearching(true)} className={iconBtn} aria-label={t(lang, "search")}><IconSearch size={22} /></button>
            <button onClick={ro(() => setShowImportReceipt(true))} className={iconBtn} aria-label={t(lang, "importReceipt")}><IconCamera size={22} /></button>
            <button data-tour="menu" onClick={() => setShowMenu(true)} className={iconBtn} aria-label={t(lang, "more")} aria-haspopup="menu"><IconMore size={22} /></button>
            </div>
          </>
        )}
      </header>
      {/* Admin mode: an admin working in a list they are not a member of. */}
      {adminMode && (
        <div className="shrink-0 mx-3 mb-1 px-3 py-1.5 rounded-lg text-[13px] font-semibold text-center"
          style={{ background: "color-mix(in srgb, var(--color-accent) 14%, transparent)", color: "var(--color-accent-ink)" }}>
          🛡️ {t(lang, readOnly ? "adminReadOnlyBanner" : "adminModeBanner")}
          {roNudge && <div className="font-normal mt-0.5">{t(lang, "adminReadOnlyHint")}</div>}
        </div>
      )}

      {!searching && (buying || buyersText) && (
        <div role="status" className="shrink-0 mx-3 mb-2 pl-3 pr-1 min-h-[44px] rounded-xl flex items-center gap-2 text-[15px] leading-tight"
          style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>
          <span className="flex-1 min-w-0 py-1.5 break-words">
            <b>🛒 {buying ? t(lang, "shoppingMe") : buyersText}</b>
            <span className="block text-[14px]">{buying ? buyersText : t(lang, "shoppingAddNow")}</span>
          </span>
          {buying && (
            <button type="button" onClick={finishBuying} className="shrink-0 min-h-[44px] px-3 rounded-lg text-[15px] font-bold underline cursor-pointer">{t(lang, "shoppingEnd")}</button>
          )}
        </div>
      )}

      {waiting && (
        <p role="status" className="shrink-0 mx-3 mb-1 px-3 py-2 rounded-lg text-[14px] font-semibold bg-card border border-border-light text-text">
          📡 {t(lang, onlyInMemory() ? "offlineNoRoom" : "offlineKept")}
        </p>
      )}

      {searching ? (
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {searchQuery.trim() && (
            <div className="text-[13px] text-text-muted px-1 pt-1 pb-2">
              {searchResults.length === 0
                ? t(lang, "noSearchResults")
                : `${searchResults.length} ${searchResults.length === 1 ? t(lang, "result") : t(lang, "results")}`}
            </div>
          )}
          {searchResults.length > 0 && (
            <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
              {searchResults.map(item => (
                <ItemRow key={item.id} item={item} listLang={shelfLang} userLang={userLang} query={searchQuery} tag={tagOf(item)} {...claimProps(item)} forWho={splits ? forText(item.for_users, people, user?.id ?? "", lang) : undefined} onToggle={ro(tick)} onOpen={openItem} />
              ))}
            </div>
          )}
        </div>
      ) : tab === "store" ? (
        <StoreTab items={storeItems} startItemId={storeStartId} startShowing={storeShow} listLang={shelfLang} userLang={userLang}
          onBought={ro((id: string) => void tick(id, true))} onUnavailable={ro((id: string) => void markUnavailable(id, true))} onOption={openPane} />
      ) : tab === "members" ? (
        <MembersTab
          list={list}
          members={members}
          userId={user?.id ?? ""}
          lang={lang}
          onInvite={() => setShowShare(true)}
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
            <div role="progressbar" aria-valuenow={progressPct} aria-label={t(lang, "tabList")} className="mt-1.5 h-[5px] rounded-full overflow-hidden" style={{ background: "color-mix(in srgb, var(--color-text) 8%, transparent)" }}>
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${progressPct}%`, background: "var(--color-accent)" }} />
            </div>
          </div>
          <div className="shrink-0 flex gap-1.5 px-3 pb-2" role="radiogroup" aria-label={t(lang, "tabList")}>
            {filters.map(f => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  data-fly={f.id}
                  role="radio"
                  aria-checked={active}
                  onClick={() => setFilter(f.id)}
                  className="relative flex-auto min-w-0 min-h-[44px] rounded-full text-[13px] leading-tight font-semibold px-1.5 cursor-pointer transition-colors"
                  style={{
                    background: active ? "var(--color-accent-soft)" : "var(--color-card)",
                    color: active ? "var(--color-accent-ink)" : "var(--color-text-soft)",
                  }}
                >
                  {f.label}{f.id !== "unavailable" && ` ${counts[f.id]}`}
                  {f.id === "unavailable" && counts.unavailable > 0 && (
                    <span role="img" aria-label={`${t(lang, "notHere")}: ${counts.unavailable}`}
                      className="absolute -top-1.5 -right-1 min-w-[20px] h-[20px] px-1 rounded-full bg-[var(--color-danger-strong)] text-white text-[13px] font-bold flex items-center justify-center">
                      {counts.unavailable}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <main className="flex-1 overflow-y-auto px-3 pb-4" onPointerDown={waitToLeave} onScroll={waitToLeave}>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <p role="status" className="text-text-muted animate-pulse">{t(lang, "loading")}</p>
              </div>
            ) : items.length === 0 && filter === "pending" ? (
              <div className="flex flex-col items-center justify-center min-h-full pb-10 text-center px-6 gap-5">
                <p className="text-[20px] font-bold text-text">{t(lang, "emptyList")}</p>
                <button type="button" data-tour="add" onClick={ro(() => setShowAdd(true))} aria-label={t(lang, "addFirstProduct")}
                  className="first-add w-24 h-24 rounded-[28px] flex items-center justify-center text-on-accent cursor-pointer"
                  style={{ background: "var(--color-accent)" }}>
                  <IconPlus size={52} strokeWidth={2.6} />
                </button>
                <p className="text-[16px] text-text-soft max-w-[280px]">{t(lang, "addFirstProduct")}</p>
              </div>
            ) : filter === "unavailable" && !counts.unavailable ? null : categoryGroups.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center px-6">
                <div className="text-5xl mb-3 opacity-40">{filter === "pending" && items.length > 0 && !counts.unavailable ? "🎉" : "🛒"}</div>
                <p className="text-text-soft font-medium">
                  {filter !== "pending" ? t(lang, "emptyFilter") : counts.unavailable ? t(lang, "onlyUnavailable").replace("{n}", String(counts.unavailable)) : t(lang, "allBought")}
                </p>
              </div>
            ) : (<>
              {filter === "unavailable" && <h2 className="px-1 pt-1 text-[15px] font-semibold text-text-soft">🚫 {t(lang, "notHere")} <span className="tabular-nums">{counts.unavailable}</span></h2>}
              {categoryGroups.map(group => {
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
                        <span className="text-[13px] truncate" style={{ color: "var(--color-secondary-name)" }}>{group.nameMine}</span>
                      )}
                      <span className="flex-1" />
                      <span className="text-[13px] text-text-muted tabular-nums">{group.items.length}</span>
                      <IconChevronDown size={18} className={`text-text-muted transition-transform ${collapsed ? "-rotate-90" : ""}`} />
                    </button>}
                    {(!collapsed || group.key === "all") && (
                      <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
                        {group.items.map(item => (
                          <ItemRow key={item.id} item={item} listLang={shelfLang} userLang={userLang} tag={tagOf(item)} {...claimProps(item)} forWho={splits ? forText(item.for_users, people, user?.id ?? "", lang) : undefined} onToggle={ro(tick)} onOpen={openItem} />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </>)}
            {/* Only for whoever comes to look for it: under the list it was
                in the way. */}
            {filter === "unavailable" && !loading && user && (
              <>
                {!readOnly && <UsualProducts key={listId} listId={listId} purchases={listPurchases} items={items} listLang={shelfLang} userLang={userLang} onAdd={p => void addAgain(p)} />}
                <TopProducts listId={listId} userId={user.id} listLang={shelfLang} userLang={userLang} lang={lang} listedKeys={listedKeys} onAdd={ro((p: Purchase) => void addAgain(p))} />
              </>
            )}
            {filter === "bought" && !loading && splits && !adminMode && (
              <button type="button" onClick={() => setAccounts("split")} className="w-full min-h-[52px] my-2 px-4 rounded-[14px] text-[16px] font-bold cursor-pointer bg-card border border-border-light text-text">
                💰 {t(lang, "splitTitle")}
              </button>
            )}
            {filter === "bought" && !loading && (
              <BoughtHistory purchases={listPurchases} listLang={shelfLang} userLang={userLang} lang={lang}
                pendingKeys={pendingKeys} listedItemIds={listedItemIds} onAddAgain={ro((p: Purchase) => void addAgain(p))} />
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

      {news.length > 0 && !showAdd && !itemId && (
        <div role="alert" className="shrink-0 mx-3 mb-2 pl-4 pr-1 min-h-[56px] rounded-xl flex items-center gap-2"
          style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
          <span className="flex-1 min-w-0 line-clamp-3 break-words py-2 text-[16px] leading-tight font-bold">{newsText()}</span>
          <button type="button" onClick={showNews} className="shrink-0 min-h-[44px] px-4 rounded-lg text-[16px] font-bold underline cursor-pointer">{t(lang, "see")}</button>
        </div>
      )}

      {stillBought && !showAdd && !itemId && (
        <div role="status" className="shrink-0 mx-3 mb-2 pl-4 pr-1 min-h-[52px] rounded-xl flex flex-wrap items-center gap-x-2 bg-card border border-border-light">
          <span className="flex-1 min-w-0 line-clamp-2 break-words py-1.5 text-[15px] leading-tight font-semibold text-text">
            {stillBought.unavailable ? "🚫 " : <span style={{ color: "var(--color-success)" }}>✓ </span>}{t(lang, stillBought.unavailable ? "unavailableToast" : "boughtToast").replace("{name}", capitalize(stillBought.name))}
          </span>
          <button type="button" onClick={() => void (stillBought.unavailable ? markUnavailable(stillBought.id, false) : tick(stillBought.id, false))}
            className="shrink-0 min-h-[44px] px-4 rounded-lg text-[15px] font-bold cursor-pointer" style={{ color: "var(--color-accent-ink)" }}>
            {t(lang, "undo")}
          </button>
          {instead && (
            <div className="w-full flex items-center gap-2 border-t border-border">
              <span className="flex-1 min-w-0 break-words py-2 text-[16px] leading-tight font-semibold text-text">↪ {t(lang, "substituteLine").replace("{name}", substituteText(instead, shelfLang, userLang))}</span>
              <button type="button" onClick={ro(() => void takeSubstitute(instead))} className="shrink-0 min-h-[44px] my-1.5 mr-1 px-4 rounded-lg text-[15px] font-bold cursor-pointer"
                style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "takeIt")}</button>
            </div>
          )}
        </div>
      )}

      {tab === "list" && !loading && !showAdd && !itemId && !searching && !leaving.size && filter === "pending" && !readOnly && (
        <Tour lang={lang} ready={{ add: true, tick: counts.pending > 0, open: counts.pending > 0, store: items.length > 0, menu: items.length > 0 }} />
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
          onRecipe={link => setRecipes(link)}
          shopperNote={buyersText && `${buyersText}. ${t(lang, "shoppingSoon")}`}
          onItemAdded={(added) => setItems(prev => (prev.some(i => i.id === added.id) ? prev : [...prev, added]))}
          onItemChanged={(id, updates) => setItems(prev => prev.map(i => (i.id === id ? { ...i, ...updates } : i)))}
          onItemRemoved={(id) => setItems(prev => prev.filter(i => i.id !== id))}
        />
      )}

      <ShoppingQuestion open={doing === "asking" && recipes === null && tab === "list" && !itemId} lang={lang} others={buyersText} onAdd={() => said(false)} onBuy={() => said(true)} />

      {/* Item detail modal */}
      <ItemDetail
        item={editingItem}
        open={editingItem !== null}
        startPane={startPane && startPane.id === itemId ? startPane.pane : undefined}
        onClose={closeItem}
        listName={list?.name}
        userLang={userLang}
        shelfLang={shelfLang}
        countryFlag={countryFlag}
        listCountry={list?.country || user?.country || ""}
        onUpdate={ro(handleUpdate)}
        onDelete={ro(handleDelete)}
        onShowStore={showInStore}
        onSetUnavailable={ro(markUnavailable)}
        claim={editingItem && claimOf(editingItem)}
        onClaim={shared && !adminMode && editingItem && statusOf(editingItem) === "pending"
          ? (id, on) => void handleUpdate(id, on ? { claimed_by: user?.id ?? "", claimed_at: new Date().toISOString() } : { claimed_by: "", claimed_at: null }) : undefined}
        people={splits ? people : undefined}
        readOnly={readOnly}
        onReadOnly={nudge}
      />

      <ListMenu
        open={showMenu}
        onClose={() => setShowMenu(false)}
        lang={lang}
        sortByCategory={sortByCategory}
        onToggleSort={toggleSort}
        onAisles={() => setShowAisles(true)}
        onRecipes={adminMode || IS_DEMO ? undefined : () => setRecipes("")}
        onAccounts={splits && !adminMode ? () => setAccounts("open") : undefined}
        onShare={() => setShowShare(true)}
        shopping={buying}
        onShopping={adminMode ? undefined : () => (buying ? finishBuying() : said(true))}
        onArchive={async () => {
          // Personal: hides the list from my home only.
          try { await archiveList(listId, true); } catch (err) { console.error("[archiveList]", err); setSaveFailed(true); return; }
          go({ page: "lists", view: "home" }, { replace: true });
        }}
        onSettings={() => setShowSettings(true)}
      />

      {recipes !== null && !loading && !adminMode && (
        <Suspense fallback={null}>
          <RecipesSheet key={recipes} onClose={() => setRecipes(null)} listId={listId} lang={lang} shared={recipes} onChanged={() => void refresh()} />
        </Suspense>
      )}
      {accounts && splits && !loading && !adminMode && user && (
        <Suspense fallback={null}>
          <AccountsSheet listId={listId} me={user.id} currency={getCountryCurrency(listCountry)} lang={lang} split={accounts === "split"} onClose={() => setAccounts(null)} />
        </Suspense>
      )}
      <AisleSheet open={showAisles} onClose={() => setShowAisles(false)} lang={lang} listLang={shelfLang} categories={aisleList} automatic={!aisles} onChange={setAisles} />

      <ShareSheet
        open={showShare}
        onClose={() => setShowShare(false)}
        list={list}
        items={storeItems}
        listLang={shelfLang}
        userLang={userLang}
        isOwner={isOwner}
        onRequireApproval={(v) => changeList({ require_approval: v })}
        onScan={() => closeThenGo(() => setShowShare(false), () => setShowScan(true))}
      />
      <JoinListModal scan open={showScan} onClose={() => setShowScan(false)}
        onJoined={joined => { if (joined && joined !== listId) go({ page: "list", listId: joined, tab: "list" }); }} />

      <ListSettingsSheet
        open={showSettings}
        onClose={() => setShowSettings(false)}
        list={list}
        lang={lang}
        userCountry={user?.country ?? ""}
        isOwner={isOwner}
        onChange={changeList}
        boughtCount={counts.bought}
        onClearBought={ro(clearBought)}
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
