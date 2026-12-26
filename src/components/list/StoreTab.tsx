import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Item } from "../../lib/pocketbase";
import { t, formatQtyUnit } from "../../data/i18n";
import { primaryName, secondaryName, capitalize } from "../../lib/names";
import ProductPhotos from "../items/ProductPhotos";
import ZoomablePhoto from "../items/ZoomablePhoto";
import ItemPhoto from "../items/ItemPhoto";
import ProductOptions, { type ProductPane } from "../items/ProductOptions";
import Sheet from "../ui/Sheet";
import { useDialog } from "../../hooks/useDialog";
import { closeThenGo, useBackToClose } from "../../lib/router";
import { useStorePhrases } from "../../hooks/useStorePhrases";
import { incrementPhraseUsage } from "../../lib/storePhrasesStore";
import { IconBack, IconChevronDown, IconChevronRight } from "../ui/icons";

interface StoreTabProps {
  /** Pending items, already in list order. */
  items: Item[];
  /** Item to open on (from "Mostrar en la tienda"). */
  startItemId: string | null;
  /** Opens with that product filling the screen. */
  startShowing?: boolean;
  listLang: string;
  userLang: string;
  onBought: (itemId: string) => void;
  onUnavailable: (itemId: string) => void;
  /** Opens one of the product's screens; Back returns here. */
  onOption: (item: Item, pane: ProductPane) => void;
}

// What the staff needs to find the right product: how many and in what
// (units, packs, kg…), the brand and my note. Labels and units in the
// country's language, with mine small next to them.
function StoreDetails({ item, listLang, userLang }: { item: Item; listLang: string; userLang: string }) {
  const label = (key: "quantity" | "brand" | "note" | "substitute") => {
    const theirs = t(listLang, key), mine = t(userLang, key);
    return theirs === mine ? theirs : `${theirs} · ${mine}`;
  };
  const qtyTheirs = formatQtyUnit(item.qty, item.unit, listLang);
  const qtyMine = formatQtyUnit(item.qty, item.unit, userLang);
  const rows: Array<{ key: string; label: string; value: string; sub?: string }> = [];
  if (qtyTheirs) rows.push({ key: "qty", label: label("quantity"), value: qtyTheirs, sub: qtyMine !== qtyTheirs ? qtyMine : undefined });
  if (item.brand?.trim()) rows.push({ key: "brand", label: label("brand"), value: item.brand.trim() });
  if (item.note?.trim()) rows.push({ key: "note", label: label("note"), value: item.note.trim() });
  if (item.substitute) {
    const it = { original: item.substitute, translations: item.substitute_tr };
    rows.push({ key: "note", label: label("substitute"), value: primaryName(it, listLang), sub: secondaryName(it, listLang, userLang) || undefined });
  }
  if (!rows.length) return null;
  return (
    <div className="mt-5 w-full max-w-[420px] rounded-[14px] bg-card divide-y divide-border text-left overflow-hidden">
      {rows.map(r => (
        <div key={r.label} className="px-4 py-2.5">
          <div className="text-[13px] font-semibold uppercase tracking-wide text-text-muted">{r.label}</div>
          <div className={`${r.key === "note" ? "text-[18px] font-semibold" : "text-[24px] font-extrabold"} text-text leading-tight break-words`}>{r.value}</div>
          {r.sub && <div className="text-[13px] text-text-soft">{r.sub}</div>}
        </div>
      ))}
    </div>
  );
}

/** The product and nothing else, to hand the phone over. */
function FullScreen({ lang, label, onClose, children }: { lang: string; label: string; onClose: () => void; children: ReactNode }) {
  useBackToClose(true, onClose);
  const box = useDialog<HTMLDivElement>(true, onClose);
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-50 bg-bg flex flex-col"
      style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center-safe text-center px-5 py-4 *:shrink-0">{children}</div>
      <div className="shrink-0 px-3 pt-2" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <button type="button" onClick={onClose} className="w-full min-h-[56px] rounded-2xl bg-card text-[17px] font-bold text-text cursor-pointer active:brightness-90">{t(lang, "close")}</button>
      </div>
    </div>,
    document.body,
  );
}

