import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { asked, tooSoon } from "../../lib/doubleTap";
import type { Item } from "../../lib/pocketbase";
import { getLangFlag } from "../../data/langs";
import { t, formatQtyUnit, type TranslationKey } from "../../data/i18n";
import { matchProductEmoji } from "../../lib/emojiMatcher";
import { historyText } from "../../lib/historyText";
import { useItemPrices, useItemComments, useItemHistory } from "../../hooks/useItemData";
import { addItemPrice, deleteItemPrice, addItemComment, deleteItemComment, computeItemStats, relativeTime, formatPrice, getCountryCurrency, getCountryPopularStore } from "../../lib/itemData";
import { useAuth } from "../../hooks/useAuth";
import { isUntranslated } from "../../lib/suggestRank";
import { translateProduct } from "../../lib/translate";
import { getEnabledLangs, getLangDef } from "../../lib/langConfig";
import { getCountryFlag } from "../../data/countries";
import { dictionaryVariants } from "../../lib/dictSuggest";
import { usePurchases, productKeyOf } from "../../hooks/usePurchases";
import QuantityField from "./QuantityField";
import PhotoPicker from "./PhotoPicker";
import { primaryName, secondaryName, capitalize } from "../../lib/names";
import ItemIcon from "./ItemIcon";
import ProductPhotos from "./ProductPhotos";
import ZoomablePhoto from "./ZoomablePhoto";
import ItemPhoto from "./ItemPhoto";
import EmojiImage from "../ui/EmojiImage";
import { closeThenGo, useBackToClose } from "../../lib/router";
import { usedAgo } from "../../hooks/useListsOverview";
import { IconBack, IconChevronRight } from "../ui/icons";

