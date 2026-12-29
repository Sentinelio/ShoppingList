import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { asked, tooSoon } from "../../lib/doubleTap";
import type { Item } from "../../lib/pocketbase";
import { getLangFlag } from "../../data/langs";
import { t, amountOf, formatQtyUnit, localAmount, type TranslationKey } from "../../data/i18n";
import { matchProductEmoji } from "../../lib/emojiMatcher";
import { useItemPrices, useItemComments, useItemHistory } from "../../hooks/useItemData";
import { addItemPrice, updateItemPrice, deleteItemPrice, addItemComment, deleteItemComment, computeItemStats, relativeTime, formatPrice, getCountryCurrency, getCountryPopularStore } from "../../lib/itemData";
import { CURRENCIES, useInMyMoney } from "../../lib/money";
import { comparePrices, isPlain, perText, perUnit, pricedAt } from "../../lib/unitPrice";
import { parseAmount } from "../../lib/qtyParser";
import { useAuth } from "../../hooks/useAuth";
import { isUntranslated } from "../../lib/suggestRank";
import { translateProduct } from "../../lib/translate";
import { getEnabledLangs, getLangDef } from "../../lib/langConfig";
import { getCountryFlag } from "../../data/countries";
import { dictionaryVariants } from "../../lib/dictSuggest";
import { usePurchases, productKeyOf } from "../../hooks/usePurchases";
import ProductOptions, { type ProductPane } from "./ProductOptions";
import QuantityField from "./QuantityField";
import PhotoPicker from "./PhotoPicker";
import { primaryName, secondaryName, capitalize, substituteText } from "../../lib/names";
import ItemIcon from "./ItemIcon";
import ProductHistory from "./ProductHistory";
import ProductRecipes from "./ProductRecipes";
import ProductPhotos from "./ProductPhotos";
import ZoomablePhoto from "./ZoomablePhoto";
import ItemPhoto from "./ItemPhoto";
import EmojiImage from "../ui/EmojiImage";
import { closeThenGo, useBackToClose } from "../../lib/router";
import { usedAgo } from "../../hooks/useListsOverview";
import { IconBack, IconChevronDown } from "../ui/icons";
import { dayKey, dayTitle } from "../../lib/days";
import { forText, type Person } from "../../lib/accounts";
import WhoSheet from "../accounts/WhoSheet";

interface ItemDetailProps {
  /** Shown in the header: the ← goes back to this list. */
  listName?: string;
  item: Item | null;
  open: boolean;
  /** Opened straight on one of its screens (from the store): Back closes it. */
  startPane?: ProductPane;
  onClose: () => void;
  userLang: string;
  shelfLang: string;
  countryFlag?: string;
  /** The list's country (its words go on the "Shelf" row). */
  listCountry?: string;
  /** Resolves to false when it couldn't be saved. */
  onUpdate: (itemId: string, updates: Partial<Pick<Item, "qty" | "unit" | "note" | "photo" | "important" | "original" | "translations" | "brand" | "checked_at" | "substitute" | "substitute_tr" | "for_users">>) => Promise<boolean> | undefined;
  onDelete: (itemId: string) => void;
  /** Opens the Store tab (3.7) on this product. */
  onShowStore: (item: Item) => void;
  /** "No hay" ↔ to buy (also takes the item out of the cart). */
  onSetUnavailable: (itemId: string, unavailable: boolean) => void;
  /** "I'll get it": who has said so, if anyone. */
  claim?: { name: string; mine: boolean } | null;
  /** Not given where there is nobody else to tell, or nothing to buy. */
  onClaim?: (itemId: string, on: boolean) => void;
  /** In a list with accounts: the people a product can be for. */
  people?: Person[];
  lang?: string;
  /** Admin mode without editing: prices and comments can't be added or removed. */
  readOnly?: boolean;
  /** Called instead when readOnly blocks an action (the list shows why). */
  onReadOnly?: () => void;
}

// "Mostrar en tienda" look (the old lab's default, the only one ever used).
const SHOW_STYLE = {
  shelfFontSize: 32, shelfFontWeight: 900, shelfLetterSpacing: undefined as string | undefined, shelfTextShadow: undefined as string | undefined,
  mineFontSize: 13, mineBg: undefined as string | undefined, mineBorderRadius: undefined as string | undefined,
  emojiFilter: undefined as string | undefined, emojiOpacity: undefined as number | undefined,
  toggleBorderTop: "1px solid var(--color-border)", toggleBg: undefined as string | undefined, toggleBorderRadius: undefined as string | undefined,
  toggleBorder: undefined as string | undefined, toggleLabelColor: "var(--color-text-muted)", toggleLabelSize: 13, toggleLabelWeight: 700,
  bodyBg: undefined as string | undefined, listBorderRadius: undefined as string | undefined, listBorder: undefined as string | undefined, listMargin: undefined as string | undefined,
};

const PANE_TITLE: Record<ProductPane, TranslationKey> = { edit: "tabEdit", price: "pricesTitle", comm: "tabComments", trans: "tabLangs", hist: "tabHistory", recipes: "recipes", del: "tabDelete" };
type DetailTab = "show" | "more" | ProductPane;