// 3.7 — one pending product at a time, big, in the list country's language,
// to show at the counter. Phrases for the staff fold at the bottom; the
// chosen one shows full width on top until tapped.
export default function StoreTab({ items, startItemId, startShowing = false, listLang, userLang, onBought, onUnavailable, onOption }: StoreTabProps) {
  const lang = userLang;
  const phrases = useStorePhrases();
  const [currentId, setCurrentId] = useState<string | null>(startItemId);
  const [showPhrases, setShowPhrases] = useState(false);
  // The product whose options are open: they close if someone else takes it
  // away, instead of passing to the next one.
  const [moreOf, setMoreOf] = useState<string | null>(null);
  // The one filling the screen, for the staff to read.
  const [showing, setShowing] = useState<string | null>(startShowing ? startItemId : null);
  const [phraseKey, setPhraseKey] = useState<string | null>(null);

  useEffect(() => {
    if (startItemId) setCurrentId(startItemId);
  }, [startItemId]);

  // Stay on the same product while the list changes; fall back to the first.
  const index = useMemo(() => {
    const i = items.findIndex(it => it.id === currentId);
    return i >= 0 ? i : 0;
  }, [items, currentId]);
  const item = items[index];
  if (moreOf && moreOf !== item?.id) setMoreOf(null);
  if (showing && showing !== item?.id) setShowing(null);
  const go = (delta: number) => {
    if (!items.length) return;
    setCurrentId(items[(index + delta + items.length) % items.length].id);
  };

  // It leaves this screen: on to the next one.
  const settledAt = useRef(0);
  const settle = (act: (id: string) => void) => {
    // The second tap of a double tap would land on the next product.
    if (!item || Date.now() - settledAt.current < 600) return;
    settledAt.current = Date.now();
    if (items.length > 1) go(1);
    act(item.id);
  };

  const phrase = phraseKey ? phrases.find(p => p.key === phraseKey) : null;

  // What the staff reads: the chosen phrase right on top of the product's name,
  // its photo if it has one, then its details. `full`: nothing else on screen.
  const staffView = (full: boolean) => (
          <>
            <div className="w-full max-w-[420px] flex items-center justify-center">
              {phrase && (
                <button type="button" onClick={() => setPhraseKey(null)} aria-label={t(lang, "tapToClose")}
                  className="flex-1 min-w-0 mb-3 px-4 py-3 rounded-[18px] text-center cursor-pointer"
                  style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
                  <div className="text-[24px] font-extrabold leading-tight">
                    {phrase.emoji} {phrase.translations[listLang] || phrase.translations.en || phrase.key}
                  </div>
                  {listLang !== userLang && phrase.translations[userLang] && (
                    <div className="text-[13px] mt-1 opacity-75">{phrase.translations[userLang]}</div>
                  )}
                </button>
              )}
            </div>
            <div className={`${full ? "text-[72px]" : "text-[52px]"} font-extrabold leading-[1.05] break-words max-w-full`}
              style={{ color: item.important ? "var(--color-important)" : "var(--color-primary-name)" }}>
              {primaryName(item, listLang)}
            </div>
            {!full && secondaryName(item, listLang, userLang) && (
              <div className="mt-2 text-[17px]" style={{ color: "var(--color-secondary-name)" }}>
                {secondaryName(item, listLang, userLang)}
              </div>
            )}
            {item.photo && (
              <ZoomablePhoto src={item.photo} name={primaryName(item, listLang)} lang={lang} className="mt-4 max-w-full">
                <ItemPhoto key={item.photo} src={item.photo} lang={lang} className="max-w-full max-h-[calc(36dvh/var(--zoom,1))] w-auto object-contain rounded-[16px]" />
              </ZoomablePhoto>
            )}
            <StoreDetails item={item} listLang={listLang} userLang={userLang} />
          </>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center-safe text-center px-5 py-4 *:shrink-0">
        {item ? staffView(false)
        : (
          <div className="text-text-soft">
            <div className="text-5xl mb-3 opacity-40">🎉</div>
            {t(lang, "storeEmpty")}
          </div>
        )}
      </div>

      {items.length > 0 && (
        <div className="shrink-0 flex items-center justify-between px-3 pb-2">
          <button type="button" onClick={() => go(-1)} aria-label={t(lang, "previous")}
            className="w-14 h-14 rounded-full bg-card flex items-center justify-center text-text cursor-pointer active:bg-text/10">
            <IconBack size={26} />
          </button>
          <span className="text-[15px] font-semibold text-text-soft tabular-nums">
            {t(lang, "storeOf").replace("{n}", String(index + 1)).replace("{total}", String(items.length))}
          </span>
          <button type="button" onClick={() => go(1)} aria-label={t(lang, "next")}
            className="w-14 h-14 rounded-full bg-card flex items-center justify-center text-text cursor-pointer active:bg-text/10">
            <IconChevronRight size={26} />
          </button>
        </div>
      )}

      {item && (
        <div className="shrink-0 flex gap-2 px-3 pb-3">
          <button type="button" onClick={() => setShowing(item.id)} aria-haspopup="dialog"
            className="flex-1 min-h-[52px] px-2 rounded-xl text-[16px] font-bold cursor-pointer" style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
            <span aria-hidden="true">🛍️ </span>{t(lang, "showInStoreFull")}
          </button>
          <button type="button" onClick={() => { setShowPhrases(false); setMoreOf(item.id); }} aria-haspopup="dialog"
            className="flex-1 min-h-[52px] px-2 rounded-xl text-[16px] font-bold cursor-pointer bg-card border border-border-light text-text active:brightness-90">
            {t(lang, "more")}
          </button>
        </div>
      )}

      {item && showing === item.id && <FullScreen lang={lang} label={primaryName(item, listLang)} onClose={() => setShowing(null)}>{staffView(true)}</FullScreen>}

      {item && (
        <Sheet open={moreOf === item.id} onClose={() => setMoreOf(null)} title={capitalize(primaryName(item, listLang))} closeLabel={t(lang, "close")}>
          <div className="flex flex-col gap-3 pb-1">
            <button type="button" onClick={() => { setMoreOf(null); settle(onBought); }}
              className="w-full min-h-[52px] px-4 rounded-[14px] text-[17px] font-bold cursor-pointer" style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
              ✓ {t(lang, "gotIt")}
            </button>
            <button type="button" onClick={() => { setMoreOf(null); settle(onUnavailable); }}
              className="w-full min-h-[52px] px-4 rounded-[14px] text-[17px] font-bold cursor-pointer" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
              🚫 {t(lang, "notHere")}
            </button>
            {/* Not where I speak the country's language: I can just ask. */}
            {listLang !== userLang && <div className="rounded-[14px] bg-bg overflow-hidden">
              <button type="button" onClick={() => setShowPhrases(v => !v)} aria-expanded={showPhrases}
                className="w-full min-h-[56px] flex items-center gap-3 px-4 cursor-pointer">
                <span className="text-[22px]" aria-hidden="true">🗣️</span>
                <span className="flex-1 text-left text-[17px] text-text">{t(lang, "phrasesForStaff")}</span>
                <IconChevronDown size={20} className={`text-text-muted transition-transform ${showPhrases ? "rotate-180" : ""}`} />
              </button>
              {showPhrases && (
                <div className="divide-y divide-border border-t border-border">
                  {phrases.map(p => (
                    <button key={p.key} type="button"
                      onClick={() => { setPhraseKey(p.key); setMoreOf(null); void incrementPhraseUsage(p.key); }}
                      className="w-full min-h-[48px] flex items-center gap-3 px-4 py-1.5 text-left cursor-pointer active:bg-text/5">
                      <span className="text-lg" aria-hidden="true">{p.emoji}</span>
                      {/* In the country's language, as it will be shown; mine small below. */}
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-semibold text-text truncate">
                          {capitalize(p.translations[listLang] || p.translations.en || p.translations[userLang] || p.key)}
                        </span>
                        {listLang !== userLang && p.translations[userLang] && p.translations[userLang] !== p.translations[listLang] && (
                          <span className="block text-[13px] truncate" style={{ color: "var(--color-secondary-name)" }}>{p.translations[userLang]}</span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>}
            {/* Pictures of the product, to show the staff what it looks like. */}
            <ProductPhotos shelfName={primaryName(item, listLang)} brand={item.brand} lang={lang} className="w-full" />
            <div>
              <ProductOptions lang={lang} className="bg-bg" onPick={pane => closeThenGo(() => setMoreOf(null), () => onOption(item, pane))} />
            </div>
          </div>
        </Sheet>
      )}
    </div>
  );
}
