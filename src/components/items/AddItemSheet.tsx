import { canKeep, dropNew, isNew, isWaiting, keepAndSend } from "../../lib/outbox";
import { isNetworkError } from "../../lib/netError";
import { useState, useRef, useEffect, type FormEvent, type KeyboardEvent, type ChangeEvent, type MouseEvent } from "react";
import { parseQty, type ParsedQty } from "../../lib/qtyParser";
import { translateProduct } from "../../lib/translate";
import { addItemKept, deleteItem, updateItem } from "../../hooks/useItems";
import { t } from "../../data/i18n";
import { getEnabledLangs } from "../../lib/langConfig";
import { lookupProduct, preloadDictionary, suggest, type DictSuggestion } from "../../lib/dictSuggest";
import { exactSuggestion, otherNames, shownName } from "../../lib/suggestRank";
import { uploadItemPhoto, photoThumb, photoErrorText } from "../../lib/photoUpload";
import { capitalize, primaryName, secondaryName } from "../../lib/names";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";
import { closeThenGo, useBackToClose } from "../../lib/router";
import { linkIn } from "../../lib/sharedRecipe";
import { IS_DEMO, type Item } from "../../lib/pocketbase";
import { productKeyOf } from "../../hooks/usePurchases";
import ItemIcon from "./ItemIcon";
import QuantityField from "./QuantityField";
import { IconAlert, IconCamera, IconCheck, IconNote } from "../ui/icons";

interface AddItemSheetProps {
  open: boolean;
  onClose: () => void;
  listId: string;
  /** What the list has now, to say when a product is already there. */
  items: Item[];
  userLang: string;
  /** Language of the list's country (primary names). */
  shelfLang: string;
  userId: string;
  userName: string;
  onItemAdded: (item: Item) => void;
  onItemChanged: (itemId: string, updates: Partial<Item>) => void;
  onItemRemoved: (itemId: string) => void;
  /** Takes a product out of "No hay", back to the ones to buy, with the
   *  quantity typed now (or none). */
  onPutBack: (item: Item, amount: { qty: string; unit: string }) => void;
  /** Something about the added product couldn't be saved. */
  onSaveFailed: () => void;
  /** Someone is buying right now ("Marta is shopping. …"). */
  shopperNote?: string;
  /** A link typed or pasted here: it is a recipe's. */
  onRecipe: (link: string) => void;
}