export default function ItemDetail({
  listName,
  item,
  open,
  startPane,
  onClose,
  userLang,
  shelfLang,
  countryFlag,
  listCountry,
  onUpdate,
  onDelete,
  onShowStore,
  onSetUnavailable,
  claim,
  onClaim,
  people,
  readOnly,
  onReadOnly,
}: ItemDetailProps) {
  const lang = userLang;
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [note, setNote] = useState("");
  const [substitute, setSubstitute] = useState("");
  const [editName, setEditName] = useState("");
  const [brand, setBrand] = useState("");
  const [saving, setSaving] = useState(false);
  // "Saved ✓" on the disabled button, for the changes just saved; any new
  // edit (or another product) clears it.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [_deleteStep, setDeleteStep] = useState<0 | 1>(0);
  void _deleteStep; // used only for reset in useEffect
  const [activeTab, setActiveTab] = useState<DetailTab>("show");
  const [askWho, setAskWho] = useState(false);
  const sv = SHOW_STYLE;
  // Every screen of the product is one step from it: ← and the phone's Back
  // return to it (from the ones under "More options", to those).
  const [base, setBase] = useState<DetailTab>("show");
  const isMore = base === "show" && activeTab !== "show" && activeTab !== "more";
  const up = () => {
    if (activeTab === base) { onClose(); return; }
    if (activeTab === "edit") leave.current();
    setAskDelete(null); setFailed(false);
    setActiveTab(activeTab === "more" ? "show" : "more");
  };
  useBackToClose(open && !!item && activeTab !== base, () => { if (activeTab === "edit") leave.current(); setActiveTab(base); });
  useBackToClose(open && !!item && isMore, () => up());

  // Fields the person has typed in and aren't saved yet: only those are sent,
  // so as not to undo what someone else changed meanwhile.
  const edited = useRef(new Set<string>());
  const edit = (field: string, set: (v: string) => void) => (value: string) => { edited.current.add(field); set(value); };

  // ── Real per-item data (prices, comments, history) ───────────────────
  const { user } = useAuth();
  const itemId = item?.id;
  // Regional names from the dictionary (items added before they existed
  // don't carry them) and which languages are unfolded in the languages tab.
  const [regional, setRegional] = useState<Record<string, string>>({});
  const [openLangs, setOpenLangs] = useState<string[]>([]);
  const itemTr = item?.translations;
  const itemTrKey = JSON.stringify(itemTr ?? {});
  useEffect(() => {
    let alive = true;
    setOpenLangs([]);
    dictionaryVariants(itemTr).then(v => { if (alive) setRegional(v); }).catch(() => { if (alive) setRegional({}); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read when the names change, not on every new object
  }, [itemId, itemTrKey]);
  // The product's memory in this list: every time it was added, also
  // the ones already cleared from the list.
  // Whom it is for, once each.
  const recipeNames = [...new Set((item?.recipes?.parts ?? []).map(p => p.n))].join(", ");
  const memoryKey = item ? productKeyOf(item) : "";
  const { rows: prices, failed: pricesFailed } = useItemPrices(itemId, item?.list_id, memoryKey);
  const { rows: comments, failed: commentsFailed } = useItemComments(itemId, item?.list_id, memoryKey);
  const { rows: history, failed: historyFailed } = useItemHistory(itemId, item?.list_id, memoryKey);
  // How often it is bought and what is paid come from the purchase log of this
  // list, by product (every "Mleko" is the same one).
  const { purchases: productPurchases, failed: purchasesFailed } = usePurchases({ productKey: memoryKey, listId: item?.list_id, enabled: !!memoryKey });
  const bought = productPurchases.map(p => ({
    id: p.id, item_id: p.item_id, store: null, price_value: p.price || null, currency: p.currency || "EUR", rate_day: p.rate_day, qty: Number(p.qty) || null, unit: p.unit,
    unit_price: prices.find(r => r.item_id === p.item_id && Number(r.price_value) === p.price)?.unit_price,
    added_by: p.user_id, added_by_name: p.expand?.user_id?.name ?? null, created_at: p.bought_at.replace(" ", "T"),
  }));
  const stats = computeItemStats(bought);
  const paidEach = comparePrices(bought.filter(p => p.price_value));

  // Also in my currency, with the rates of the day each price was written.
  const { mine: myCurrency, toMine } = useInMyMoney(user, [...prices.map(p => p.rate_day), ...productPurchases.map(p => p.rate_day), activeTab === "price" ? "latest" : undefined]);
  const about = (value: number | null) => (value === null ? "" : `≈ ${formatPrice(value, myCurrency)}`);

  // Add price form state
  const [showAddPriceForm, setShowAddPriceForm] = useState(false);
  const [newPriceStore, setNewPriceStore] = useState("");
  const [newPriceValue, setNewPriceValue] = useState("");
  // What the price is for ("0.8", "kg"); not touched: null.
  const [newPriceFor, setNewPriceFor] = useState<{ qty: string; unit: string } | null>(null);
  const userCurrency = getCountryCurrency(user?.country);
  const userPopularStore = getCountryPopularStore(user?.country);
  const [newPriceCurrency, setNewPriceCurrency] = useState(userCurrency);

  // A price or comment waiting for the second tap on its bin; and whether
  // the last change here couldn't be saved.
  const [askDelete, setAskDelete] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // The price whose second line is open, and the one being corrected.
  const [openPrice, setOpenPrice] = useState<string | null>(null);
  const [editPrice, setEditPrice] = useState<string | null>(null);

  // Comment input state
  const [newCommentText, setNewCommentText] = useState("");

  // Reset add-price form when item changes
  useEffect(() => {
    setShowAddPriceForm(false);
    setNewPriceStore("");
    setNewPriceValue("");
    setNewPriceFor(null);
    setNewPriceCurrency(userCurrency);
    setOpenPrice(null);
    setEditPrice(null);
    setNewCommentText("");
    setAskDelete(null);
    setFailed(false);
  }, [item?.id, userCurrency]);

  // Only the prices someone wrote (not the ticks of "bought"), and what they
  // are for; a new one starts for one kilo, litre... as the others.
  const pricedEntries = prices.filter(p => p.price_value !== null && p.store !== null).sort((a, b) => pricedAt(b).localeCompare(pricedAt(a)));
  const compared = comparePrices(pricedEntries);
  const priceFor = (() => {
    const per = compared && compared.per !== "x" ? compared.per : perUnit(1, 1, item?.unit).per;
    const { qty: q, unit: u } = newPriceFor ?? { qty: "1", unit: per };
    return { qty: q, unit: u, amount: Number(parseAmount(q)) || 1 };
  })();

  const handleAddPrice = async () => {
    if (readOnly) { onReadOnly?.(); return; }
    if (!user || !item || !newPriceStore.trim() || !newPriceValue.trim()) return;
    const value = parseFloat(newPriceValue.replace(",", "."));
    if (isNaN(value)) return;
    // Normalize store name: first letter of each word uppercased for consistency
    const normalizedStore = newPriceStore.trim().replace(/\b\p{L}/gu, c => c.toUpperCase());
    try {
      if (editPrice) await updateItemPrice(editPrice, normalizedStore, value, newPriceCurrency, priceFor.amount, priceFor.unit);
      else await addItemPrice({
        itemId: item.id,
        store: normalizedStore,
        price: value,
        currency: newPriceCurrency,
        qty: priceFor.amount,
        unit: priceFor.unit,
        addedBy: user.id,
        addedByName: user.name,
      });
      setNewPriceStore("");
      setNewPriceValue("");
      setNewPriceFor(null);
      setShowAddPriceForm(false);
      setEditPrice(null);
      setNewPriceCurrency(userCurrency);
      setFailed(false);
    } catch (err) {
      console.error("[addItemPrice] failed:", err);
      setFailed(true);
    }
  };

  const handleDeletePrice = async (priceId: string) => {
    if (readOnly) { onReadOnly?.(); return; }
    setAskDelete(null);
    try { await deleteItemPrice(priceId); setFailed(false); } catch (err) { console.error("[deleteItemPrice]", err); setFailed(true); }
  };

  const handleAddComment = async () => {
    if (readOnly) { onReadOnly?.(); return; }
    if (!user || !item || !newCommentText.trim()) return;
    try {
      await addItemComment({
        itemId: item.id,
        text: newCommentText.trim(),
        addedBy: user.id,
        addedByName: user.name,
        addedByLang: user.lang,
      });
      setNewCommentText("");
      setFailed(false);
    } catch (err) {
      console.error("[addItemComment] failed:", err);
      setFailed(true);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (readOnly) { onReadOnly?.(); return; }
    setAskDelete(null);
    try { await deleteItemComment(commentId); setFailed(false); } catch (err) { console.error("[deleteItemComment]", err); setFailed(true); }
  };

  useEffect(() => {
    if (item) {
      setQty(item.qty || "");
      setUnit(item.unit || "");
      setNote(item.note || "");
      setSubstitute(item.substitute || "");
      setEditName(item.original || "");
      setBrand(item.brand || "");
      setDeleteStep(0);
      setBase(startPane ?? "show");
      setActiveTab(startPane ?? "show");
      edited.current.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, open]);

  // Check if any edit field has changed
  const nameChanged = !!item && editName.trim() !== "" && editName.trim() !== item.original;
  const brandChanged = !!item && brand.trim() !== (item.brand || "");
  const qtyChanged = !!item && qty !== (item.qty || "");
  const noteChanged = !!item && note !== (item.note || "");
  const substituteChanged = !!item && substitute.trim() !== (item.substitute || "");
  // Save is only enabled with unsaved changes; once saved (also by itself)
  // it shows "Saved ✓" disabled until something changes again.
  const dirty = nameChanged || brandChanged || qtyChanged || noteChanged || substituteChanged;
  const snapshot = [item?.id, editName.trim(), brand.trim(), qty, unit, note, substitute.trim()].join("\u0001");
  const justSaved = savedSnapshot === snapshot;

  // What is on screen now, for the answers that come back later.
  const latest = useRef({ id: "", photo: "" as string | null, values: {} as Record<string, string> });
  useEffect(() => { latest.current = { id: item?.id ?? "", photo: item?.photo ?? null, values: { qty, note, substitute: substitute.trim(), brand: brand.trim(), name: editName.trim() } }; });

  // Sends the changes. A field counts as saved once the server has it: until
  // then its text stays written, also when it couldn't be saved.
  const send = async (id: string, updates: Parameters<typeof onUpdate>[1], fields: Record<string, string>): Promise<boolean> => {
    const ok = (await onUpdate(id, updates)) !== false;
    if (ok && latest.current.id === id) {
      for (const [k, v] of Object.entries(fields)) if (latest.current.values[k] === v) edited.current.delete(k);
    }
    return ok;
  };

  // Quantity, note and brand save themselves after a pause; the name waits
  // for "Save" or for leaving: half a name would be looked up as a product.
  const saveFields = async (): Promise<boolean> => {
    if (!item || readOnly) return true;
    const updates: Partial<Record<"qty" | "note" | "brand", string>> = {};
    if (qtyChanged && edited.current.has("qty")) updates.qty = qty;
    if (noteChanged && edited.current.has("note")) updates.note = note;
    if (brandChanged && edited.current.has("brand")) updates.brand = brand.trim();
    if (!substituteChanged || !edited.current.has("substitute")) return !Object.keys(updates).length || send(item.id, updates, updates);
    // In every language the dictionary knows, for who reads it in the store.
    const text = substitute.trim();
    const found = text ? await translateProduct(text, getEnabledLangs(), userLang, shelfLang).catch(() => null) : null;
    return send(item.id, { ...updates, substitute: text, substitute_tr: found?.translations ?? null }, { ...updates, substitute: text });
  };

  // The photo there was when the name was changed: it is of the other product.
  const oldPhoto = useRef<string | null>(null);
  const renaming = useRef("");
  const saveChanges = async (): Promise<boolean> => {
    if (!item || readOnly) return true;
    const name = editName.trim(), before = oldPhoto.current;
    const fields = saveFields();
    if (!edited.current.has("name") || !nameChanged || renaming.current === item.id + name) return fields;
    renaming.current = item.id + name;
    // A new name is looked up again, in every language.
    let translations: Record<string, string> = { [userLang]: name, en: name };
    try {
      const result = await translateProduct(name, getEnabledLangs(), userLang, shelfLang);
      if (result?.translations) translations = result.translations;
    } catch { /* fall back */ }
    const photo = latest.current.id === item.id ? latest.current.photo : item.photo ?? null;
    const renamed = await send(item.id, { original: name, translations, ...(photo && photo === before ? { photo: null } : {}) }, { name });
    renaming.current = "";
    return await fields && renamed;
  };

  const handleSave = async () => {
    if (!dirty || saving || readOnly) return;
    setSaving(true);
    try {
      if (await saveChanges()) setSavedSnapshot(snapshot);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!open || !["qty", "note", "brand", "substitute"].some(k => edited.current.has(k))) return;
    const id = setTimeout(() => {
      void saveFields().then(ok => { if (ok && !nameChanged) setSavedSnapshot(snapshot); });
    }, 700);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per edit, not again when the product changes
  }, [qty, note, brand, substitute]);

  // What is typed and not saved yet goes when leaving, however one leaves.
  const leave = useRef<() => void>(() => {});
  useEffect(() => () => leave.current(), [itemId, open]);
  useEffect(() => { leave.current = () => { if (open && edited.current.size) void saveChanges(); }; });

  // The phone may close the page once it is out of sight, without a word.
  const keepTyped = useRef<() => void>(() => {});
  useEffect(() => { keepTyped.current = () => { if (open) void saveFields(); }; });
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") keepTyped.current(); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);

  // A field nobody is typing in follows what others change.
  useEffect(() => {
    if (!item) return;
    if (!edited.current.has("qty")) setQty(item.qty || "");
    setUnit(item.unit || "");
    if (!edited.current.has("note")) setNote(item.note || "");
    if (!edited.current.has("substitute")) setSubstitute(prev => (prev.trim() === (item.substitute || "") ? prev : item.substitute || ""));
    if (!edited.current.has("brand")) setBrand(prev => (prev.trim() === (item.brand || "") ? prev : item.brand || ""));
    if (!edited.current.has("name")) setEditName(prev => (prev.trim() === item.original ? prev : item.original || ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when these values change, not on every new object
  }, [item?.qty, item?.unit, item?.note, item?.brand, item?.original, item?.substitute]);

  if (!open || !item) return null;

  const displayName = item.translations[userLang] || item.original;
  const shelfName = item.translations[shelfLang] || item.original;
  const showShelf = shelfLang !== userLang && shelfName.toLowerCase() !== displayName.toLowerCase();
  // Language rule: primary (gold) in the list country's language, secondary
  // (grey) in mine.
  const primary = primaryName(item, shelfLang);
  const mine = secondaryName(item, shelfLang, userLang);
  const isUnavailable = !!item.unavailable;
  const emojiChar = matchProductEmoji(item.original).emoji || "🛒";

  // ── SHOW PANE ──────────────────────────────────────────────────────────
  const showPane = (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 0, background: sv.bodyBg }}>
      {/* Shelf name */}
      <div style={{ textAlign: "center", padding: "2px 16px 0", flexShrink: 0 }}>
        <div style={{ fontSize: sv.shelfFontSize, fontWeight: sv.shelfFontWeight, color: "var(--color-primary-name)", marginTop: 10, overflowWrap: "anywhere", letterSpacing: sv.shelfLetterSpacing, textShadow: sv.shelfTextShadow }}>
          {primary}
        </div>
        {mine && (
          <div style={{ fontSize: sv.mineFontSize, color: "var(--color-secondary-name)", marginTop: 4, ...(sv.mineBg ? { padding: "4px 12px", background: sv.mineBg, borderRadius: sv.mineBorderRadius || "8px", display: "inline-block" } : {}) }}>
            ({mine})
          </div>
        )}
        {(isUntranslated(item.translations, shelfLang) || isUntranslated(item.translations, userLang)) && (
          <div style={{ fontSize: 13, color: "var(--color-text-soft)", marginTop: 4 }}>{t(lang, "untranslated")}</div>
        )}
        {item.brand && (
          <div style={{ fontSize: 13, color: "var(--color-text-soft)", marginTop: 4, fontStyle: "italic" }}>
            {item.brand}
          </div>
        )}
      </div>
      {/* Emoji centered */}
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {item.photo ? (
          <ZoomablePhoto src={item.photo} name={primary} lang={lang} className="max-w-[70%]">
            <ItemPhoto key={item.photo} src={item.photo} lang={lang} className="max-w-full max-h-[calc(30vh/var(--zoom,1))] rounded-[16px] object-contain" />
          </ZoomablePhoto>
        ) : (
          <span style={{ filter: sv.emojiFilter, opacity: sv.emojiOpacity }}>
            <ItemIcon name={item.original} en={item.translations?.en} category={item.category} size={150} />
          </span>
        )}
      </div>
      {/* Qty + note */}
      {(qty || item.note || item.substitute || recipeNames) && (
        <div style={{ textAlign: "center", flexShrink: 0, padding: "0 16px 4px" }}>
          {qty && <p style={{ fontSize: 20, fontWeight: 800, color: "var(--color-accent-ink)" }}>{amountOf({ ...item, qty, unit }, lang)}</p>}
          {item.note && <p style={{ fontSize: 13, color: "var(--color-text-soft)", fontStyle: "italic", marginTop: 4 }}>{item.note}</p>}
          {item.substitute && <p className="text-[15px] text-text mt-1 break-words">↪ {t(lang, "substituteLine").replace("{name}", substituteText(item, shelfLang, userLang))}</p>}
          {recipeNames && (
            <button type="button" onClick={() => setActiveTab("recipes")} className="min-h-[44px] max-w-full px-2 text-[15px] text-text break-words cursor-pointer">
              🍳 <span className="underline underline-offset-2">{t(lang, "recipeFor").replace("{names}", recipeNames)}</span>
            </button>
          )}
        </div>
      )}
      {/* No hay (toggle) */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "6px 12px 4px", flexShrink: 0 }}>
        {people && (
          <button type="button" onClick={() => setAskWho(true)} className="min-h-[48px] px-4 py-2 rounded-xl flex items-center gap-2 text-left text-[15px] font-bold cursor-pointer text-text bg-card border border-border-light">
            <span className="flex-1 min-w-0 break-words">👤 {forText(item.for_users, people, user?.id ?? "", lang) || t(lang, "forAll")}</span>
            <span className="shrink-0 underline" style={{ color: "var(--color-accent-ink)" }}>{t(lang, "changeIt")}</span>
          </button>
        )}
        {people && askWho && (
          <WhoSheet everyone title={t(lang, "forWho")} people={people} me={user?.id ?? ""} value={item.for_users ?? []} lang={lang} onClose={() => setAskWho(false)}
            onSave={ids => { setAskWho(false); void onUpdate(item.id, { for_users: ids }); }} />
        )}
        {claim && !claim.mine ? (
          <p className="rounded-xl px-4 py-2.5 text-center text-[16px] font-bold text-text" style={{ background: "color-mix(in srgb, var(--color-info) 20%, var(--color-card))" }}>
            🙋 {t(lang, "claimBy").replace("{name}", claim.name)}
            <span className="block text-[14px] font-normal">{t(lang, "claimByHint")}</span>
          </p>
        ) : onClaim && (
          <button type="button" aria-pressed={!!claim} onClick={() => onClaim(item.id, !claim)}
            className="min-h-[48px] px-4 py-2 rounded-xl text-[15px] font-bold cursor-pointer text-text"
            style={claim ? { background: "var(--color-accent-soft)", border: "2px solid var(--color-accent)" } : { background: "var(--color-card)", border: "1px solid var(--color-border-light)" }}>
            🙋 {t(lang, claim ? "claimMine" : "claim")}
            {claim && <span className="block text-[14px] font-normal">{t(lang, "claimMineHint")}</span>}
          </button>
        )}
        <button
          type="button"
          aria-pressed={isUnavailable}
          onClick={() => { onSetUnavailable(item.id, !isUnavailable); onClose(); }}
          style={{
            minHeight: 48, borderRadius: 12, cursor: "pointer", fontFamily: "inherit",
            fontSize: 15, fontWeight: 700, background: "var(--color-danger-soft)", color: "var(--color-danger-ink)",
            border: isUnavailable ? "2px solid var(--color-danger-ink)" : "2px solid transparent",
          }}
        >
          🚫 {t(lang, "markUnavailable")}
        </button>
      </div>
      {/* The staff phrases live in the Store tab. */}
      <div style={{ flexShrink: 0, padding: "8px 12px max(0.5rem, env(safe-area-inset-bottom))" }}>
        <ProductPhotos shelfName={shelfName || displayName} brand={item.brand} lang={lang} className="w-full bg-card" />
        <div className="flex flex-wrap gap-2 mt-2">
          {([["🛍️", "showInStoreFull", () => onShowStore(item)] /* the parent closes this page */, ["", "more", () => setActiveTab("more")]] as const).map(([icon, label, run]) => (
            <button key={label} type="button" aria-label={t(lang, label)} onClick={run}
              className="flex-1 min-h-[52px] px-3 rounded-xl text-[16px] font-bold cursor-pointer bg-card border border-border-light text-text active:brightness-90">
              {icon && <span aria-hidden="true">{icon} </span>}{t(lang, label)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  // ── EDIT PANE ───────────────────────────────────────────────────────────
  const labLabel: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: "var(--color-text-muted)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 };
  const labInput: React.CSSProperties = { background: "var(--color-card)", border: "1px solid color-mix(in srgb, var(--color-text) 10%, transparent)", borderRadius: 10, padding: "12px 14px", fontSize: 14, color: "var(--color-text)", width: "100%", fontFamily: "inherit", outline: "none" };
  const labBtn: React.CSSProperties = { padding: 14, borderRadius: 12, background: "var(--color-accent)", color: "var(--color-on-accent)", fontWeight: 700, fontSize: 15, border: "none", width: "100%", cursor: "pointer", fontFamily: "inherit" };

  // Shared edit header: name input + photo button (matches lab editHeader)
  const editHeader = (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
        <span style={{ display: "inline-flex", verticalAlign: "middle" }}><EmojiImage emoji={emojiChar} size={32} /></span>
        <input type="text" value={editName} aria-label={t(lang, "name")} onChange={e => {
            if (!edited.current.has("name")) oldPhoto.current = item.photo ?? null;
            edit("name", setEditName)(e.target.value);
          }}
          onKeyDown={e => { if (e.key === "Enter") handleSave(); }}
          style={{ ...labInput, flex: 1, fontSize: 16, fontWeight: 700, padding: "6px 10px" }} />
      </div>
      {/* Photo: file / camera, link, or paste */}
      <PhotoPicker photo={item.photo} name={primary} lang={lang} onChange={url => onUpdate(item.id, { photo: url })} />
      <div style={labLabel}>{t(lang, "brand")}</div>
      <input type="text" value={brand} onChange={e => edit("brand", setBrand)(e.target.value)}
        aria-label={t(lang, "brand")} placeholder={t(lang, "brandExample")}
        style={{ ...labInput, marginBottom: 6, fontSize: 13, padding: "10px 14px" }} />
      {item.checked && (
        <>
          <div style={labLabel}>{t(lang, "done")}</div>
          <input type="datetime-local"
            value={item.checked_at ? new Date(new Date(item.checked_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
            onChange={e => {
              const val = e.target.value;
              if (val) onUpdate(item.id, { checked_at: new Date(val).toISOString() } as Parameters<typeof onUpdate>[1]);
            }}
            style={{ ...labInput, marginBottom: 6, fontSize: 13, padding: "10px 14px" }} />
        </>
      )}
    </>
  );

  const editPane = (
    // v1: Classic Form — pixel-perfect match with lab HTML
    <div key="e0" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: 14, flex: 1 }}>
      {editHeader}
      <div>
        <div style={labLabel}>{t(lang, "quantity")}</div>
        <QuantityField qty={qty} unit={unit} lang={lang} onQty={edit("qty", setQty)}
          onUnit={u => { setUnit(u); onUpdate(item.id, { unit: u }); }} />
      </div>
      <div>
        <div style={labLabel}>{t(lang, "note")}</div>
        <input type="text" value={note} onChange={e => edit("note", setNote)(e.target.value)} placeholder={t(lang, "notePlaceholder")}
          style={labInput} />
      </div>
      <div>
        <div style={labLabel}>{t(lang, "substitute")}</div>
        <input type="text" value={substitute} maxLength={200} aria-label={t(lang, "substitute")} data-field="substitute"
          onChange={e => edit("substitute", setSubstitute)(e.target.value)} placeholder={t(lang, "substituteExample")} style={labInput} />
      </div>
      <div>
        <div style={labLabel}>{t(lang, "priority")}</div>
        <button type="button" onClick={() => onUpdate(item.id, { important: !item.important })}
          style={{
            display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderRadius: 11, width: "100%",
            border: `1.5px solid ${item.important ? "color-mix(in srgb, var(--color-danger) 20%, transparent)" : "color-mix(in srgb, var(--color-text) 10%, transparent)"}`,
            background: item.important ? "color-mix(in srgb, var(--color-danger) 4%, transparent)" : "transparent", cursor: "pointer", fontFamily: "inherit",
          }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: item.important ? "var(--color-danger)" : "var(--color-text-muted)", boxShadow: item.important ? "0 0 6px color-mix(in srgb, var(--color-danger) 40%, transparent)" : "none" }} />
          <span style={{ fontSize: 13, fontWeight: 600, flex: 1, color: item.important ? "var(--color-danger)" : "var(--color-text)", textAlign: "left" }}>{t(lang, "important")}</span>
          {/* Toggle switch */}
          <span style={{
            width: 40, height: 22, borderRadius: 11, position: "relative",
            background: item.important ? "var(--color-danger)" : "color-mix(in srgb, var(--color-text) 12%, transparent)",
            display: "inline-block", transition: "background 0.2s", flexShrink: 0,
          }}>
            <span style={{
              position: "absolute", top: 3, left: item.important ? 20 : 3,
              width: 16, height: 16, borderRadius: "50%", background: "#fff",
              transition: "left 0.2s", boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
            }} />
          </span>
        </button>
      </div>
      <div style={{ marginTop: "auto" }}>
        <button type="button" onClick={handleSave} disabled={!dirty || saving}
          style={dirty || saving ? labBtn : {
            ...labBtn, background: "transparent", color: "var(--color-text-muted)", cursor: "default",
            border: "1.5px solid color-mix(in srgb, var(--color-text) 10%, transparent)",
          }}>
          {saving ? `⏳ ${t(lang, "save")}…` : dirty ? `💾 ${t(lang, "save")}` : justSaved ? `✓ ${t(lang, "saved")}` : `💾 ${t(lang, "save")}`}
        </button>
      </div>
    </div>
  );


  // ── TRANSLATIONS PANE ───────────────────────────────────────────────────
  // Mine and the shelf's on top, in my country's and the list country's
  // words; below, one folded row per language with its usual word, and
  // unfolded, the word in each of its countries ("varies" when they differ).
  const tr: Record<string, string> = { ...regional, ...(item.translations || {}) };
  const myCountry = user?.country || "";
  const wordIn = (code: string, country: string) => tr[`${code}-${country}`] || tr[code] || "";
  const myWord = capitalize(wordIn(userLang, myCountry) || displayName);
  const shelfWord = capitalize(wordIn(shelfLang, listCountry || "") || shelfName);
  const baseLangs = Object.keys(tr).filter(c => !c.includes("-") && tr[c]);
  const langRows = baseLangs.map(code => {
    const def = getLangDef(code);
    const countries = (def?.countries ?? []).map(c => ({ ...c, word: wordIn(code, c.code) }));
    const varies = countries.some(c => c.word.toLowerCase() !== (tr[code] || "").toLowerCase());
    return { code, name: def?.name ?? code, flag: getLangFlag(code), word: tr[code], countries, varies };
  });

  const transPane = (
    <div key="t0" style={{ padding: "12px 16px", flex: 1 }}>
      <div style={{ textAlign: "center", marginBottom: 10 }}><span style={{ display: "inline-flex", verticalAlign: "middle" }}><EmojiImage emoji={emojiChar} size={32} /></span></div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 6 }}>
        {[{ flag: (tr[`${userLang}-${myCountry}`] && getCountryFlag(myCountry)) || getLangFlag(userLang), word: myWord, label: t(lang, "yourLanguage"), bg: "color-mix(in srgb, var(--color-info) 8%, transparent)", border: "color-mix(in srgb, var(--color-info) 20%, transparent)", color: "var(--color-text)" },
          ...(showShelf || shelfWord.toLowerCase() !== myWord.toLowerCase() ? [{ flag: countryFlag || getLangFlag(shelfLang), word: shelfWord, label: t(lang, "shelfLabel"), bg: "color-mix(in srgb, var(--color-shelf) 8%, transparent)", border: "color-mix(in srgb, var(--color-shelf) 20%, transparent)", color: "var(--color-shelf)" }] : []),
        ].map((row, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 12, background: row.bg, border: `1.5px solid ${row.border}` }}>
            <span style={{ fontSize: 20 }}>{row.flag}</span><span style={{ fontSize: 17, fontWeight: 800, flex: 1, minWidth: 0, overflowWrap: "anywhere", color: row.color }}>{row.word}</span><span style={{ fontSize: 13, color: "var(--color-text-muted)", fontWeight: 600 }}>{row.label}</span>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0 8px" }}><div style={{ flex: 1, height: 1, background: "color-mix(in srgb, var(--color-text) 6%, transparent)" }} /><span style={{ fontSize: 13, color: "var(--color-text-muted)", fontWeight: 600 }}>{t(lang, "otherLanguages")}</span><div style={{ flex: 1, height: 1, background: "color-mix(in srgb, var(--color-text) 6%, transparent)" }} /></div>
      {langRows.map(row => {
        const isOpen = openLangs.includes(row.code);
        return (
          <div key={row.code} style={{ borderRadius: 12, background: isOpen ? "color-mix(in srgb, var(--color-text) 4%, transparent)" : "transparent", marginBottom: 2 }}>
            <button type="button" aria-expanded={isOpen} disabled={!row.countries.length}
              onClick={() => setOpenLangs(o => (o.includes(row.code) ? o.filter(c => c !== row.code) : [...o, row.code]))}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", minHeight: 44, background: "transparent", border: "none", cursor: row.countries.length ? "pointer" : "default", fontFamily: "inherit", textAlign: "left" }}>
              <span style={{ width: 12, fontSize: 13, color: "var(--color-text-muted)" }}>{row.countries.length ? (isOpen ? "▾" : "▸") : ""}</span>
              <span style={{ fontSize: 21 }}>{row.flag}</span>
              <span style={{ fontSize: 13, color: "var(--color-text-soft)", flex: "1 0 auto", maxWidth: "50%" }}>{row.name}</span>
              {row.varies && (
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--color-accent-ink)", background: "color-mix(in srgb, var(--color-accent) 14%, transparent)", padding: "2px 7px", borderRadius: 999, whiteSpace: "nowrap" }}>{t(lang, "variesByCountry")}</span>
              )}
              <span style={{ fontSize: 14, fontWeight: 700, color: "var(--color-text)", textAlign: "right", minWidth: 0, overflowWrap: "anywhere" }}>{capitalize(row.word)}</span>
            </button>
            {isOpen && (
              <div style={{ padding: "0 12px 8px 34px", display: "flex", flexDirection: "column" }}>
                {/* One line per word, with the flags (and names) of the
                    countries that say it; the language's usual word first. */}
                {(() => {
                  const groups: Array<{ word: string; countries: typeof row.countries }> = [];
                  for (const c of row.countries) {
                    const g = groups.find(x => x.word.toLowerCase() === c.word.toLowerCase());
                    if (g) g.countries.push(c); else groups.push({ word: c.word, countries: [c] });
                  }
                  groups.sort((a, b) => Number(b.word.toLowerCase() === row.word.toLowerCase()) - Number(a.word.toLowerCase() === row.word.toLowerCase()) || b.countries.length - a.countries.length);
                  return groups.map((g, i) => {
                    const diff = g.word.toLowerCase() !== row.word.toLowerCase();
                    const tags = [
                      row.code === userLang && g.countries.some(c => c.code === myCountry) ? t(lang, "you").toLowerCase() : "",
                      row.code === shelfLang && g.countries.some(c => c.code === listCountry) ? t(lang, "listCountryTag") : "",
                    ].filter(Boolean);
                    return (
                      <div key={g.word} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 13, borderTop: i ? "1px dashed color-mix(in srgb, var(--color-text) 8%, transparent)" : "none" }}>
                        <span style={{ flex: 1, minWidth: 0, color: "var(--color-text-soft)", lineHeight: 1.35 }}>
                          <span style={{ fontSize: 19, letterSpacing: 2, marginRight: 6 }} title={g.countries.map(c => c.name).join(", ")}>{g.countries.map(c => c.flag).join(" ")}</span>
                          {tags.map(tag => <span key={tag} style={{ marginLeft: 6, fontSize: 13, color: "var(--color-secondary-name)", border: "1px solid color-mix(in srgb, var(--color-secondary-name) 50%, transparent)", borderRadius: 6, padding: "0 5px" }}>{tag}</span>)}
                        </span>
                        <span style={{ fontWeight: diff ? 700 : 500, color: diff ? "var(--color-shelf)" : "var(--color-text-muted)", textAlign: "right" }}>{capitalize(g.word)}</span>
                      </div>
                    );
                  });
                })()}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );


  // ── MORE OPTIONS ────────────────────────────────────────────────────────
  const morePane = (
    <div className="p-3">
      <ProductOptions lang={lang} comments={comments.length} onPick={setActiveTab} />
    </div>
  );

  // ── DELETE PANE ────────────────────────────────────────────────────────
  const delPane = (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: 14, padding: "40px 24px" }}>
      <div style={{ width: 64, height: 64, borderRadius: "50%", background: "color-mix(in srgb, var(--color-danger) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--color-danger) 15%, transparent)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28 }}>🗑</div>
      <div style={{ fontSize: 17, fontWeight: 800 }}>{t(lang, "deleteItemAsk").replace("{name}", displayName)}</div>
      <div style={{ fontSize: 13, color: "var(--color-text-soft)", lineHeight: 1.4 }}>{t(lang, "deleteItemHint")}</div>
      <div style={{ display: "flex", gap: 8, width: "100%", marginTop: 8 }}>
        <button type="button" onClick={up}
          style={{ flex: 1, padding: 13, borderRadius: 12, background: "var(--color-card)", border: "1px solid color-mix(in srgb, var(--color-text) 10%, transparent)", color: "var(--color-text-soft)", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{t(lang, "cancel")}</button>
        <button type="button" onClick={() => { edited.current.clear(); closeThenGo(() => setActiveTab(base), () => onDelete(item.id)); } /* the parent leaves the detail itself */}
          style={{ flex: 1, padding: 13, borderRadius: 12, background: "var(--color-danger-strong)", border: "none", color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{t(lang, "deleteThis")}</button>
      </div>
    </div>
  );

  // The bin of a price or comment: the first tap asks, the second deletes.
  const deleteButton = (id: string, run: (id: string) => void) => {
    const asking = askDelete === id;
    return (
      <button type="button" aria-label={t(lang, asking ? "deleteSure" : "deleteThis")}
        onClick={() => { if (!asking) { setAskDelete(id); asked(); } else if (!tooSoon()) run(id); }} onBlur={() => setAskDelete(a => (a === id ? null : a))}
        style={{ minWidth: 44, minHeight: 44, margin: "-8px -6px -8px 0", padding: "0 8px", borderRadius: 10, border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: asking ? 13 : 15, fontWeight: 700, flexShrink: 0, background: asking ? "var(--color-danger-strong)" : "transparent", color: asking ? "#fff" : "var(--color-text-muted)" }}>
        {asking ? t(lang, "deleteSure") : "🗑"}
      </button>
    );
  };

  // ── PRICE / STATS / COMM / HIST PANES — REAL DATA from Supabase ────
  const displayPrices = pricedEntries.map(p => {
    const paid = Number(p.price_value), { value, per } = perUnit(paid, p.qty, p.unit, p.unit_price), plain = isPlain(p.qty, per);
    const inMine = toMine(value, p.currency, p.rate_day);
    return {
      id: p.id,
      store: p.store as string,
      price: plain ? formatPrice(paid, p.currency) : perText(value, per, p.currency, lang),
      // "0.805 kg for 6.83"; nothing more to say of one kilo.
      paid: p.qty && !(p.qty === 1 && value === paid) ? t(lang, "priceLine").replace("{q}", formatQtyUnit(String(p.qty), p.unit || "x", lang)).replace("{a}", formatPrice(paid, p.currency)) : "",
      mine: inMine === null ? "" : plain ? about(inMine) : `≈ ${perText(inMine, per, myCurrency, lang)}`,
      date: dayTitle(dayKey(pricedAt(p)), lang, Date.now()),
      by: p.added_by_name || "",
      row: p,
      best: p.id === compared?.cheapest,
    };
  });
  const none = (text: string) => <p className="py-2 text-[16px] text-text-soft">{text}</p>;
  const heading = (text: string) => <h2 className="mt-2 text-[17px] font-bold text-text">{text}</h2>;

  const typed = parseFloat(newPriceValue.replace(",", "."));
  const typedMine = typed > 0 ? about(toMine(typed, newPriceCurrency, "latest")) : "";
  const typedPer = perUnit(typed, priceFor.amount, priceFor.unit);
  const typedEach = typed > 0 && typedPer.value !== typed ? `= ${perText(typedPer.value, typedPer.per, newPriceCurrency, lang)}` : "";

  // Add price form (shown when user clicks "+ Añadir precio")
  const addPriceFormBlock = showAddPriceForm ? (
    <div style={{ padding: 10, background: "var(--color-card)", borderRadius: 10, border: "1px solid var(--color-accent)", display: "flex", flexDirection: "column", gap: 6 }}>
      <input type="text" value={newPriceStore} onChange={e => setNewPriceStore(e.target.value)} placeholder={t(lang, "storeExample").replace("{store}", userPopularStore)} className="input" style={{ border: "1px solid color-mix(in srgb, var(--color-text) 30%, transparent)", fontSize: 15, padding: "8px 10px" }} autoFocus />
      <div style={{ display: "flex", gap: 6 }}>
        <input type="number" inputMode="decimal" value={newPriceValue} onChange={e => setNewPriceValue(e.target.value)} aria-label={t(lang, "priceField")} placeholder="0.99" className="input" style={{ border: "1px solid color-mix(in srgb, var(--color-text) 30%, transparent)", flex: 1, fontSize: 15, padding: "8px 10px", textAlign: "left" }} />
        <select
          aria-label={t(lang, "currencyField")}
          value={newPriceCurrency}
          onChange={e => setNewPriceCurrency(e.target.value)}
          style={{
            fontSize: 13,
            padding: "8px 10px",
            width: 80,
            background: "var(--color-bg)",
            color: "var(--color-text)",
            border: "1px solid color-mix(in srgb, var(--color-text) 10%, transparent)",
            borderRadius: 8,
            fontFamily: "inherit",
            cursor: "pointer",
            appearance: "none",
            WebkitAppearance: "none",
            MozAppearance: "none",
            backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath fill='%238b92a8' d='M0 0l5 6 5-6z'/%3E%3C/svg%3E\")",
            backgroundRepeat: "no-repeat",
            backgroundPosition: "right 8px center",
            paddingRight: 22,
          }}
        >
          {[...new Set([userCurrency, newPriceCurrency, ...CURRENCIES])].map(c => (
            <option key={c} value={c} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
              {c} {c === "EUR" ? "€" : c === "USD" ? "$" : c === "GBP" ? "£" : c === "PLN" ? "zł" : c === "JPY" ? "¥" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-1 text-[15px] text-text">
        <span>{t(lang, "priceFor")}</span>
        <input type="text" inputMode="decimal" data-field="price-qty" aria-label={t(lang, "quantity")} value={localAmount(priceFor.qty, lang)}
          onChange={e => setNewPriceFor({ qty: e.target.value.replace(/[^0-9.,]/g, "").slice(0, 7).replace(",", "."), unit: priceFor.unit })} onFocus={e => e.target.select()}
          className="input" style={{ border: "1px solid color-mix(in srgb, var(--color-text) 30%, transparent)", width: 68, minHeight: 44, fontSize: 15, padding: "8px 10px", textAlign: "center" }} />
        <select data-field="price-unit" aria-label={t(lang, "unit")} value={priceFor.unit} onChange={e => setNewPriceFor({ qty: priceFor.qty, unit: e.target.value })}
          className="min-h-[44px] max-w-[112px] px-1 rounded-lg bg-bg text-text text-[15px] cursor-pointer" style={{ border: "1px solid color-mix(in srgb, var(--color-text) 30%, transparent)" }}>
          {[...new Set(["x", "pack", "kg", "g", "L", "ml", priceFor.unit])].map(u => (
            <option key={u} value={u} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>{u === "x" ? t(lang, "unitPcs") : u === "pack" ? t(lang, "unitPack") : u}</option>
          ))}
        </select>
      </div>
      {typedEach && <p role="status" className="text-[17px] font-bold text-text px-1">{typedEach}</p>}
      {typedMine && <p role="status" className="text-[15px] text-text-soft px-1">{typedMine}</p>}
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" onClick={() => { setShowAddPriceForm(false); setEditPrice(null); setNewPriceCurrency(userCurrency); setNewPriceStore(""); setNewPriceValue(""); setNewPriceFor(null); }} style={{ flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, background: "transparent", border: "1px solid color-mix(in srgb, var(--color-text) 10%, transparent)", color: "var(--color-text-soft)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>{t(lang, "cancel")}</button>
        <button type="button" onClick={handleAddPrice} disabled={!newPriceStore.trim() || !newPriceValue.trim()} style={{ flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, background: "var(--color-accent)", border: "none", color: "var(--color-on-accent)", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", opacity: (!newPriceStore.trim() || !newPriceValue.trim()) ? 0.5 : 1 }}>{t(lang, "save")}</button>
      </div>
    </div>
  ) : null;

  const addPriceButton = !showAddPriceForm ? (
    <button type="button" onClick={() => setShowAddPriceForm(true)} style={{ marginTop: "auto", width: "100%", minHeight: 44, padding: "10px 0", borderRadius: 10, background: "transparent", border: "1.5px solid color-mix(in srgb, var(--color-text) 10%, transparent)", color: "var(--color-text-soft)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>+ {t(lang, "addPrice")}</button>
  ) : null;

  // Said in words, and only what is known: no "0.00" when nobody wrote a price.
  const times = (n: number) => `${n} ${t(lang, n === 1 ? "timesOne" : "timesMany")}`;
  const days = stats.frequencyDays;
  // Each purchase with the rates of its day; nothing if one of them is missing.
  const spent = bought.filter(p => p.price_value && p.currency === stats.currency).map(p => toMine(Number(p.price_value), p.currency, p.rate_day));
  const spentMine = spent.length && spent.every(v => v !== null) ? spent.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
  // Bought once: what it cost and, if it was by weight, the kilo.
  const only = stats.pricedCount === 1 ? bought.find(p => p.price_value) : undefined, onlyEach = only && perUnit(Number(only.price_value), only.qty, only.unit, only.unit_price);
  const onlyText = only && onlyEach && !isPlain(only.qty, onlyEach.per) ? ` · ${perText(onlyEach.value, onlyEach.per, only.currency, lang)}` : "";
  const statLines: [string, string][] = stats.totalPurchases === 0 ? [] : [
    ["🛒", t(lang, "statBought").replace("{times}", times(stats.totalPurchases))],
    ...(stats.lastPurchase ? [["🕒", t(lang, "statLast").replace("{when}", usedAgo(stats.lastPurchase, lang))] as [string, string]] : []),
    ...(days !== null ? [["📅", days <= 1 ? t(lang, "statDaily") : t(lang, "statEveryDays").replace("{n}", String(days))] as [string, string]] : []),
    ...(stats.pricedCount ? [["💰", (stats.pricedCount === 1 ? t(lang, "statOnePrice") : t(lang, "statMoney"))
      .replace("{total}", formatPrice(stats.totalSpent, stats.currency) + onlyText + (spentMine === null ? "" : ` (${about(spentMine)})`)).replace("{average}", paidEach ? perText(paidEach.average, paidEach.per, paidEach.currency, lang) : "").replace("{n}", String(stats.pricedCount))] as [string, string]] : []),
    ...(stats.byUser.length > 1 ? [["👥", `${t(lang, "statWho")} ${stats.byUser.map(u => `${u.name === "Unknown" ? t(lang, "someone") : u.name} ${u.count}`).join(", ")}`] as [string, string]] : []),
  ];
  const pricePane = (
    // The purchases on top, the prices of each store below.
    <div key="p0" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 4, flex: 1, overflow: "auto" }}>
      <div style={{ textAlign: "center", marginBottom: 8 }}><span style={{ display: "inline-flex", verticalAlign: "middle" }}><EmojiImage emoji={emojiChar} size={28} /></span> <span style={{ fontSize: 15, fontWeight: 700 }}>{displayName}</span></div>
      {heading(t(lang, "tabStats"))}
      {!statLines.length ? none(t(lang, purchasesFailed ? "loadFailed" : "noStats")) : (
        <ul className="shrink-0 list-none m-0 p-0 rounded-xl bg-card border border-border divide-y divide-border">
          {statLines.map(([icon, text]) => (
            <li key={text} className="flex items-start gap-3 px-3 py-2.5 text-[16px] leading-snug text-text"><span aria-hidden="true">{icon}</span><span className="min-w-0">{text}</span></li>
          ))}
        </ul>
      )}
      {heading(t(lang, "tabPrices"))}
      {displayPrices.length === 0 ? none(t(lang, pricesFailed ? "loadFailed" : "noPrices")) : displayPrices.map(p => {
        if (editPrice === p.id) return <div key={p.id}>{addPriceFormBlock}</div>;
        const open = openPrice === p.id;
        const fact = (label: string, value: string) => value && (
          <p className="flex flex-wrap justify-between gap-x-3 text-[15px]"><span className="text-text-soft">{label}</span><span className="text-text">{value}</span></p>
        );
        return (
          <div key={p.id} data-price={p.id} className="shrink-0 rounded-xl border" style={{ background: p.best ? "color-mix(in srgb, var(--color-success) 6%, var(--color-card))" : "var(--color-card)", borderColor: p.best ? "color-mix(in srgb, var(--color-success) 25%, transparent)" : "var(--color-border)" }}>
            <button type="button" aria-expanded={open} onClick={() => { setAskDelete(null); setOpenPrice(open ? null : p.id); }}
              className="w-full min-h-[52px] flex items-center gap-3 px-3 py-2 text-left cursor-pointer">
              <span aria-hidden="true" className="shrink-0 text-[16px]">{p.best ? "🏷" : "🏪"}</span>
              <span className="flex-1 min-w-0 break-words text-[16px] font-semibold text-text">{p.store}{p.paid && <span className="block text-[14px] font-normal text-text-soft">{p.paid}</span>}</span>
              <span className="shrink-0 text-[17px] font-bold tabular-nums whitespace-nowrap" style={{ color: p.best ? "var(--color-success)" : "var(--color-text)" }}>{p.price}</span>
              <IconChevronDown size={18} className={`shrink-0 text-text-muted transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
            {open && (
              <div className="px-3 pb-2 pt-2 flex flex-col gap-1.5 border-t border-border">
                {fact(t(lang, "priceWhen"), p.date)}
                {fact(t(lang, "priceMine"), p.mine)}
                {fact(t(lang, "priceBy"), p.by)}
                {p.mine && <p className="text-[13px] text-text-muted">{t(lang, "rateNote")}</p>}
                <div className="flex items-center justify-end gap-3 pt-1">
                  <button type="button" className="min-h-[44px] px-4 rounded-lg text-[15px] font-semibold cursor-pointer bg-bg text-text"
                    onClick={() => {
                      if (readOnly) { onReadOnly?.(); return; }
                      setNewPriceStore(p.store); setNewPriceValue(String(p.row.price_value)); setNewPriceCurrency(p.row.currency);
                      setNewPriceFor({ qty: String(p.row.qty || 1), unit: !p.row.unit || p.row.unit === "pcs" ? "x" : p.row.unit === "l" ? "L" : p.row.unit });
                      setEditPrice(p.id); setShowAddPriceForm(true);
                    }}>✏️ {t(lang, "tabEdit")}</button>
                  <button type="button" className="min-h-[44px] px-4 rounded-lg text-[15px] font-semibold cursor-pointer"
                    style={askDelete === p.id ? { background: "var(--color-danger-strong)", color: "#fff" } : { background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}
                    onBlur={() => setAskDelete(a => (a === p.id ? null : a))}
                    onClick={() => { if (askDelete !== p.id) { setAskDelete(p.id); asked(); } else if (!tooSoon()) void handleDeletePrice(p.id); }}>
                    🗑 {t(lang, askDelete === p.id ? "deleteSure" : "deleteThis")}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {!editPrice && addPriceFormBlock}
      {addPriceButton}
    </div>
  );


  // ── COMMENTS PANE — Real comments from Supabase ──────────────────────
  const myUserId = user?.id;
  const displayComments = comments.map(c => ({
    id: c.id,
    who: c.added_by_name || t(lang, "someone"),
    flag: c.added_by_lang ? getLangFlag(c.added_by_lang) : "",
    isMe: c.added_by === myUserId,
    text: c.text,
    t: relativeTime(c.created_at, lang),
  }));
  const emptyCommMessage = (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 8, color: "var(--color-text-muted)", fontSize: 13, textAlign: "center", padding: 20 }}>
      <span style={{ fontSize: 32, opacity: 0.4 }}>💬</span>
      <span>{t(lang, commentsFailed ? "loadFailed" : "noComments")}</span>
    </div>
  );

  const commInputRow = (placeholder: string, btnBg: string, btnIcon: string) => (
    <div style={{ marginTop: "auto", display: "flex", gap: 6, paddingTop: 8 }}>
      <input
        className="input"
        placeholder={placeholder}
        aria-label={placeholder}
        value={newCommentText}
        onChange={e => setNewCommentText(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") handleAddComment(); }}
        style={{ flex: 1, fontSize: 13, padding: "8px 12px" }}
      />
      <button type="button" aria-label={t(lang, "sendComment")} onClick={handleAddComment} disabled={!newCommentText.trim()} style={{ minHeight: 44, minWidth: 44, padding: "8px 14px", borderRadius: 10, background: btnBg, border: "none", color: "var(--color-on-accent)", fontSize: 14, cursor: "pointer", opacity: newCommentText.trim() ? 1 : 0.5 }}>{btnIcon}</button>
    </div>
  );

  const commPane = (
    // v1: Chat Bubbles
    <div key="c0" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 6, flex: 1, overflow: "auto" }}>
      <div style={{ fontSize: 13, color: "var(--color-text-muted)", textAlign: "center", marginBottom: 4 }}>💬 {t(lang, "commentsAbout").replace("{name}", displayName)}</div>
      {displayComments.length === 0 ? emptyCommMessage : displayComments.map(c => (
        <div key={c.id} style={{ maxWidth: "85%", alignSelf: c.isMe ? "flex-end" : "flex-start", padding: "8px 12px", borderRadius: c.isMe ? "12px 12px 4px 12px" : "12px 12px 12px 4px", background: c.isMe ? "color-mix(in srgb, var(--color-accent) 8%, transparent)" : "color-mix(in srgb, var(--color-info) 8%, transparent)", border: `1px solid ${c.isMe ? "color-mix(in srgb, var(--color-accent) 12%, transparent)" : "color-mix(in srgb, var(--color-info) 12%, transparent)"}` }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: c.isMe ? "var(--color-accent)" : "var(--color-info)" }}>{c.flag} {c.who}</div>
          <div style={{ fontSize: 13, color: "var(--color-text-soft)", marginTop: 2 }}>{c.text}</div>
          <div style={{ fontSize: 13, color: "var(--color-text-muted)", marginTop: 2, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4 }}>{c.t}{c.isMe && deleteButton(c.id, handleDeleteComment)}</div>
        </div>
      ))}
      {commInputRow(t(lang, "writeComment"), "var(--color-accent)", "→")}
    </div>
  );


  const title: TranslationKey = activeTab === "show" || activeTab === "more" ? "more" : PANE_TITLE[activeTab];
  const paneContent: Record<DetailTab, React.ReactNode> = {
    show: showPane,
    edit: editPane,
    more: morePane,
    trans: transPane,
    del: delPane,
    price: pricePane,
    comm: commPane,
    recipes: <ProductRecipes item={item} purchases={productPurchases} lang={lang} />,
    hist: <ProductHistory history={history} failed={historyFailed} lang={lang} />,
  };

  // ── RENDER: a full screen (#/list/ID/item/ITEM) — header with ←, side
  //    tabs and the pane at full size, like every other screen. ──────────
  // Outside the list's own element, which is inert while this is open.
  return createPortal(
    <div
      data-theme-view="details"
      className="fixed inset-0 z-50 bg-bg flex flex-col"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <header className="shrink-0 h-14 flex items-center gap-1 px-1.5 border-b border-border">
        <button type="button" onClick={up} aria-label={t(lang, "back")}
          className="w-11 h-11 flex items-center justify-center rounded-full text-text-soft active:bg-text/5 cursor-pointer">
          <IconBack />
        </button>
        <h1 className="flex-1 min-w-0 truncate text-[18px] font-bold text-text">{activeTab === "show" ? listName ?? primary : `${capitalize(primary)} · ${t(lang, title)}`}</h1>
      </header>

      {readOnly && (
        <div className="shrink-0 mx-3 my-1 px-3 py-1.5 rounded-lg text-[13px] font-semibold text-center"
          style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>
          🛡️ {t(lang, "adminReadOnlyBanner")}
        </div>
      )}
      <div className="flex-1 min-h-0 flex">
        {/* Content area */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" }}>
          {failed && (
            <div role="alert" className="shrink-0 m-3 px-3 py-2 rounded-lg text-[13px] font-semibold" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
              {t(lang, "saveFailed")}
            </div>
          )}
          {/* Scrollable pane */}
          <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column" }}>
            {paneContent[activeTab]}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
