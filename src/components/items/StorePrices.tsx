import { useEffect, useMemo, useState } from "react";
import { t } from "../../data/i18n";
import { formatQtyUnit } from "../../data/i18n";
import { useRefreshOnReturn } from "../../hooks/useRefreshOnReturn";
import { dayKey, dayTitle } from "../../lib/days";
import { formatPrice } from "../../lib/itemData";
import { byStore, getSharedPrices, type PriceRow, type SharedPrice, type StorePrice } from "../../lib/sharedPrices";
import { isPlain, perText } from "../../lib/unitPrice";
import { IconChevronDown } from "../ui/icons";

/** What the product costs in each shop, by everybody's receipts. `version`:
 *  read again when this list's own prices change. */
export default function StorePrices({ listId, productKey, version, lang }: { listId: string; productKey: string; version: string; lang: string }) {
  const [found, setFound] = useState<{ of: string; prices: SharedPrice[] }>({ of: "", prices: [] });
  const [again, setAgain] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [now] = useState(Date.now);
  const of = `${listId} ${productKey}`;
  useRefreshOnReturn(() => setAgain(n => n + 1));
  useEffect(() => {
    let alive = true;
    getSharedPrices(listId, productKey)
      .then(prices => { if (alive) setFound({ of, prices }); })
      .catch(err => console.warn("[shared prices]", err)); // without a connection, only this list's
    return () => { alive = false; };
  }, [listId, productKey, of, version, again]);

  const shops = useMemo(() => (found.of === of ? byStore(found.prices, productKey, lang, now) : []), [found, of, productKey, lang, now]);
  // With only what this list knows, it is all said above.
  if (!shops.some(s => s.rows.some(r => !r.here))) return null;

  const price = (x: { value: number }, s: StorePrice) => (s.per === "x" ? formatPrice(x.value, s.currency) : perText(x.value, s.per, s.currency, lang));
  const day = (r: PriceRow) => dayTitle(r.at.length > 10 ? dayKey(r.at) : r.at, lang, now);
  return (
    <section data-shared className="flex flex-col gap-1">
      <h2 className="mt-2 text-[17px] font-bold text-text">{t(lang, "sharedTitle")}</h2>
      <p className="pb-1 text-[14px] text-text-soft">{t(lang, "sharedHint")}</p>
      {shops.map(s => {
        const isOpen = open === s.key, n = s.rows.length;
        const sub = [n > 1 ? t(lang, "sharedCount").replace("{n}", String(n)) + (s.high > s.low ? ` (${formatPrice(s.low, s.currency)} – ${formatPrice(s.high, s.currency)})` : "") : day(s.rows[0]), s.old ? t(lang, "sharedOld") : ""].filter(Boolean).join(" · ");
        return (
          <div key={s.key} data-shop={s.store} className="shrink-0 rounded-xl border" style={{ opacity: s.old ? 0.75 : 1, background: s.best ? "color-mix(in srgb, var(--color-success) 6%, var(--color-card))" : "var(--color-card)", borderColor: s.best ? "color-mix(in srgb, var(--color-success) 25%, transparent)" : "var(--color-border)" }}>
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.key)} className="w-full min-h-[56px] flex items-center gap-3 px-3 py-2 text-left cursor-pointer">
              <span aria-hidden="true" className="shrink-0 text-[16px]">{s.best ? "🏷" : "🏪"}</span>
              <span className="flex-1 min-w-0 break-words text-[16px] font-semibold text-text">{s.store}
                {s.kind && <span className="block text-[15px] font-normal text-text">{s.kind}</span>}
                <span className="block text-[14px] font-normal text-text-soft first-letter:uppercase">{sub}</span></span>
              <span className="shrink-0 text-[17px] font-bold tabular-nums whitespace-nowrap" style={{ color: s.best ? "var(--color-success)" : "var(--color-text)" }}>{price(s, s)}</span>
              <IconChevronDown size={18} className={`shrink-0 text-text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && s.rows.map((r, i) => (
              <div key={i} className="flex items-center gap-3 border-t border-border px-3 py-2 text-[15px] text-text">
                <span className="flex-1 min-w-0 break-words"><span className="block first-letter:uppercase">{day(r)}</span>
                  <span className="block text-[14px] text-text-soft">{[r.receipt ? "🧾" : "✏️", r.who === "me" ? t(lang, "you") : r.who || t(lang, "sharedOther"), r.who && r.qty && !isPlain(r.qty, s.per) ? t(lang, "priceLine").replace("{q}", formatQtyUnit(String(r.qty), r.unit || "x", lang)).replace("{a}", formatPrice(r.price, r.currency)) : ""].filter(Boolean).join(" · ")}</span></span>
                <span className="shrink-0 tabular-nums" style={r.counts ? undefined : { color: "var(--color-text-muted)" }}>{price(r, s)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}
