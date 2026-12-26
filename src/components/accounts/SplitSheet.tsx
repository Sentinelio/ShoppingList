import { useState } from "react";
import { t } from "../../data/i18n";
import { forText, money, newId, shareOut, toCents, typedMoney, type Accounts, type Expense, type Person, type Share } from "../../lib/accounts";
import { CURRENCIES } from "../../lib/money";
import { capitalize } from "../../lib/names";
import { nameList } from "../../lib/people";
import Avatar from "../ui/Avatar";
import Sheet from "../ui/Sheet";
import WhoSheet from "./WhoSheet";

interface Row { key: string; name: string; users: string[]; typed: string; purchase: string }

/** A finished shopping: the ticket's total, what isn't for everyone, and who
 *  shares the rest; what each one owes is seen before saving. */
export default function SplitSheet({ accounts, expense, me, currency: usual, lang, problem, busy, onSave, onClose }: {
  accounts: Accounts;
  /** The one being corrected. */
  expense: Expense | null;
  me: string;
  currency: string;
  lang: string;
  problem: string;
  busy: boolean;
  onSave: (body: object) => void;
  onClose: () => void;
}) {
  // Whoever has left can stay in a shopping of before.
  const people: Person[] = [...accounts.people];
  for (const s of expense?.shares ?? []) if (!people.some(p => p.id === s.u)) people.push({ id: s.u, name: s.name || "?" });
  if (expense && !people.some(p => p.id === expense.payer)) people.push({ id: expense.payer, name: expense.payer_name || "?" });

  const [id] = useState(() => expense?.id ?? newId());
  const [payer, setPayer] = useState(expense?.payer ?? me);
  const [currency, setCurrency] = useState(expense?.currency ?? usual);
  const [total, setTotal] = useState(typedMoney(expense?.total ?? 0, lang));
  const [common, setCommon] = useState(expense?.common ?? accounts.people.map(p => p.id));
  const bought = (buyer: string): Row[] => accounts.pending.filter(p => p.buyer === buyer).map(p => ({
    key: p.id, purchase: p.id, name: capitalize(p.translations[lang] || p.original), users: p.users, typed: p.currency === usual ? typedMoney(p.price, lang) : "",
  }));
  const [rows, setRows] = useState<Row[]>(() => expense
    ? (expense.personal ?? []).map((p, i) => ({ key: String(i), purchase: p.purchase ?? "", name: p.name, users: p.users, typed: typedMoney(p.amount, lang) }))
    : bought(me));
  const [asking, setAsking] = useState<"payer" | "common" | { row: string } | null>(null);
  // Told on saving, and until it is right.
  const [tried, setTried] = useState(false);

  const nameOf = (u: string) => (u === me ? t(lang, "you") : people.find(p => p.id === u)?.name || "?");
  const change = (key: string, next: Partial<Row>) => setRows(v => v.map(r => (r.key === key ? { ...r, ...next } : r)));
  // The refunds of a corrected one go with its things: by what they were.
  const kept = (expense?.refunds ?? []).map(r => ({ amount: r.amount, item: r.item < 0 ? -1 : rows.findIndex(x => x.key === String(r.item)) })).filter((r, i) => r.item >= 0 || expense!.refunds![i].item < 0);
  const personal = rows.map(r => ({ name: r.name.trim(), users: r.users, amount: toCents(r.typed), purchase: r.purchase }));
  const cents = toCents(total);
  const result = cents ? shareOut({ payer, total: cents, common, personal, refunds: kept }) : null;

  const bad = !cents ? "errTotal" : personal.some(p => !p.name || !p.amount || !p.users.length) ? "errPrice" : !result ? "errMore" : result.pot > 0 && !common.length ? "errNobody" : null;
  const save = () => {
    setTried(true);
    if (!bad) onSave({ id, edit: !!expense, payer, currency, total: cents, common, personal, refunds: kept });
  };
  const pickPayer = (ids: string[]) => {
    const next = ids[0];
    setAsking(null);
    if (next === payer) return;
    setPayer(next);
    // What the other one bought, instead of what this one did.
    if (!expense) setRows(v => [...bought(next), ...v.filter(r => !r.purchase)]);
  };

  // The ones who owe the same, for the same, in one line.
  const groups: { shares: Share[] }[] = [];
  for (const s of (result?.shares ?? []).filter(x => x.u !== payer && x.sum)) {
    const same = groups.find(g => !g.shares[0].own.length && !s.own.length && g.shares[0].sum === s.sum);
    if (same) same.shares.push(s); else groups.push({ shares: [s] });
  }
  const payerShare = result?.shares.find(s => s.u === payer);

  const card = "rounded-[14px] bg-bg divide-y divide-border overflow-hidden";
  const line = "min-h-[56px] flex items-center gap-3 px-3.5 py-2";
  const title = "pt-4 pb-1.5 px-1 text-[15px] font-bold text-text";
  const link = "shrink-0 min-h-[44px] px-1 text-[15px] font-bold underline cursor-pointer";
  const ink = { color: "var(--color-accent-ink)" };
  const field = "h-11 px-2.5 rounded-[10px] bg-card border border-border-light text-text text-[17px] font-bold text-right tabular-nums outline-none focus:border-accent";
  const alert = tried && bad ? t(lang, bad) : problem;

  return (
    <Sheet open onClose={onClose} title={t(lang, "splitTitle")} closeLabel={t(lang, "close")}>
      <div className={card}>
        <div className={line}>
          <label htmlFor="ticket-total" className="flex-1 text-[16px] text-text">{t(lang, "ticketTotal")}</label>
          <input id="ticket-total" value={total} onChange={e => setTotal(e.target.value)} inputMode="decimal" maxLength={14} placeholder="0,00" className={`${field} w-[110px]`} />
          <select value={currency} onChange={e => setCurrency(e.target.value)} aria-label={t(lang, "currencyField")} className="h-11 rounded-[10px] bg-card border border-border-light text-text text-[15px] outline-none focus:border-accent">
            {[...new Set([currency, ...CURRENCIES])].map(c => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className={line}>
          <Avatar name={people.find(p => p.id === payer)?.name || "?"} size={34} index={people.findIndex(p => p.id === payer)} />
          <span className="flex-1 min-w-0 text-[16px] text-text break-words">{t(lang, "whoPaid")}<span className="block text-[14px] text-text-soft">{nameOf(payer)}</span></span>
          <button type="button" className={link} style={ink} onClick={() => setAsking("payer")}>{t(lang, "changeIt")}</button>
        </div>
      </div>

      <h3 className={title}>{t(lang, "notForAll")}</h3>
      {rows.length > 0 && (
        <ul className={`${card} list-none p-0 m-0`}>
          {rows.map(r => (
            <li key={r.key} data-personal className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-3.5 pr-1 py-2 min-h-[56px]">
              <span className="flex-1 basis-[160px] min-w-0 flex items-center gap-2">
                {r.purchase
                  ? <span className="min-w-0 truncate text-[16px] text-text">{r.name}</span>
                  : <input value={r.name} onChange={e => change(r.key, { name: e.target.value })} maxLength={200} placeholder={t(lang, "whatIsIt")} aria-label={t(lang, "whatIsIt")}
                      className="flex-1 min-w-0 h-11 px-2 rounded-[10px] bg-card border border-border-light text-text text-[16px] outline-none focus:border-accent" />}
                <button type="button" onClick={() => setAsking({ row: r.key })} className="shrink-0 max-w-[50%] min-h-[44px] flex items-center cursor-pointer">
                  <span className="truncate rounded-full px-2.5 py-0.5 text-[14px] font-bold text-text" style={{ background: "color-mix(in srgb, var(--color-info) 22%, var(--color-card))" }}>
                    {forText(r.users, people, me, lang) || t(lang, "forWho")}
                  </span>
                </button>
              </span>
              <input value={r.typed} onChange={e => change(r.key, { typed: e.target.value })} inputMode="decimal" maxLength={14} placeholder="0,00" aria-label={`${t(lang, "price")}: ${r.name}`} className={`${field} shrink-0 ml-auto w-[84px]`} />
              <button type="button" onClick={() => setRows(v => v.filter(x => x.key !== r.key))} aria-label={`${t(lang, "notApart")}: ${r.name}`} className="shrink-0 w-10 h-11 text-[17px] text-text-soft cursor-pointer">✕</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className={link} style={ink} onClick={() => setRows(v => [...v, { key: newId(), name: "", users: [], typed: "", purchase: "" }])}>+ {t(lang, "addPersonal")}</button>

      <h3 className={title}>{t(lang, "restAmong").replace("{a}", money(result?.pot ?? 0, currency)).replace("{n}", String(common.length))}</h3>
      <div className={card}>
        <div className={line}>
          <span className="flex-1 min-w-0 text-[16px] text-text break-words">{common.length ? nameList([...common].sort((a, b) => Number(b === me) - Number(a === me)).map(nameOf), lang) : "–"}
            <span className="block text-[14px] text-text-soft">{t(lang, "whoTakesPart")}</span></span>
          <button type="button" className={link} style={ink} onClick={() => setAsking("common")}>{t(lang, "changeIt")}</button>
        </div>
      </div>

      {result && (
        <ul className={`${card} list-none p-0 m-0 mt-4`} data-result>
          {groups.map(({ shares }) => (
            <li key={shares[0].u} className={line}>
              <Avatar name={people.find(p => p.id === shares[0].u)?.name || "?"} size={34} index={people.findIndex(p => p.id === shares[0].u)} />
              <span className="flex-1 min-w-0 text-[16px] text-text break-words">{nameList(shares.map(s => nameOf(s.u)), lang)}
                {(shares.length > 1 || shares[0].own.length > 0) && <span className="block text-[14px] text-text-soft">{shares.length > 1 ? t(lang, "eachOne") : partText(shares[0], currency, lang)}</span>}
              </span>
              <b className="shrink-0 text-[16px] text-text tabular-nums">{money(shares[0].sum, currency)}</b>
            </li>
          ))}
          {payerShare && (
            <li className={line}>
              <span className="flex-1 text-[16px] text-text">{payer === me ? t(lang, "yourPart") : nameOf(payer)}</span>
              <b className="shrink-0 text-[16px] text-text tabular-nums">{money(payerShare.sum, currency)}</b>
            </li>
          )}
        </ul>
      )}
      {alert && <p role="alert" className="mt-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>{alert}</p>}
      <button type="button" disabled={busy} onClick={save} className="w-full min-h-[52px] mt-3 mb-1 px-4 rounded-[14px] text-[17px] font-bold cursor-pointer disabled:opacity-50"
        style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "saveSplit")}</button>

      {asking === "payer" && <WhoSheet single title={t(lang, "whoPaid")} people={people} me={me} value={[payer]} lang={lang} onSave={pickPayer} onClose={() => setAsking(null)} />}
      {asking === "common" && <WhoSheet title={t(lang, "whoTakesPart")} people={people} me={me} value={common} lang={lang} onSave={ids => { setCommon(ids); setAsking(null); }} onClose={() => setAsking(null)} />}
      {asking && typeof asking === "object" && (
        <WhoSheet title={t(lang, "forWho")} people={people} me={me} value={rows.find(r => r.key === asking.row)?.users ?? []} lang={lang}
          onSave={ids => { change(asking.row, { users: ids }); setAsking(null); }} onClose={() => setAsking(null)} />
      )}
    </Sheet>
  );
}

/** "17,00 zł in common + 18,00 zł Shampoo". */
function partText(s: Share, currency: string, lang: string): string {
  return [s.common ? t(lang, "commonPart").replace("{a}", money(s.common, currency)) : "", ...s.own.map(o => `${money(o.amount, currency)} ${o.name}`)].filter(Boolean).join(" + ");
}