// 3.3 — bottom sheet to add products, glued to the keyboard.
//  1. Only the search field shows; results grow upwards from it (best match
//     next to the field, «as typed» right on top of it).
//  2. Tapping a result ADDS it at once (a dictionary product with its
//     translations, no Claude call; «as typed» is translated).
//  3. "✓ Added" then offers quantity, unit, important, brand/note and photo,
//     which change that item, plus Undo. Typing the next product hides them.
export default function AddItemSheet({
  open,
  onClose,
  listId,
  items,
  userLang,
  shelfLang,
  userId,
  userName,
  onItemAdded,
  onItemChanged,
  onItemRemoved,
  onPutBack,
  onSaveFailed,
  shopperNote,
  onRecipe,
}: AddItemSheetProps) {
  const lang = userLang;

  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<DictSuggestion[]>([]);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [adding, setAdding] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // The item just added: the options below edit it.
  const [last, setLast] = useState<Item | null>(null);
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [note, setNote] = useState("");
  const [brand, setBrand] = useState("");
  const [showExtra, setShowExtra] = useState(false);
  // It is in the list, or bought and still there: asked before adding it.
  const [repeat, setRepeat] = useState<{ item: Item; picked: DictSuggestion | null; qty: string; unit: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const suggestionReqId = useRef(0);
  // The second tap of a double tap would land on what has just appeared in
  // the same place.
  const changedAt = useRef(0);
  const ignoreDoubleTap = (e: MouseEvent) => {
    if (Date.now() - changedAt.current < 500) { e.preventDefault(); e.stopPropagation(); }
  };
  const keyboardInset = useKeyboardInset(open);

  const targetLangs = [...new Set([userLang, shelfLang, "en", ...getEnabledLangs()])];
  const mineOf = (s: DictSuggestion) => s.translations[userLang] || s.key;

  useEffect(() => {
    preloadDictionary();
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Fetch suggestions as the user types. The suggestionReqId guard prevents a
  // slow response from overwriting a later, faster one.
  useEffect(() => {
    const query = input.trim();
    if (query.length < 2) {
      setSuggestions([]);
      setHighlightedIdx(-1);
      return;
    }
    const reqId = ++suggestionReqId.current;
    // "8 paquetes de leche" looks for "leche", unless all of it is a name.
    const name = parseQty(query).text;
    suggest(query, userLang, 8, shelfLang).then(results => (
      name === query || exactSuggestion(results) ? results : suggest(name, userLang, 8, shelfLang)
    )).then(results => {
      if (reqId !== suggestionReqId.current) return;
      setSuggestions(results);
      setHighlightedIdx(-1);
    });
  }, [input, userLang, shelfLang]);

  // Whose options are on screen, for what comes back later.
  const shownId = useRef("");
  useEffect(() => { shownId.current = last?.id ?? ""; }, [last?.id]);

  // Typed quantity / brand / note reach the added item after a short pause.
  useEffect(() => {
    if (!last) return;
    if (qty === (last.qty || "") && note === (last.note || "") && brand === (last.brand || "")) return;
    const id = setTimeout(() => { void patchLast({ qty, note, brand }); }, 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- patchLast reads `last` itself
  }, [qty, note, brand, last]);

  // Without a connection it waits on this device, like the product itself.
  const save = async (item: Item, updates: Partial<Item>): Promise<Item | null> => {
    const keep = async () => {
      const result = await keepAndSend(item, updates);
      if (result === "failed" || result === "gone") throw new Error(result);
      return null;
    };
    if (!IS_DEMO && canKeep(updates, item.id) && (isNew(item.id) || isWaiting())) return keep();
    try { return await updateItem(item.id, updates); } catch (err) {
      if (isNetworkError(err) && canKeep(updates, item.id)) return keep();
      throw err;
    }
  };

  const patchLast = async (updates: Partial<Pick<Item, "qty" | "unit" | "note" | "brand" | "photo" | "important">>) => {
    if (!last) return;
    const before = last;
    setLast(prev => (prev ? { ...prev, ...updates } : prev));
    try {
      const saved = await save(last, updates);
      onItemChanged(last.id, updates);
      if (saved) setLast(prev => (prev && prev.id === saved.id ? saved : prev));
    } catch (err) {
      console.error("[AddItem] update failed", err);
      // Shown as it still is on the server.
      setLast(prev => (prev && prev.id === before.id ? { ...prev, ...Object.fromEntries(Object.keys(updates).map(k => [k, before[k as keyof Item]])) } : prev));
      if (shownId.current === before.id) {
        if ("qty" in updates) setQty(before.qty || "");
        if ("unit" in updates) setUnit(before.unit || "");
        if ("note" in updates) setNote(before.note || "");
        if ("brand" in updates) setBrand(before.brand || "");
      }
      onSaveFailed();
    }
  };

  // What was typed last (it is saved after a short pause) isn't lost by
  // closing, or by going on to the next product, before that.
  const saveOptions = () => {
    if (last && (qty !== (last.qty || "") || note !== (last.note || "") || brand !== (last.brand || ""))) void patchLast({ qty, note, brand });
  };

  const clearOptions = () => {
    setQty("");
    setUnit("");
    setNote("");
    setBrand("");
    setShowExtra(false);
  };

  const reset = () => {
    setInput("");
    setSuggestions([]);
    setHighlightedIdx(-1);
    setLast(null);
    setRepeat(null);
    clearOptions();
  };

  const close = () => {
    saveOptions();
    reset();
    onClose();
  };
  // Back closes the sheet instead of leaving the app.
  useBackToClose(open, close);

  const translateInTime = (text: string) => Promise.race([
    translateProduct(text, targetLangs, userLang, shelfLang),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Translation timeout")), isWaiting() ? 3000 : 15000)),
  ]);

  // What was typed, without its quantity, unless all of it is a product.
  const readTyped = async (text: string): Promise<ParsedQty> => {
    const parsed = parseQty(text);
    if (parsed.text === text.trim()) return parsed;
    const whole = await lookupProduct(text, userLang, shelfLang).catch(() => undefined);
    return whole ? { qty: null, unit: null, text: text.trim() } : parsed;
  };

  // Adds a dictionary product (with its translations) or the typed text
  // (translated, never blocking the add), then shows the options for it.
  const addProduct = async (picked: DictSuggestion | null, again = false) => {
    const typed = input.trim();
    if (adding || (!picked && !typed)) return;
    saveOptions();
    // Picked as the singular/plural of what was typed ("tomates" → tomate):
    // the item keeps the typed form, in my language.
    setAdding(true);
    const read = await readTyped(typed);
    const parsed = picked ? { ...read, text: picked.typed ?? mineOf(picked) } : read;
    setSubmitError(null);

    let translations: Record<string, string> = { [userLang]: parsed.text, en: parsed.text };
    let category = "other";
    if (picked && picked.translations[shelfLang]) {
      translations = { ...picked.translations };
      if (picked.typed && picked.matchLang === userLang) translations[userLang] = parsed.text;
      category = picked.category || "other";
    } else {
      try {
        const result = await translateInTime(parsed.text);
        translations = result.translations;
        category = result.category;
      } catch (err) {
        console.warn("[AddItem] Translation failed, adding with original text:", err);
      }
    }

    const key = productKeyOf({ original: parsed.text, translations });
    const same = again ? undefined : items.filter(i => productKeyOf(i) === key).sort((a, b) => Number(a.checked || !!a.unavailable) - Number(b.checked || !!b.unavailable))[0];
    if (same) {
      setLast(null);
      setRepeat({ item: same, picked, qty: parsed.qty || "", unit: parsed.unit || "" });
      changedAt.current = Date.now();
      inputRef.current?.blur();
      setAdding(false);
      return;
    }
    setRepeat(null);

    try {
      const created = await addItemKept({
        listId,
        original: parsed.text,
        translations,
        category,
        qty: parsed.qty || "",
        unit: parsed.unit || "",
        note: "",
        brand: "",
        photo: null,
        important: false,
        addedBy: userId,
        addedByName: userName,
      });
      setInput("");
      setSuggestions([]);
      setHighlightedIdx(-1);
      clearOptions();
      setQty(created.qty || "");
      setUnit(created.unit || "");
      // The server may bring back the brand of the last time: show it, or the
      // effect above would take the empty field for an edit and erase it.
      setBrand(created.brand || "");
      setNote(created.note || "");
      setLast(created);
      changedAt.current = Date.now();
      inputRef.current?.blur();
      onItemAdded(created);
    } catch (err) {
      setSubmitError(t(lang, "addFailed"));
      console.error("[AddItem] Insert failed:", err);
      setTimeout(() => setSubmitError(null), 5000);
    } finally {
      setAdding(false);
    }
  };

  const undoLast = async () => {
    if (!last) return;
    const undone = last;
    setLast(null);
    clearOptions();
    inputRef.current?.focus();
    onItemRemoved(undone.id);
    if (!IS_DEMO && dropNew(undone.id)) return;
    try { await deleteItem(undone.id); } catch (err) {
      if ((err as { status?: number }).status === 404) return; // gone already
      console.error("[AddItem] undo failed", err);
      onItemAdded(undone);
      onSaveFailed();
    }
  };

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setPhotoError("");
    try {
      const url = await uploadItemPhoto(file);
      if (url) await patchLast({ photo: url });
    } catch (err) {
      setPhotoError(photoErrorText(err, lang));
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // An exact match in whatever language was typed: no «as typed» row, and
  // Enter adds it.
  const exact = exactSuggestion(suggestions);

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (suggestions.length > 0) {
        setSuggestions([]);
        setHighlightedIdx(-1);
        return;
      }
      close();
      return;
    }
    if (suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIdx(i => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIdx(i => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === "Tab" && highlightedIdx >= 0) {
      e.preventDefault();
      void addProduct(suggestions[highlightedIdx]);
    }
  };

  // Enter: the highlighted result, else an exact match, else as typed.
  const openRecipe = (text: string) => closeThenGo(close, () => onRecipe(linkIn(text)));
  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (linkIn(input)) { openRecipe(input); return; }
    void addProduct(highlightedIdx >= 0 ? suggestions[highlightedIdx] : exact ?? null);
  };

  // Several lines pasted: each one becomes a product.
  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (linkIn(text)) { e.preventDefault(); openRecipe(text); return; }
    if (!/[\r\n]/.test(text)) return;
    e.preventDefault();
    const lines = text.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean).slice(0, 50);
    for (const line of lines) void readTyped(line).then(parsed => {
      void translateInTime(parsed.text)
        .catch(() => ({ translations: { [userLang]: parsed.text, en: parsed.text }, category: "other" }))
        .then(r => addItemKept({
          listId, original: parsed.text, translations: r.translations, category: r.category,
          qty: parsed.qty || "", unit: parsed.unit || "", note: "", addedBy: userId, addedByName: userName,
        }))
        .then(onItemAdded)
        .catch(err => { console.error("[AddItem paste] Insert failed:", err); onSaveFailed(); });
    });
  };

  if (!open) return null;

  const typing = input.trim().length > 0;
  const showSuggestions = input.trim().length >= 2;
  const lastNamed = last ? { original: last.original, translations: last.translations } : null;
  const toggleStyle = (active: boolean, color: string) => ({
    background: active ? `color-mix(in srgb, ${color} 15%, transparent)` : "color-mix(in srgb, var(--color-text) 6%, transparent)",
    color: active ? color : "var(--color-text-soft)",
  });

  return (
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label={t(lang, "addProduct")}>
      <div className="absolute inset-0 bg-black/55" onClick={close} />
      <form
        onSubmit={handleSubmit}
        className="absolute left-0 right-0 bg-card rounded-t-[20px] border-t border-border-light px-3 pt-3 flex flex-col gap-2 overflow-y-auto"
        style={{
          bottom: keyboardInset,
          paddingBottom: keyboardInset ? 8 : "max(8px, env(safe-area-inset-bottom))",
          maxHeight: `calc(100dvh / var(--zoom, 1) - ${keyboardInset + 24}px)`,
        }}
      >
        {/* While typing: results fill the space above the field, best match
            next to it, «as typed» right on top of it (unless there's an
            exact match). A tap adds the product. */}
        {showSuggestions && !repeat && (
          <div className="flex-1 min-h-0 rounded-[14px] bg-bg overflow-y-auto flex flex-col-reverse" role="listbox">
            {!exact && (
              <button
                type="button"
                role="option"
                aria-selected={highlightedIdx === -1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => addProduct(null)}
                disabled={adding}
                className="shrink-0 w-full flex items-center gap-3 px-3 min-h-[52px] text-left cursor-pointer disabled:opacity-50"
              >
                <span className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 bg-card" aria-hidden="true">✍️</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-semibold text-text truncate">«{input.trim()}»</span>
                  <span className="block text-[13px] truncate" style={{ color: "var(--color-secondary-name)" }}>{t(lang, "asTyped")}</span>
                </span>
              </button>
            )}
            {suggestions.map((s, i) => {
              // Big: the name in the language that matched what was typed.
              // Small: the country's name and mine, when they differ.
              const shown = shownName(s, userLang);
              const others = otherNames(s, userLang, shelfLang);
              return (
                <button
                  key={`${s.key}-${i}`}
                  type="button"
                  role="option"
                  aria-selected={i === highlightedIdx}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addProduct(s)}
                  disabled={adding}
                  className="shrink-0 w-full flex items-center gap-3 px-3 min-h-[52px] py-1 text-left cursor-pointer border-b border-border disabled:opacity-50"
                  style={{ background: i === highlightedIdx ? "color-mix(in srgb, var(--color-accent) 10%, transparent)" : "transparent" }}
                >
                  <ItemIcon name={s.translations.en || s.key} category={s.category} size={32} />
                  <span className="flex-1 min-w-0">
                    {s.fuzzy && <span className="block text-[13px] text-text-soft">{t(lang, "didYouMean")}</span>}
                    <span className="block text-[15px] font-semibold text-text truncate">{shown}</span>
                    {others.length > 0 && (
                      <span className="block text-[13px] truncate" style={{ color: "var(--color-primary-name)" }}>{others.join(" · ")}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="relative shrink-0">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => { setInput(e.target.value); setRepeat(null); }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={last ? t(lang, "addAnother") : t(lang, "addProduct")}
            enterKeyHint="done"
            className="w-full h-11 px-3.5 rounded-xl bg-bg border border-border-light text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent"
          />
          {adding && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-text-muted animate-pulse">…</span>}
        </div>

        {repeat && (
          <div role="alertdialog" aria-label={t(lang, "addProduct")} onClickCapture={ignoreDoubleTap} className="flex flex-col gap-3 px-1 py-2 shrink-0">
            <p className="text-[17px] font-semibold text-text">
              {t(lang, repeat.item.unavailable ? "inUnavailable" : repeat.item.checked ? "alreadyBought" : "alreadyInList").replace("{name}", capitalize(repeat.item.translations?.[userLang] || repeat.item.original))}{" "}
              {t(lang, repeat.item.checked || repeat.item.unavailable ? "putItBack" : "addItAgain")}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setRepeat(null); setInput(""); inputRef.current?.focus(); }}
                className="flex-1 min-h-12 rounded-xl text-[16px] font-bold cursor-pointer bg-bg border border-border-light text-text">
                {t(lang, "no")}
              </button>
              <button type="button" disabled={adding}
                onClick={() => {
                  if (!repeat.item.unavailable) { void addProduct(repeat.picked, true); return; }
                  onPutBack(repeat.item, { qty: repeat.qty, unit: repeat.unit });
                  reset();
                  inputRef.current?.focus();
                }}
                className="flex-1 min-h-12 rounded-xl text-[16px] font-bold cursor-pointer text-on-accent disabled:opacity-50" style={{ background: "var(--color-accent)" }}>
                {t(lang, "yes")}
              </button>
            </div>
          </div>
        )}

        {submitError && (
          <div className="px-3 py-2 rounded-xl text-[13px] font-semibold shrink-0" style={{ background: "color-mix(in srgb, var(--color-danger) 10%, transparent)", color: "var(--color-important)" }}>
            {submitError}
          </div>
        )}

        {photoError && (
          <div role="alert" className="px-3 py-2 rounded-xl text-[13px] font-semibold shrink-0" style={{ background: "color-mix(in srgb, var(--color-danger) 10%, transparent)", color: "var(--color-important)" }}>
            {photoError}
          </div>
        )}

        {/* Just added: what it is, Undo, and its options. */}
        {last && lastNamed && !typing && (
          <div className="contents" onClickCapture={ignoreDoubleTap}>
            <div className="flex items-center gap-3 px-1 shrink-0">
              <ItemIcon name={last.translations?.en || last.original} category={last.category} size={32} />
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-bold truncate" style={{ color: "var(--color-primary-name)" }}>
                  <span style={{ color: "var(--color-success)" }}>✓ </span>{primaryName(lastNamed, shelfLang)}
                </span>
                <span className="block text-[13px] truncate" style={{ color: "var(--color-secondary-name)" }}>
                  {[secondaryName(lastNamed, shelfLang, userLang), t(lang, "added")].filter(Boolean).join(" · ")}
                </span>
              </span>
              <button type="button" onClick={undoLast}
                className="shrink-0 h-11 px-4 rounded-full text-[14px] font-semibold cursor-pointer"
                style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
                {t(lang, "undo")}
              </button>
            </div>

            {shopperNote && <p role="status" className="px-1 text-[14px] font-semibold shrink-0" style={{ color: "var(--color-accent-ink)" }}>🛒 {shopperNote}</p>}

            <QuantityField qty={qty} unit={unit} lang={lang} onQty={setQty}
              onUnit={u => { setUnit(u); void patchLast({ unit: u }); }} />

            {showExtra && (
              <div className="flex gap-1.5 shrink-0">
                <input type="text" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t(lang, "brand")}
                  className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-bg border border-border text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent" />
                <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(lang, "note")}
                  className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-bg border border-border text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent" />
              </div>
            )}

            {/* Important · Brand & note · Photo · Done */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button type="button" onClick={() => patchLast({ important: !last.important })} aria-pressed={last.important}
                className="h-11 px-3 rounded-xl flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer"
                style={toggleStyle(last.important, "var(--color-important)")}>
                <IconAlert size={18} /> {t(lang, "important")}
              </button>
              <button type="button" onClick={() => setShowExtra(v => !v)} aria-pressed={showExtra || !!brand || !!note}
                className="h-11 px-3 rounded-xl flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer min-w-0"
                style={toggleStyle(showExtra || !!brand || !!note, "var(--color-accent-ink)")}>
                <IconNote size={18} /> {t(lang, "brandAndNote")}
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}
                aria-label={t(lang, "addPhoto")}
                className="w-11 h-11 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0 overflow-hidden"
                style={toggleStyle(!!last.photo, "var(--color-accent-ink)")}>
                {last.photo ? <img key={last.photo} src={photoThumb(last.photo)} onError={e => { e.currentTarget.style.visibility = "hidden"; }} alt="" className="w-full h-full object-cover" /> : uploading ? "…" : <IconCamera size={20} />}
              </button>
              <button type="button" onClick={close}
                className="flex-1 min-w-[110px] h-11 px-3 rounded-xl flex items-center justify-center gap-1.5 text-[15px] font-bold text-on-accent cursor-pointer"
                style={{ background: "var(--color-accent)" }}>
                <IconCheck size={20} strokeWidth={2.6} /> {t(lang, "sheetDone")}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
