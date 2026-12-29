import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Item } from "../../lib/pocketbase";
import { t, amountOf } from "../../data/i18n";
import { primaryName, secondaryName, capitalize } from "../../lib/names";
import ProductPhotos from "../items/ProductPhotos";
import ZoomablePhoto from "../items/ZoomablePhoto";
import ItemPhoto from "../items/ItemPhoto";
import ItemIcon from "../items/ItemIcon";
import ProductMenu from "../items/ProductMenu";
import WhoSheet from "../accounts/WhoSheet";
import { forText, type Person } from "../../lib/accounts";
import { isUntranslated } from "../../lib/suggestRank";
import Sheet from "../ui/Sheet";
import { asked, tooSoon } from "../../lib/doubleTap";
import { useDialog } from "../../hooks/useDialog";
import { closeThenGo, useBackToClose, type ProductPane } from "../../lib/router";
import { useStorePhrases } from "../../hooks/useStorePhrases";
import { incrementPhraseUsage } from "../../lib/storePhrasesStore";
import { IconBack, IconChevronRight, IconMore } from "../ui/icons";

interface StoreTabProps {
  /** Pending items, already in list order. */
  items: Item[];
  /** The one it is on, pending or not; null: the first pending one. */
  item: Item | null;
  loading: boolean;
  listLang: string;
  userLang: string;
  /** On to another one; null: the first there is. */
  onSelect: (itemId: string | null) => void;
  onBought: (itemId: string, on: boolean) => void;
  onUnavailable: (itemId: string, on: boolean) => void;
  /** Opens one of the product's screens; Back returns here. */
  onOption: (item: Item, pane: ProductPane) => void;
  /** "I'll get it": who has said so, if anyone. */
  claimOf: (item: Item) => { name: string; mine: boolean } | null;
  /** Not given where there is nobody else to tell. */
  onClaim?: (itemId: string, on: boolean) => void;
  /** In a list with accounts: the people a product can be for. */
  people?: Person[];
  me: string;
  onForWho: (itemId: string, ids: string[]) => void;
}

