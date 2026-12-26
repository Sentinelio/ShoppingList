import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "../../data/i18n";
import { loadAccounts, money, shareOut, toCents, type Accounts, type Balance, type Expense, type Share } from "../../lib/accounts";
import { dayKey, dayTitle } from "../../lib/days";
import { asked, tooSoon } from "../../lib/doubleTap";
import { capitalize } from "../../lib/names";
import { isNetworkError } from "../../lib/netError";
import { callRoute } from "../../lib/pocketbase";
import { useRefreshOnReturn } from "../../hooks/useRefreshOnReturn";
import Avatar from "../ui/Avatar";
import Sheet from "../ui/Sheet";
import SplitSheet from "./SplitSheet";

const card = "list-none p-0 m-0 rounded-[14px] bg-bg divide-y divide-border overflow-hidden";
const line = "w-full min-h-[56px] flex items-center gap-3 px-3.5 py-2 text-left";
const title = "pt-4 pb-1.5 px-1 text-[15px] font-bold text-text";
const button = "min-h-[48px] px-4 rounded-[14px] text-[16px] font-bold cursor-pointer disabled:opacity-50";
const plain = `${button} w-full bg-card border border-border-light text-text`;
const accent = { background: "var(--color-accent)", color: "var(--color-on-accent)" };

/** Who owes whom in a list: only what is mine. The money goes by itself; here
 *  it is only written down. */
