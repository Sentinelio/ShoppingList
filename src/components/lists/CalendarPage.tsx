import { useEffect, useMemo, useState } from "react";
import { t } from "../../data/i18n";
import { formatQtyUnit } from "../../data/i18n";
import { usePurchases, type ReceiptLine } from "../../hooks/usePurchases";
import { addMoney, tripsOf, type Money, type Trip } from "../../lib/calendar";
import { dayKey, dayTitle } from "../../lib/days";
import { matchProductEmoji } from "../../lib/emojiMatcher";
import { formatPrice } from "../../lib/itemData";
import { pb, IS_DEMO } from "../../lib/pocketbase";
import { go, goBack } from "../../lib/router";
import { isPlain, perText, perUnit } from "../../lib/unitPrice";
import EmojiImage from "../ui/EmojiImage";
import { IconBack, IconChevronDown, IconChevronRight } from "../ui/icons";

interface Props {
  lang: string;
  userId: string;
  /** From the address: a month ("2026-12"), a day of it, or none (today's). */
  at?: string;
  /** One shopping trip of that day. */
  trip?: string;
  listName: (id: string) => string;
}

const money = (m: Money) => Object.entries(m).map(([c, n]) => formatPrice(n, c)).join(" + ");

/** "225 zł" in a cell: no cents, and the symbol goes below if it doesn't fit. */
function DayMoney({ value, currency }: { value: number; currency: string }) {
  let parts: string[];
  try {
    const all = new Intl.NumberFormat(document.documentElement.lang || "en", { style: "currency", currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: 0, minimumFractionDigits: 0 }).formatToParts(value);
    const symbol = all.find(p => p.type === "currency")?.value ?? currency, number = all.filter(p => p.type !== "currency" && p.type !== "literal").map(p => p.value).join("");
    parts = all.findIndex(p => p.type === "currency") === 0 ? [symbol, number] : [number, symbol];
  } catch { parts = [String(Math.round(value)), currency]; }
  return <span className="flex flex-wrap justify-center gap-x-[3px] text-[13px] leading-[1.15] font-bold tabular-nums">{parts.map((p, i) => <span key={i}>{p}</span>)}</span>;
}