// What the staff needs to find the right product: how many and in what
// (units, packs, kg…), the brand and my note. Labels and units in the
// country's language, with mine small next to them.
function StoreDetails({ item, listLang, userLang }: { item: Item; listLang: string; userLang: string }) {
  const label = (key: "quantity" | "brand" | "note" | "substitute") => {
    const theirs = t(listLang, key), mine = t(userLang, key);
    return theirs === mine ? theirs : `${theirs} · ${mine}`;
  };
  const qtyTheirs = amountOf(item, listLang);
  const qtyMine = amountOf(item, userLang);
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

// One product, big, in the list country's language, to show at the counter:
// the same screen from the Store tab and from tapping it in the list. Showing
// it asks first with which question for the staff, if any.
export default function StoreTab({ items, item: opened, loading, listLang, userLang, onSelect, onBought, onUnavailable, onOption, claimOf, onClaim, people, me, onForWho }: StoreTabProps) {
  const lang = userLang;
  const phrases = useStorePhrases();
  // The product whose options are open: they close if the screen passes to
  // another one.
  const [moreOf, setMoreOf] = useState<string | null>(null);
  // The one filling the screen, for the staff to read.
  const [showing, setShowing] = useState<string | null>(null);
  const [askWho, setAskWho] = useState<string | null>(null);
  // Choosing what to ask the staff, and what was chosen (null: just show it).
  const [asking, setAsking] = useState<string | null>(null);
  const [phraseKey, setPhraseKey] = useState<string | null>(null);
  const show = (key: string | null) => {
    if (!item) return;
    if (key) void incrementPhraseUsage(key);
    setAsking(null); setPhraseKey(key); setShowing(item.id);
  };

  const item = opened ?? (items[0] as Item | undefined);
  // -1: it is bought or there isn't any; nothing before or after it.
  const index = item ? items.findIndex(it => it.id === item.id) : -1;
  if (moreOf && moreOf !== item?.id) setMoreOf(null);
  if (showing && showing !== item?.id) setShowing(null);
  if (asking && asking !== item?.id) setAsking(null);
  if (askWho && askWho !== item?.id) setAskWho(null);
  const go = (delta: number) => onSelect(items[(index + delta + items.length) % items.length].id);

  const settle = (act: (id: string, on: boolean) => void, on: boolean) => {
    // The second tap of a double tap would land on the next product.
    if (!item || tooSoon()) return;
    asked();
    closeThenGo(() => setMoreOf(null), () => {
      // Out of what is left to buy: on to the next one.
      if (index >= 0) { if (items.length > 1) go(1); else onSelect(null); }
      act(item.id, on);
    });
  };

  const phrase = phraseKey ? phrases.find(p => p.key === phraseKey) : null;
  const claim = item ? claimOf(item) : null;
  const forWho = item && people ? forText(item.for_users, people, me, lang) : "";
  const recipeNames = [...new Set((item?.recipes?.parts ?? []).map(p => p.n))].join(", ");

  // What the staff reads: the chosen phrase right on top of the product's name,
  // its photo if it has one, then its details. `full`: nothing else on screen.
  // With no phrase, also my translation and the picture.
  const staffView = (item: Item, full: boolean) => (
          <>
            <div className="w-full max-w-[420px] flex items-center justify-center">
              {full && phrase && (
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
            {!(full && phrase) && secondaryName(item, listLang, userLang) && (
              <div className="mt-2 text-[17px]" style={{ color: "var(--color-secondary-name)" }}>
                {secondaryName(item, listLang, userLang)}
              </div>
            )}
            {item.photo && (
              <ZoomablePhoto src={item.photo} name={primaryName(item, listLang)} lang={lang} className="mt-4 max-w-full">
                <ItemPhoto key={item.photo} src={item.photo} lang={lang} className="max-w-full max-h-[calc(36dvh/var(--zoom,1))] w-auto object-contain rounded-[16px]" />
              </ZoomablePhoto>
            )}
            {!(full && phrase) && !item.photo && <div className="mt-5"><ItemIcon name={item.original} en={item.translations?.en} category={item.category} size={120} /></div>}
            <StoreDetails item={item} listLang={listLang} userLang={userLang} />
          </>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center-safe text-center px-5 py-4 *:shrink-0">
        {item ? (
          <>
            {staffView(item, false)}
            {/* For whoever buys, not for the staff. */}
            <div className="mt-3 w-full max-w-[420px] flex flex-col items-center gap-1 text-[16px] text-text break-words">
              {index < 0 && <p className="font-bold" style={{ color: item.unavailable ? "var(--color-danger-ink)" : "var(--color-success)" }}>{item.unavailable ? `🚫 ${t(lang, "notHere")}` : `✓ ${t(lang, "stateBought")}`}</p>}
              {claim && <p className="font-bold">🙋 {claim.mine ? t(lang, "claimMine") : t(lang, "claimBy").replace("{name}", claim.name)}{!claim.mine && <span className="block text-[14px] font-normal">{t(lang, "claimByHint")}</span>}</p>}
              {forWho && <p>👤 {forWho}</p>}
              {recipeNames && (
                <button type="button" onClick={() => onOption(item, "recipes")} className="min-h-[44px] max-w-full px-2 break-words cursor-pointer">
                  🍳 <span className="underline underline-offset-2">{t(lang, "recipeFor").replace("{names}", recipeNames)}</span>
                </button>
              )}
              {(isUntranslated(item.translations, listLang) || isUntranslated(item.translations, userLang)) && <p className="text-[14px] text-text-soft">{t(lang, "untranslated")}</p>}
            </div>
          </>
        ) : loading ? null : (
          <div className="text-text-soft">
            <div className="text-5xl mb-3 opacity-40">🎉</div>
            {t(lang, "storeEmpty")}
          </div>
        )}
      </div>

      {index >= 0 && (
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
          <button type="button" onClick={() => { if (listLang === userLang) show(null); else setAsking(item.id); } /* where I speak the language I can just ask */} aria-haspopup="dialog"
            className="flex-1 min-h-[52px] px-2 py-1.5 rounded-xl text-[16px] leading-tight font-bold cursor-pointer" style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
            <span aria-hidden="true">🛍️ </span>{t(lang, "showInStoreFull")}
          </button>
          {/* Pictures of the product, to show the staff what it looks like. */}
          <ProductPhotos shelfName={primaryName(item, listLang)} brand={item.brand} lang={lang} />
          <button type="button" onClick={() => setMoreOf(item.id)} aria-haspopup="dialog" aria-label={t(lang, "more")}
            className="shrink-0 w-[52px] min-h-[52px] rounded-xl flex items-center justify-center cursor-pointer bg-card border border-border-light text-text active:brightness-90">
            <IconMore size={24} />
          </button>
        </div>
      )}

      {item && (
        <Sheet open={asking === item.id} onClose={() => setAsking(null)} title={t(lang, "showInStoreFull")} closeLabel={t(lang, "close")}>
          <button type="button" onClick={() => show(null)} className="w-full min-h-[56px] px-4 rounded-[14px] text-[17px] font-bold cursor-pointer"
            style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "showNoQuestion")}</button>
          <h3 className="px-1 mt-4 mb-1 text-[14px] font-semibold text-text-soft">{t(lang, "phrasesForStaff")}</h3>
          <div className="rounded-[14px] bg-bg divide-y divide-border overflow-hidden mb-1">
            {phrases.map(p => {
              // Mine big, to choose it; below, as the staff will read it.
              const theirs = capitalize(p.translations[listLang] || p.translations.en || p.key), mine = p.translations[userLang] ? capitalize(p.translations[userLang]) : theirs;
              return (
                <button key={p.key} type="button" onClick={() => show(p.key)} className="w-full min-h-[56px] flex items-center gap-3 px-4 py-2 text-left cursor-pointer active:bg-text/5">
                  <span className="text-[22px]" aria-hidden="true">{p.emoji}</span>
                  <span className="flex-1 min-w-0 break-words">
                    <span className="block text-[17px] leading-snug text-text">{mine}</span>
                    {theirs !== mine && <span className="block text-[14px] leading-snug text-text-soft">{theirs}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </Sheet>
      )}
      {item && showing === item.id && <FullScreen lang={lang} label={primaryName(item, listLang)} onClose={() => setShowing(null)}>{staffView(item, true)}</FullScreen>}

      {item && (
        <Sheet open={moreOf === item.id} onClose={() => setMoreOf(null)} title={capitalize(primaryName(item, listLang))} closeLabel={t(lang, "close")}>
          <ProductMenu item={item} lang={lang}
            onBought={on => settle(onBought, on)} onUnavailable={on => settle(onUnavailable, on)}
            claim={claim} onClaim={onClaim && index >= 0 ? on => { setMoreOf(null); onClaim(item.id, on); } : undefined}
            forWho={people && (forWho || t(lang, "forAll"))} onForWho={() => closeThenGo(() => setMoreOf(null), () => setAskWho(item.id))}
            onPane={pane => closeThenGo(() => setMoreOf(null), () => onOption(item, pane))} />
        </Sheet>
      )}
      {item && people && askWho === item.id && (
        <WhoSheet everyone title={t(lang, "forWho")} people={people} me={me} value={item.for_users ?? []} lang={lang} onClose={() => setAskWho(null)}
          onSave={ids => { setAskWho(null); onForWho(item.id, ids); }} />
      )}
    </div>
  );
}