interface ItemDetailProps {
  /** Shown in the header: the ← goes back to this list. */
  listName?: string;
  item: Item | null;
  open: boolean;
  onClose: () => void;
  userLang: string;
  shelfLang: string;
  countryFlag?: string;
  /** The list's country (its words go on the "Shelf" row). */
  listCountry?: string;
  /** Resolves to false when it couldn't be saved. */
  onUpdate: (itemId: string, updates: Partial<Pick<Item, "qty" | "unit" | "note" | "photo" | "important" | "original" | "translations" | "brand" | "checked_at">>) => Promise<boolean> | undefined;
  onDelete: (itemId: string) => void;
  /** Opens the Store tab (3.7) on this product. */
  onShowStore: (item: Item) => void;
  /** "No hay" ↔ to buy (also takes the item out of the cart). */
  onSetUnavailable: (itemId: string, unavailable: boolean) => void;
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

type DetailTab = "show" | "edit" | "more" | "price" | "trans" | "stats" | "comm" | "hist" | "del";

// The less used screens of a product, under "More options".
const MORE: { key: DetailTab; icon: string; label: TranslationKey }[] = [
  { key: "price", icon: "💰", label: "tabPrices" },
  { key: "stats", icon: "📊", label: "tabStats" },
  { key: "comm", icon: "💬", label: "tabComments" },
  { key: "trans", icon: "🌍", label: "tabLangs" },
  { key: "hist", icon: "📋", label: "tabHistory" },
];

export default function ItemDetail({
  listName,
  item,
  open,
  onClose,
  userLang,
  shelfLang,
  countryFlag,
  listCountry,
  onUpdate,
  onDelete,
  onShowStore,
  onSetUnavailable,
  readOnly,
  onReadOnly,
}: ItemDetailProps) {
  const lang = userLang;
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [note, setNote] = useState("");
  const [editName, setEditName] = useState("");
  const [brand, setBrand] = useState("");
  const [saving, setSaving] = useState(false);
  // "Saved ✓" on the disabled button, for the changes just saved; any new
  // edit (or another product) clears it.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [_deleteStep, setDeleteStep] = useState<0 | 1>(0);
  void _deleteStep; // used only for reset in useEffect
  const [activeTab, setActiveTab] = useState<DetailTab>("show");
  const sv = SHOW_STYLE;
  // Every screen of the product is one step from it: ← and the phone's Back
  // return to it (from the ones under "More options", to those).
  const isMore = activeTab !== "show" && activeTab !== "edit" && activeTab !== "more";
  const up = () => { setAskDelete(null); setFailed(false); setActiveTab(prev => (prev === "edit" || prev === "more" ? "show" : "more")); };
  useBackToClose(open && !!item && activeTab !== "show", () => { if (activeTab === "edit") leave.current(); setActiveTab("show"); });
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
  const memoryKey = item ? productKeyOf(item) : "";
  const prices = useItemPrices(itemId, item?.list_id, memoryKey);
  const comments = useItemComments(itemId, item?.list_id, memoryKey);
  const history = useItemHistory(itemId, item?.list_id, memoryKey);
  // Statistics come from the purchase log, by product (every "Mleko" is the
  // same product), in this list or in all my lists. Store details still
  // come from the prices entered for this item.
  const [statsScope, setStatsScope] = useState<"list" | "all">("list");
  const productKey = item ? productKeyOf(item) : "";
  const { purchases: productPurchases } = usePurchases({
    productKey, listId: statsScope === "list" ? item?.list_id : undefined, userId: user?.id, enabled: !!productKey,
  });
  const fromPrices = computeItemStats(prices);
  const fromLog = computeItemStats(productPurchases.map(p => ({
    id: p.id, item_id: p.item_id, store: null, price_value: p.price || null, currency: p.currency || "EUR",
    added_by: p.user_id, added_by_name: p.expand?.user_id?.name ?? null, created_at: p.bought_at.replace(" ", "T"),
  })));
  const logHasPrices = productPurchases.some(p => p.price);
  const stats = productPurchases.length ? {
    ...fromPrices,
    totalPurchases: fromLog.totalPurchases,
    frequencyDays: fromLog.frequencyDays,
    lastPurchase: fromLog.lastPurchase,
    byUser: fromLog.byUser,
    ...(logHasPrices ? { totalSpent: fromLog.totalSpent, averagePrice: fromLog.averagePrice, currency: fromLog.currency, pricedCount: fromLog.pricedCount } : {}),
  } : fromPrices;

  // Add price form state
  const [showAddPriceForm, setShowAddPriceForm] = useState(false);
  const [newPriceStore, setNewPriceStore] = useState("");
  const [newPriceValue, setNewPriceValue] = useState("");
  const userCurrency = getCountryCurrency(user?.country);
  const userPopularStore = getCountryPopularStore(user?.country);
  const [newPriceCurrency, setNewPriceCurrency] = useState(userCurrency);

  // A price or comment waiting for the second tap on its bin; and whether
  // the last change here couldn't be saved.
  const [askDelete, setAskDelete] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  // Comment input state
  const [newCommentText, setNewCommentText] = useState("");

  // Reset add-price form when item changes
  useEffect(() => {
    setShowAddPriceForm(false);
    setNewPriceStore("");
    setNewPriceValue("");
    setNewPriceCurrency(userCurrency);
    setNewCommentText("");
    setAskDelete(null);
    setFailed(false);
  }, [item?.id, userCurrency]);

  const handleAddPrice = async () => {
    if (readOnly) { onReadOnly?.(); return; }
    if (!user || !item || !newPriceStore.trim() || !newPriceValue.trim()) return;
    const value = parseFloat(newPriceValue.replace(",", "."));
    if (isNaN(value)) return;
    // Normalize store name: first letter of each word uppercased for consistency
    const normalizedStore = newPriceStore.trim().replace(/\b\p{L}/gu, c => c.toUpperCase());
    try {
      await addItemPrice({
        itemId: item.id,
        store: normalizedStore,
        price: value,
        currency: newPriceCurrency,
        addedBy: user.id,
        addedByName: user.name,
      });
      setNewPriceStore("");
      setNewPriceValue("");
      setShowAddPriceForm(false);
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
      setEditName(item.original || "");
      setBrand(item.brand || "");
      setDeleteStep(0);
      setActiveTab("show");
      edited.current.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, open]);

  // Check if any edit field has changed
  const nameChanged = !!item && editName.trim() !== "" && editName.trim() !== item.original;
  const brandChanged = !!item && brand.trim() !== (item.brand || "");
  const qtyChanged = !!item && qty !== (item.qty || "");
  const noteChanged = !!item && note !== (item.note || "");
  // Save is only enabled with unsaved changes; once saved (also by itself)
  // it shows "Saved ✓" disabled until something changes again.
  const dirty = nameChanged || brandChanged || qtyChanged || noteChanged;
  const snapshot = [item?.id, editName.trim(), brand.trim(), qty, unit, note].join("\u0001");
  const justSaved = savedSnapshot === snapshot;

  // What is on screen now, for the answers that come back later.
  const latest = useRef({ id: "", photo: "" as string | null, values: {} as Record<string, string> });
  useEffect(() => { latest.current = { id: item?.id ?? "", photo: item?.photo ?? null, values: { qty, note, brand: brand.trim(), name: editName.trim() } }; });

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
    return !Object.keys(updates).length || send(item.id, updates, updates);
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
    if (!open || !["qty", "note", "brand"].some(k => edited.current.has(k))) return;
    const id = setTimeout(() => {
      void saveFields().then(ok => { if (ok && !nameChanged) setSavedSnapshot(snapshot); });
    }, 700);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per edit, not again when the product changes
  }, [qty, note, brand]);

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
    if (!edited.current.has("brand")) setBrand(prev => (prev.trim() === (item.brand || "") ? prev : item.brand || ""));
    if (!edited.current.has("name")) setEditName(prev => (prev.trim() === item.original ? prev : item.original || ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when these values change, not on every new object
  }, [item?.qty, item?.unit, item?.note, item?.brand, item?.original]);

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
      {(qty || item.note) && (
        <div style={{ textAlign: "center", flexShrink: 0, padding: "0 16px 4px" }}>
          {qty && <p style={{ fontSize: 20, fontWeight: 800, color: "var(--color-accent-ink)" }}>{formatQtyUnit(qty, unit, lang)}</p>}
          {item.note && <p style={{ fontSize: 13, color: "var(--color-text-soft)", fontStyle: "italic", marginTop: 4 }}>{item.note}</p>}
        </div>
      )}
      {/* No hay (toggle) + open this product in the Store tab */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "6px 12px 4px", flexShrink: 0 }}>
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
        <button
          type="button"
          onClick={() => onShowStore(item) /* the parent closes the detail itself */}
          style={{
            minHeight: 44, borderRadius: 12, cursor: "pointer", fontFamily: "inherit",
            fontSize: 14, fontWeight: 700, background: "var(--color-accent-soft)", color: "var(--color-accent-ink)",
            border: "2px solid transparent",
          }}
        >
          🛍️ {t(lang, "showInStoreFull")}
        </button>
      </div>
      {/* The staff phrases live in the Store tab. */}
      <div style={{ flexShrink: 0, padding: "8px 12px max(0.5rem, env(safe-area-inset-bottom))" }}>
        <ProductPhotos item={item} name={capitalize(primary)} shelfName={shelfName || displayName} lang={lang} className="w-full" />
        <div className="flex flex-wrap gap-2 mt-2">
          {([["edit", "✏️", "tabEdit"], ["more", "⋯", "more"]] as const).map(([key, icon, label]) => (
            <button key={key} type="button" aria-label={t(lang, label)} onClick={() => setActiveTab(key)}
              className="flex-1 min-h-[52px] px-3 rounded-xl text-[16px] font-bold cursor-pointer bg-card border border-border-light text-text active:brightness-90">
              <span aria-hidden="true">{icon} </span>{t(lang, label)}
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
      <div style={{ textAlign: "center", marginBottom: 10 }}><span style={{ display: "inline-flex", verticalAlign: "middle" }}><EmojiImage emoji={emojiChar} size={32} /></span>{" "}<span style={{ fontSize: 14, fontWeight: 700, color: "var(--color-accent-ink)" }}>{formatQtyUnit(qty, unit, lang)}</span></div>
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
      <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
        {MORE.map(m => (
          <button key={m.key} type="button" onClick={() => setActiveTab(m.key)}
            className="w-full min-h-[60px] flex items-center gap-3 px-4 text-left cursor-pointer active:bg-text/5">
            <span className="text-[22px]" aria-hidden="true">{m.icon}</span>
            <span className="flex-1 min-w-0 text-[17px] text-text">{t(lang, m.label)}</span>
            {m.key === "comm" && comments.length > 0 && <span className="text-[15px] text-text-soft tabular-nums">{comments.length}</span>}
            <IconChevronRight size={20} className="text-text-muted" />
          </button>
        ))}
      </div>
      <button type="button" onClick={() => setActiveTab("del")}
        className="w-full min-h-[56px] mt-4 flex items-center gap-3 px-4 rounded-[14px] text-left text-[17px] font-semibold cursor-pointer"
        style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
        <span className="text-[22px]" aria-hidden="true">🗑</span>{t(lang, "tabDelete")}
      </button>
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
        <button type="button" onClick={() => { edited.current.clear(); closeThenGo(() => setActiveTab("show"), () => onDelete(item.id)); } /* the parent leaves the detail itself */}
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
  // Filter to only manual price entries (skip auto-logged purchases from "done")
  const pricedEntries = prices.filter(p => p.price_value !== null && p.store !== null);
  const cheapestId = stats.bestPrice !== null ? pricedEntries.find(p => Number(p.price_value) === stats.bestPrice)?.id : null;
  const displayPrices = pricedEntries.map(p => ({
    id: p.id,
    store: p.store as string,
    price: formatPrice(Number(p.price_value), p.currency),
    date: relativeTime(p.created_at, lang),
    best: p.id === cheapestId,
  }));
  const emptyPriceMessage = (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 8, color: "var(--color-text-muted)", fontSize: 13, textAlign: "center", padding: 20 }}>
      <span style={{ fontSize: 32, opacity: 0.4 }}>💰</span>
      <span>{t(lang, "noPrices")}</span>
    </div>
  );

  // Add price form (shown when user clicks "+ Añadir precio")
  const addPriceFormBlock = showAddPriceForm ? (
    <div style={{ padding: 10, background: "var(--color-card)", borderRadius: 10, border: "1px solid var(--color-accent)", display: "flex", flexDirection: "column", gap: 6 }}>
      <input type="text" value={newPriceStore} onChange={e => setNewPriceStore(e.target.value)} placeholder={t(lang, "storeExample").replace("{store}", userPopularStore)} className="input" style={{ fontSize: 13, padding: "8px 10px" }} autoFocus />
      <div style={{ display: "flex", gap: 6 }}>
        <input type="number" inputMode="decimal" value={newPriceValue} onChange={e => setNewPriceValue(e.target.value)} aria-label={t(lang, "priceField")} placeholder="0.99" className="input" style={{ flex: 1, fontSize: 13, padding: "8px 10px", textAlign: "left" }} />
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
          {["EUR", "USD", "GBP", "PLN", "CZK", "HUF", "RON", "SEK", "NOK", "DKK", "CHF", "JPY", "CNY", "CAD", "AUD", "MXN", "BRL", "ARS", "CLP", "COP", "PEN", "TRY", "INR", "ZAR"].map(c => (
            <option key={c} value={c} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
              {c} {c === "EUR" ? "€" : c === "USD" ? "$" : c === "GBP" ? "£" : c === "PLN" ? "zł" : c === "JPY" ? "¥" : ""}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" onClick={() => { setShowAddPriceForm(false); setNewPriceStore(""); setNewPriceValue(""); }} style={{ flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, background: "transparent", border: "1px solid color-mix(in srgb, var(--color-text) 10%, transparent)", color: "var(--color-text-soft)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>{t(lang, "cancel")}</button>
        <button type="button" onClick={handleAddPrice} disabled={!newPriceStore.trim() || !newPriceValue.trim()} style={{ flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, background: "var(--color-accent)", border: "none", color: "var(--color-on-accent)", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", opacity: (!newPriceStore.trim() || !newPriceValue.trim()) ? 0.5 : 1 }}>{t(lang, "save")}</button>
      </div>
    </div>
  ) : null;

  const addPriceButton = !showAddPriceForm ? (
    <button type="button" onClick={() => setShowAddPriceForm(true)} style={{ marginTop: "auto", width: "100%", minHeight: 44, padding: "10px 0", borderRadius: 10, background: "transparent", border: "1.5px solid color-mix(in srgb, var(--color-text) 10%, transparent)", color: "var(--color-text-soft)", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>+ {t(lang, "addPrice")}</button>
  ) : null;

  const pricePane = (
    // v1: Simple List
    <div key="p0" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 4, flex: 1, overflow: "auto" }}>
      <div style={{ textAlign: "center", marginBottom: 8 }}><span style={{ display: "inline-flex", verticalAlign: "middle" }}><EmojiImage emoji={emojiChar} size={28} /></span> <span style={{ fontSize: 15, fontWeight: 700 }}>{displayName}</span></div>
      {displayPrices.length === 0 ? emptyPriceMessage : displayPrices.map(p => (
        <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: p.best ? "color-mix(in srgb, var(--color-success) 4%, transparent)" : "var(--color-card)", borderRadius: 10, border: `1px solid ${p.best ? "color-mix(in srgb, var(--color-success) 15%, transparent)" : "var(--color-border)"}` }}>
          <span style={{ fontSize: 14, width: 20, textAlign: "center", flexShrink: 0 }}>{p.best ? "🏷" : "🏪"}</span>
          <span style={{ fontSize: 13, fontWeight: 600, flex: 1 }}>{p.store}</span>
          <span style={{ fontSize: 14, fontWeight: 800, color: p.best ? "var(--color-success)" : "var(--color-text)" }}>{p.price}</span>
          <span style={{ fontSize: 13, color: "var(--color-text-muted)" }}>{p.date}</span>
          {deleteButton(p.id, handleDeletePrice)}
        </div>
      ))}
      {addPriceFormBlock}
      {addPriceButton}
    </div>
  );


  // ── STATS PANE — Computed from real prices ───────────────────────────
  const emptyStatsMessage = (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 8, color: "var(--color-text-muted)", fontSize: 13, textAlign: "center", padding: 20 }}>
      <span style={{ fontSize: 32, opacity: 0.4 }}>📊</span>
      <span>{t(lang, "noStats")}</span>
    </div>
  );

  // Said in words, and only what is known: no "0.00" when nobody wrote a price.
  const times = (n: number) => `${n} ${t(lang, n === 1 ? "timesOne" : "timesMany")}`;
  const days = stats.frequencyDays;
  const statLines: [string, string][] = stats.totalPurchases === 0 ? [] : [
    ["🛒", t(lang, "statBought").replace("{times}", times(stats.totalPurchases))],
    ...(stats.lastPurchase ? [["🕒", t(lang, "statLast").replace("{when}", usedAgo(stats.lastPurchase, lang))] as [string, string]] : []),
    ...(days !== null ? [["📅", days <= 1 ? t(lang, "statDaily") : t(lang, "statEveryDays").replace("{n}", String(days))] as [string, string]] : []),
    ...(stats.pricedCount ? [["💰", (stats.pricedCount === 1 ? t(lang, "statOnePrice") : t(lang, "statMoney"))
      .replace("{total}", formatPrice(stats.totalSpent, stats.currency)).replace("{average}", formatPrice(stats.averagePrice, stats.currency)).replace("{n}", String(stats.pricedCount))] as [string, string]] : []),
    ...(stats.byUser.length > 1 ? [["👥", `${t(lang, "statWho")} ${stats.byUser.map(u => `${u.name === "Unknown" ? t(lang, "someone") : u.name} ${u.count}`).join(", ")}`] as [string, string]] : []),
  ];
  const statsPane = (
    // v1: Dashboard Grid
    <div key="s0" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
      <div style={{ display: "flex", gap: 6 }}>
        {(["list", "all"] as const).map(s => (
          <button key={s} type="button" onClick={() => setStatsScope(s)}
            style={{ flex: 1, minHeight: 44, borderRadius: 999, border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600,
              background: statsScope === s ? "var(--color-accent)" : "color-mix(in srgb, var(--color-text) 6%, transparent)",
              color: statsScope === s ? "var(--color-on-accent)" : "var(--color-text-soft)" }}>
            {t(lang, s === "list" ? "thisList" : "allMyLists")}
          </button>
        ))}
      </div>
      {stats.totalPurchases === 0 ? emptyStatsMessage : (
        <ul className="flex flex-col gap-2 list-none p-0 m-0">
          {statLines.map(([icon, text]) => (
            <li key={text} className="flex items-start gap-3 p-3.5 rounded-xl bg-card border border-border-light text-[17px] leading-snug text-text">
              <span aria-hidden="true">{icon}</span><span className="min-w-0">{text}</span>
            </li>
          ))}
        </ul>
      )}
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
      <span>{t(lang, "noComments")}</span>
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


  // ── HISTORY PANE — Real events from Supabase ─────────────────────────
  // Color map for event types
  const eventColor = (type: string): string => {
    if (type === "created") return "var(--color-success)";
    if (type === "qty_changed" || type === "unit_changed") return "var(--color-info)";
    if (type === "important") return "var(--color-danger)";
    if (type === "note_changed") return "#c76dff";
    if (type === "purchased") return "var(--color-success)";
    if (type === "translated") return "#34d6c0";
    if (type === "price_added") return "var(--color-shelf)";
    if (type === "comment") return "var(--color-accent)";
    return "var(--color-text-soft)";
  };
  const displayHistory = history.map(h => ({
    id: h.id,
    t: relativeTime(h.created_at, lang),
    icon: h.icon || "📝",
    text: historyText(h, lang),
    color: eventColor(h.event_type),
  }));
  const emptyHistMessage = (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 8, color: "var(--color-text-muted)", fontSize: 13, textAlign: "center", padding: 20 }}>
      <span style={{ fontSize: 32, opacity: 0.4 }}>📋</span>
      <span>{t(lang, "noHistory")}</span>
    </div>
  );

  const histPane = (
    // v1: Timeline Dots
    <div key="h0" style={{ padding: "12px 16px 12px 32px", position: "relative", flex: 1, overflow: "auto" }}>
      {displayHistory.length === 0 ? emptyHistMessage : (
        <>
          <div style={{ position: "absolute", left: 22, top: 36, bottom: 16, width: 2, background: "color-mix(in srgb, var(--color-text) 6%, transparent)" }} />
          {displayHistory.map(e => (
            <div key={e.id} style={{ position: "relative", padding: "6px 0 14px 16px" }}>
              <div style={{ position: "absolute", left: -6, top: 10, width: 10, height: 10, borderRadius: "50%", background: e.color, border: "2px solid var(--color-bg, #0d1017)" }} />
              <div style={{ fontSize: 13, color: "var(--color-text-muted)" }}>{e.t}</div>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{e.icon} {e.text}</div>
            </div>
          ))}
        </>
      )}
    </div>
  );


  const title: TranslationKey = activeTab === "edit" ? "tabEdit" : activeTab === "del" ? "tabDelete" : MORE.find(m => m.key === activeTab)?.label ?? "more";
  const paneContent: Record<DetailTab, React.ReactNode> = {
    show: showPane,
    edit: editPane,
    more: morePane,
    trans: transPane,
    del: delPane,
    price: pricePane,
    stats: statsPane,
    comm: commPane,
    hist: histPane,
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
        <button type="button" onClick={activeTab === "show" ? onClose : () => { if (activeTab === "edit") leave.current(); up(); }} aria-label={t(lang, "back")}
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