export default function AccountsSheet({ listId, me, currency, lang, split, onClose }: {
  listId: string;
  me: string;
  /** The one of the list's country. */
  currency: string;
  lang: string;
  /** Straight to sharing out a shopping. */
  split: boolean;
  onClose: () => void;
}) {
  const [data, setData] = useState<Accounts | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  // A new one, or the one being corrected.
  const [form, setForm] = useState<{ of: Expense | null } | null>(split ? { of: null } : null);
  const [seen, setSeen] = useState("");
  const [now] = useState(Date.now);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const explain = useCallback((err: unknown) => {
    console.warn("[accounts]", err);
    const code = err instanceof Error ? err.message : "", status = (err as { status?: number }).status;
    return t(lang, isNetworkError(err) || status === 0 ? "recipeOffline" : /accounts_changed/i.test(code) ? "accountsChanged" : /accounts_people/i.test(code) ? "accountsPeople" : "saveFailed");
  }, [lang]);
  const load = useCallback(async () => {
    try { const v = await loadAccounts(listId); if (alive.current) setData(v); } catch (err) { if (alive.current) setProblem(explain(err)); }
  }, [listId, explain]);
  const first = useRef(load);
  useEffect(() => { void first.current(); }, []);
  useRefreshOnReturn(load);

  const act = async (path: string, body: object): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setProblem("");
    let done = false;
    try { await callRoute(`accounts/${path}`, { list_id: listId, ...body }); done = true; } catch (err) { setProblem(explain(err)); }
    await load();
    setBusy(false);
    return done;
  };

  const day = (at: string) => dayTitle(dayKey(at), lang, now);
  const totals = (sign: 1 | -1) => {
    const by = new Map<string, number>();
    for (const b of data?.balances ?? []) if (b.amount * sign > 0) by.set(b.currency, (by.get(b.currency) ?? 0) + b.amount * sign);
    return [...by].map(([c, n]) => money(n, c)).join(" + ");
  };
  const partText = (s: Share, c: string) => [s.common ? t(lang, "commonPart").replace("{a}", money(s.common, c)) : "", ...s.own.map(o => `${money(o.amount, c)} ${o.name}`)].filter(Boolean).join(" + ");
  const settle = (b: Balance, forgiven = false) => { if (!tooSoon()) { asked(); void act("settle", { user: b.user, currency: b.currency, amount: b.amount, forgiven }); } };
  const index = (user: string) => Math.max(0, data?.people.findIndex(p => p.id === user) ?? 0);

  const person = (b: Balance) => {
    const theirs = b.amount > 0, name = b.name || "?", much = (n: number) => money(n, b.currency);
    const hint = !b.here ? t(lang, "notHereNow")
      : b.owes && b.owed ? t(lang, theirs ? "netOwes" : "netOwe").replace("{a}", much(theirs ? b.owes : b.owed)).replace("{b}", much(theirs ? b.owed : b.owes))
      : theirs ? "" : t(lang, "youOweHint").replace("{name}", name);
    return (
      <li key={b.user + b.currency} data-balance={b.user} className="px-3.5 py-2">
        <div className="min-h-[44px] flex items-center gap-3">
          <Avatar name={name} size={34} index={index(b.user)} />
          <span className="flex-1 min-w-0 text-[16px] text-text break-words">{t(lang, theirs ? "owesYou" : "youOwe").replace("{name}", name)}
            {hint && <span className="block text-[14px] text-text-soft">{hint}</span>}</span>
          <b className="shrink-0 text-[17px] text-text tabular-nums">{much(Math.abs(b.amount))}</b>
        </div>
        {theirs && <button type="button" disabled={busy} className={`${plain} mt-1.5`} onClick={() => settle(b)}>{t(lang, "paidMe")}</button>}
        {theirs && !b.here && <button type="button" disabled={busy} className={`${plain} mt-1.5`} onClick={() => settle(b, true)}>{t(lang, "forgive")}</button>}
        {!theirs && !b.here && <button type="button" disabled={busy} className={`${plain} mt-1.5`} onClick={() => settle(b)}>{t(lang, "paidThem")}</button>}
      </li>
    );
  };

  const owed = totals(1), owe = totals(-1), shown = data?.expenses.find(e => e.id === seen);
  const alert = problem && <p role="alert" className="mb-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>{problem}</p>;

  return (
    <Sheet open onClose={onClose} title={t(lang, "accounts")} closeLabel={t(lang, "close")}>
      {!form && !shown && alert}
      {!data ? !problem && <p role="status" className="py-10 text-center text-text-soft">{t(lang, "loading")}</p> : (
        <>
          {owed && <div className="mb-2.5 px-4 py-3 rounded-[14px]" style={{ background: "color-mix(in srgb, var(--color-success) 18%, var(--color-card))" }}>
            <span className="block text-[15px] text-text">{t(lang, "oweYouTotal")}</span><b className="text-[28px] leading-tight text-text tabular-nums">{owed}</b></div>}
          {owe && <div className="mb-2.5 px-4 py-3 rounded-[14px]" style={{ background: "var(--color-accent-soft)" }}>
            <span className="block text-[15px] text-text">{t(lang, "youOweTotal")}</span><b className="text-[28px] leading-tight text-text tabular-nums">{owe}</b></div>}
          {data.balances.length ? <ul className={card}>{[...data.balances].sort((a, b) => b.amount - a.amount).map(person)}</ul>
            : <p className="py-5 text-center text-[16px] text-text-soft">✅ {t(lang, "allSettled")}</p>}

          {data.expenses.length > 0 && (
            <>
              <h3 className={title}>{t(lang, "sharedShoppings")}</h3>
              <ul className={card}>
                {data.expenses.map(e => (
                  <li key={e.id}>
                    <button type="button" className={`${line} cursor-pointer`} onClick={() => { setProblem(""); setSeen(e.id); }}>
                      <span className="flex-1 min-w-0 text-[16px] text-text"><span className="block first-letter:uppercase">{day(e.at)}</span>
                        <span className="block text-[14px] text-text-soft break-words">{t(lang, e.payer === me ? "paidByYou" : "paidBy").replace("{name}", e.payer_name || "?").replace("{n}", String(e.people))}</span></span>
                      <b className="shrink-0 text-[16px] text-text tabular-nums">{money(e.payer === me ? e.total ?? 0 : e.mine?.sum ?? e.total ?? 0, e.currency)}</b>
                      <span aria-hidden="true" className="text-text-muted text-[20px]">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {data.payments.length > 0 && (
            <>
              <h3 className={title}>{t(lang, "paymentsTitle")}</h3>
              <ul className={card}>
                {data.payments.map(p => (
                  <li key={p.id} data-payment className={line}>
                    <span className="flex-1 min-w-0 text-[16px] text-text break-words">
                      {t(lang, p.gave ? (p.forgiven ? "payForgiven" : "payGave") : p.forgiven ? "payForgave" : "payGot").replace("{name}", p.name || "?").replace("{a}", money(p.amount, p.currency))}
                      <span className="block text-[14px] text-text-soft first-letter:uppercase">{day(p.at)}</span></span>
                    {p.mine && <button type="button" disabled={busy} onClick={() => { if (!tooSoon()) void act("unsettle", { id: p.id }); }} className="shrink-0 min-h-[44px] px-1 text-[15px] font-bold underline cursor-pointer" style={{ color: "var(--color-accent-ink)" }}>{t(lang, "undo")}</button>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {data.on && <button type="button" className={`${button} w-full min-h-[52px] mt-4 mb-1`} style={accent} onClick={() => { setProblem(""); setForm({ of: null }); }}>{t(lang, "splitOne")}</button>}
        </>
      )}

      {shown && !form && <Detail key={shown.id + shown.refunds?.length} e={shown} me={me} lang={lang} busy={busy} day={capitalize(day(shown.at))} on={!!data?.on} alert={alert} partText={partText}
        onClose={() => setSeen("")} onCorrect={() => { setProblem(""); setForm({ of: shown }); }}
        onRefund={body => act("save", body)}
        onDelete={() => void act("delete", { id: shown.id }).then(ok => { if (ok) setSeen(""); })} />}
      {form && data && <SplitSheet accounts={data} expense={form.of} me={me} currency={currency} lang={lang} problem={problem} busy={busy}
        onClose={() => { setProblem(""); setForm(null); }}
        onSave={body => void act("save", body).then(ok => { if (ok) setForm(null); })} />}
    </Sheet>
  );
}

/** One shopping: my part, or everyone's for whoever paid it. */
function Detail({ e, me, lang, busy, day, on, alert, partText, onClose, onCorrect, onRefund, onDelete }: {
  e: Expense; me: string; lang: string; busy: boolean; day: string; on: boolean; alert: React.ReactNode;
  partText: (s: Share, currency: string) => string;
  onClose: () => void; onCorrect: () => void; onRefund: (body: object) => Promise<boolean>; onDelete: () => void;
}) {
  const [refunding, setRefunding] = useState(false);
  const [typed, setTyped] = useState("");
  const [item, setItem] = useState(-1);
  const [deleting, setDeleting] = useState(false);
  const [wrong, setWrong] = useState("");
  const personal = e.personal ?? [], refunds = e.refunds ?? [];
  const refund = async () => {
    const amount = toCents(typed);
    const body = { id: e.id, edit: true, payer: e.payer, currency: e.currency, total: e.total ?? 0, common: e.common ?? [], personal, refunds: [...refunds, { amount, item }] };
    if (!amount || !shareOut(body)) { setWrong(t(lang, "errRefund")); return; }
    setWrong("");
    await onRefund(body);
  };
  const shares = [...(e.shares ?? (e.mine ? [e.mine] : []))].sort((a, b) => Number(a.u === me) - Number(b.u === me));
  return (
    <Sheet open onClose={onClose} title={day} closeLabel={t(lang, "close")}>
      {alert}
      <p className="pb-2 text-[16px] text-text">{t(lang, e.payer === me ? "paidByYou" : "paidBy").replace("{name}", e.payer_name || "?").replace("{n}", String(e.people))}
        {e.total !== undefined && <b className="block text-[26px] leading-tight tabular-nums">{money(e.total, e.currency)}</b>}</p>
      <ul className={card} data-shares>
        {shares.map(s => (
          <li key={s.u} className={line}>
            <span className="flex-1 min-w-0 text-[16px] text-text break-words">{s.u === me ? t(lang, "yourPart") : s.name || "?"}
              {s.own.length > 0 && <span className="block text-[14px] text-text-soft">{partText(s, e.currency)}</span>}</span>
            <b className="shrink-0 text-[16px] text-text tabular-nums">{money(s.sum, e.currency)}</b>
          </li>
        ))}
        {refunds.map((r, i) => (
          <li key={`r${i}`} className={line}>
            <span className="flex-1 min-w-0 text-[16px] text-text break-words">↩️ {t(lang, "refundLine")}<span className="block text-[14px] text-text-soft">{r.item < 0 ? t(lang, "refundCommon") : personal[r.item]?.name}</span></span>
            <b className="shrink-0 text-[16px] text-text tabular-nums">− {money(r.amount, e.currency)}</b>
          </li>
        ))}
      </ul>
      {e.editable && on && !refunding && (
        <div className="flex flex-col gap-2 pt-3">
          <button type="button" className={plain} onClick={onCorrect}>{t(lang, "correctIt")}</button>
          <button type="button" className={plain} onClick={() => setRefunding(true)}>↩️ {t(lang, "hadRefund")}</button>
        </div>
      )}
      {refunding && (
        <form className="pt-4" onSubmit={ev => { ev.preventDefault(); void refund(); }}>
          <label htmlFor="refund" className="block pb-1.5 text-[16px] font-bold text-text">{t(lang, "refundHow")}</label>
          <input id="refund" value={typed} onChange={ev => { setTyped(ev.target.value); setWrong(""); }} inputMode="decimal" maxLength={14} placeholder="0,00" className="w-full h-12 px-3.5 rounded-xl bg-bg border border-border-light text-text text-[17px] font-bold outline-none focus:border-accent" />
          {personal.length > 0 && (
            <>
              <h3 className={title}>{t(lang, "refundOf")}</h3>
              <div role="radiogroup" aria-label={t(lang, "refundOf")} className={card}>
                {[t(lang, "refundCommon"), ...personal.map(p => p.name)].map((name, i) => (
                  <button key={i} type="button" role="radio" aria-checked={item === i - 1} onClick={() => { setItem(i - 1); setWrong(""); }} className={`${line} cursor-pointer text-[16px] text-text`}>
                    <span aria-hidden="true" className="shrink-0 w-[22px] h-[22px] rounded-full" style={{ border: item === i - 1 ? "7px solid var(--color-accent)" : "2px solid var(--color-text-muted)" }} />
                    <span className="min-w-0 break-words">{name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {wrong && <p role="alert" className="mt-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>{wrong}</p>}
          <div className="flex gap-2 pt-3">
            <button type="button" className={`${button} bg-bg border border-border-light text-text`} onClick={() => setRefunding(false)}>{t(lang, "cancel")}</button>
            <button type="submit" disabled={busy} className={`${button} flex-1`} style={accent}>{t(lang, "saveSplit")}</button>
          </div>
        </form>
      )}
      {e.editable && !refunding && (deleting ? (
        <div className="pt-3 pb-1">
          <p className="pb-2 text-[15px] text-text">{t(lang, "deleteSplitAsk")}</p>
          <div className="flex gap-2">
            <button type="button" className={`${button} flex-1 bg-bg border border-border-light text-text`} onClick={() => setDeleting(false)}>{t(lang, "cancel")}</button>
            <button type="button" disabled={busy} className={`${button} flex-1`} style={{ background: "var(--color-danger-strong)", color: "#fff" }} onClick={() => { if (!tooSoon()) onDelete(); }}>{t(lang, "deleteThis")}</button>
          </div>
        </div>
      ) : (
        <button type="button" className={`${button} w-full mt-2 mb-1`} style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }} onClick={() => { setDeleting(true); asked(); }}>{t(lang, "deleteSplit")}</button>
      ))}
    </Sheet>
  );
}