// What was bought each day in all my lists, and what it cost.
export default function CalendarPage({ lang, userId, at, trip, listName }: Props) {
  const [now] = useState(Date.now);
  const month = (at || dayKey(now)).slice(0, 7), [year, mon] = month.split("-").map(Number);
  const from = new Date(year, mon - 1, 1).toISOString().replace("T", " "), to = new Date(year, mon, 1).toISOString().replace("T", " ");
  const { purchases, loading, failed } = usePurchases({ userId, from, to });
  const [receipts, setReceipts] = useState<Map<string, number>>(new Map());
  const ids = purchases.map(p => p.receipt).filter(Boolean).sort().join();
  useEffect(() => {
    if (!ids || IS_DEMO) return;
    let alive = true;
    // Of a list I have left, its receipts can't be read: its products say it.
    pb.collection("receipts").getFullList<{ id: string; total: number }>({ filter: pb.filter("receipt_date >= {:from} && receipt_date < {:to}", { from, to }), fields: "id,total" })
      .then(rows => { if (alive) setReceipts(new Map(rows.map(r => [r.id, r.total]))); })
      .catch(err => console.error("[calendar]", err));
    return () => { alive = false; };
  }, [ids, from, to]);

  // While another month loads, the one before isn't this one's.
  const trips = useMemo(() => tripsOf(purchases.filter(p => dayKey(p.bought_at).startsWith(month)), receipts, lang), [purchases, receipts, lang, month]);
  const days = useMemo(() => {
    const map = new Map<string, Trip[]>();
    for (const x of trips) map.set(x.day, [...(map.get(x.day) ?? []), x]);
    return map;
  }, [trips]);
  const day = at && at.length > 7 ? at : [...days.keys()].sort().at(-1) ?? "";
  const open = trip ? trips.find(x => x.id === trip && x.day === day) : undefined;
  const [unfolded, setUnfolded] = useState<string | null>(null);

  const show = (next: string) => go({ page: "lists", view: "calendar", at: next }, { replace: true });
  const move = (by: number) => show(dayKey(new Date(year, mon - 1 + by, 1).getTime()).slice(0, 7));
  const title = (x: Trip) => x.store || (x.hasReceipt ? t(lang, "receipts") : t(lang, "calNoReceipt"));
  const time = (x: Trip) => new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(new Date(x.at.replace(" ", "T")));
  const count = (n: number) => t(lang, "calProducts").replace("{n}", String(n));

  const header = (text: string, back: () => void) => (
    <header className="shrink-0 min-h-14 flex items-center gap-1 px-1.5">
      <button type="button" onClick={back} aria-label={t(lang, "back")}
        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-text-soft active:bg-text/5 cursor-pointer"><IconBack /></button>
      <h1 className="flex-1 min-w-0 line-clamp-2 leading-tight text-[20px] font-bold text-text first-letter:uppercase">{text}</h1>
    </header>
  );
  const frame = "fixed inset-0 bg-bg flex flex-col", inset = { paddingTop: "env(safe-area-inset-top)" };
  const spinner = <div role="status" aria-label={t(lang, "loading")} className="flex justify-center py-16"><div className="h-8 w-8 rounded-full border-2 border-accent border-t-transparent animate-spin" /></div>;
  const note = (text: string) => <p className="text-center text-[16px] text-text-soft py-10">{text}</p>;

  if (trip) {
    // "0.158 kg · 129.90/kg"
    const howMuch = (l: ReceiptLine, currency: string) => {
      const each = perUnit(l.p, l.q, l.u, l.e);
      return [l.q && !isPlain(l.q, each.per) ? formatQtyUnit(String(l.q), l.u || "x", lang) : "", l.p && l.q && !isPlain(l.q, each.per) ? perText(each.value, each.per, currency, lang) : ""];
    };
    const amount = (n: number, currency: string) => (n ? formatPrice(n, currency) : "—");
    return (
      <div className={frame} style={inset} data-screen="trip">
        {header(open ? `${title(open)} · ${dayTitle(open.day, lang, now)}` : t(lang, "calTitle"), () => goBack({ page: "lists", view: "calendar", at: day }))}
        <main className="flex-1 overflow-y-auto px-3 pb-8">
          {!open ? (loading ? spinner : note(t(lang, failed ? "loadFailed" : "calNone"))) : (
            <>
              <p className="px-1 pb-3 text-[16px] text-text">
                {Object.keys(open.totals).length > 0 && <>{t(lang, "receiptTotal")}: <strong>{money(open.totals)}</strong> · </>}{listName(open.listId)}
              </p>
              <div className="flex flex-col gap-2">
                {open.products.map(p => {
                  const many = p.lines.length > 1, isOpen = many && unfolded === p.key, one = p.lines[0];
                  const sub = many ? t(lang, "calKinds").replace("{n}", String(p.lines.length))
                    : [one.name.toLowerCase() === p.name.toLowerCase() ? "" : one.name, ...howMuch(one, p.currency)].filter(Boolean).join(" · ");
                  const row = (
                    <>
                      <EmojiImage emoji={matchProductEmoji(p.original).emoji || "🛒"} size={26} />
                      <span className="flex-1 min-w-0 break-words text-[16px] font-semibold text-text">{p.name}{sub && <span className="block text-[14px] font-normal text-text-soft">{sub}</span>}</span>
                      <span className="shrink-0 text-[16px] font-bold tabular-nums text-text">{amount(p.paid, p.currency)}</span>
                    </>
                  );
                  const box = "w-full min-h-[56px] flex items-center gap-3 px-3 py-2 text-left";
                  return (
                    <div key={p.key} data-product={p.key} className="rounded-[14px] bg-card overflow-hidden">
                      {many ? (
                        <button type="button" aria-expanded={isOpen} onClick={() => setUnfolded(isOpen ? null : p.key)} className={`${box} cursor-pointer`}>
                          {row}<IconChevronDown size={18} className={`shrink-0 text-text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
                        </button>
                      ) : <div className={box}>{row}</div>}
                      {isOpen && p.lines.map((l, i) => (
                        <div key={i} className="flex items-center gap-3 border-t border-border py-2.5 pl-[50px] pr-3 text-[15px] text-text">
                          <span className="flex-1 min-w-0 break-words">{l.name || p.name}<span className="block text-[14px] text-text-soft">{howMuch(l, p.currency).filter(Boolean).join(" · ")}</span></span>
                          <span className="shrink-0 tabular-nums">{amount(l.p, p.currency)}</span>
                        </div>
                      ))}
                    </div>
                  );
                })}
                {Math.abs(open.rest) >= 0.01 && (
                  <div data-rest className="flex items-center gap-3 px-3 py-2 text-[15px] text-text-soft">
                    <span className="flex-1 min-w-0">{t(lang, "calRest")}</span><span className="shrink-0 tabular-nums">{formatPrice(open.rest, Object.keys(open.totals)[0])}</span>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    );
  }

  const blanks = (new Date(year, mon - 1, 1).getDay() + 6) % 7, length = new Date(year, mon, 0).getDate();
  const thisMonth = dayKey(now).slice(0, 7);
  const arrow = "w-12 h-12 flex items-center justify-center rounded-full text-text-soft cursor-pointer active:bg-text/5 disabled:opacity-30 disabled:cursor-default";
  const total = addMoney(trips.map(x => x.totals));
  return (
    <div className={frame} style={inset} data-screen="calendar">
      {header(t(lang, "calTitle"), () => goBack({ page: "lists", view: "home" }))}
      <main className="flex-1 overflow-y-auto px-3 pb-8">
        <div className="flex items-center justify-between">
          <button type="button" className={arrow} aria-label={t(lang, "calPrev")} onClick={() => move(-1)}><IconBack /></button>
          <h2 aria-live="polite" className="text-[18px] font-bold text-text first-letter:uppercase">{new Intl.DateTimeFormat(lang, { month: "long", year: "numeric" }).format(new Date(year, mon - 1, 1))}</h2>
          <button type="button" className={arrow} aria-label={t(lang, "calNext")} disabled={month >= thisMonth} onClick={() => move(1)}><IconChevronRight size={24} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 rounded-[14px] bg-card p-2 text-center">
          {Array.from({ length: 7 }, (_, i) => <span key={i} aria-hidden="true" className="py-1 text-[13px] font-semibold text-text-muted uppercase">{new Intl.DateTimeFormat(lang, { weekday: "narrow" }).format(new Date(2024, 0, 1 + i))}</span>)}
          {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length }, (_, i) => {
            const key = `${month}-${String(i + 1).padStart(2, "0")}`, here = days.get(key), spent = here ? addMoney(here.map(x => x.totals)) : {}, on = key === day && !!here;
            const box = "min-h-[52px] min-w-0 rounded-[10px] pt-1 pb-1 flex flex-col items-center text-[16px]", today = key === dayKey(now) ? { boxShadow: "inset 0 0 0 1.5px var(--color-border)" } : {};
            if (!here) return <span key={key} className={`${box} text-text-soft`} style={today}>{i + 1}</span>;
            return (
              <button key={key} type="button" data-day={key} aria-pressed={on} onClick={() => show(key)}
                aria-label={[dayTitle(key, lang, now), money(spent)].filter(Boolean).join(", ")}
                className={`${box} cursor-pointer font-semibold`} style={on ? { background: "var(--color-accent)", color: "var(--color-on-accent)" } : { background: "var(--color-accent-soft)", color: "var(--color-text)" }}>
                {i + 1}
                {Object.entries(spent).map(([c, n]) => <DayMoney key={c} value={n} currency={c} />)}
                {!Object.keys(spent).length && <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 rounded-full bg-current" />}
              </button>
            );
          })}
        </div>
        {loading && !trips.length ? spinner : failed && !trips.length ? note(t(lang, "loadFailed")) : !trips.length ? note(t(lang, "calNone")) : (
          <>
            {Object.keys(total).length > 0 && <p data-total className="px-1 pt-3 text-[16px] text-text">{t(lang, "calMonth")}: <strong>{money(total)}</strong></p>}
            {day && days.has(day) && (
              <>
                <h2 className="px-1 pt-4 pb-2 text-[17px] font-bold text-text first-letter:uppercase">{dayTitle(day, lang, now)}</h2>
                <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
                  {days.get(day)!.map(x => (
                    <button key={x.id} type="button" data-trip={x.id} onClick={() => go({ page: "lists", view: "calendar", at: day, trip: x.id })}
                      className="w-full min-h-[60px] flex items-center gap-3 px-3 py-2 text-left cursor-pointer active:bg-text/5">
                      <span aria-hidden="true" className="shrink-0 text-[20px]">{x.hasReceipt ? "🧾" : "✅"}</span>
                      <span className="flex-1 min-w-0 break-words text-[16px] font-semibold text-text">{title(x)}
                        <span className="block text-[14px] font-normal text-text-soft">{[x.hasReceipt ? time(x) : "", listName(x.listId), count(x.products.length)].filter(Boolean).join(" · ")}</span></span>
                      {Object.keys(x.totals).length > 0 && <span className="shrink-0 text-[16px] font-bold tabular-nums text-text">{money(x.totals)}</span>}
                      <IconChevronRight size={18} className="shrink-0 text-text-muted" />
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
