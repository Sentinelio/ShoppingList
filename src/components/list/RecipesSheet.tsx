import { useCallback, useEffect, useRef, useState } from "react";
import Sheet from "../ui/Sheet";
import { t, formatQtyUnit } from "../../data/i18n";
import { capitalize } from "../../lib/names";
import { callRoute, pb } from "../../lib/pocketbase";
import { isNetworkError } from "../../lib/netError";
import { dictionaryEntries } from "../../lib/dictSuggest";
import { buildIndex, plainText, readLine, readRecipe, readServings, type Ingredient, type RecipeIndex } from "../../lib/recipe";
import { linkIn } from "../../lib/sharedRecipe";
import { IconCheck } from "../ui/icons";

interface Recipe { id: string; name: string; url: string; servings: number; wanted: number }
interface Page { name: string; servings: string; lang: string; lines: string[] }
interface Row extends Ingredient { on: boolean; lang: string }
interface Draft { id: string; name: string; url: string; servings: number; wanted: number; rows: Row[] }

let kept: { listId: string; draft: Draft } | null = null;

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), b => (b % 36).toString(36)).join("");

const button = "min-h-[52px] px-4 rounded-[14px] text-[16px] font-bold cursor-pointer disabled:opacity-50";
const accent = { background: "var(--color-accent)", color: "var(--color-on-accent)" };

/** Recipes into the list: from a link or its ingredients copied, checked
 *  before adding them; and the ones already there, for how many, and out. */
export default function RecipesSheet({ onClose, listId, lang, shared, onChanged }: {
  onClose: () => void;
  listId: string;
  lang: string;
  /** What came from another app, or from the add field: read at once. */
  shared: string;
  onChanged: () => void;
}) {
  const [text, setText] = useState(shared);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<Draft | null>(() => (!shared && kept?.listId === listId ? kept.draft : null));
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [asking, setAsking] = useState("");
  const indexes = useRef<Record<string, RecipeIndex>>({});
  // Closed or read again meanwhile: a late answer isn't for this screen.
  const turn = useRef(0);

  const explain = useCallback((err: unknown) => {
    console.warn("[recipes]", err);
    const code = err instanceof Error ? err.message : "";
    const status = (err as { status?: number }).status;
    setProblem(t(lang, isNetworkError(err) || status === 0 ? "recipeOffline"
      : /recipe_none/i.test(code) ? "recipeNone" : /recipe_link/i.test(code) ? "recipeNoLink"
      : /recipe_busy/i.test(code) ? "recipeBusy" : /recipe_daily_limit/i.test(code) ? "recipeLimit" : /recipe_too_many/i.test(code) ? "recipeTooMany" : "saveFailed"));
  }, [lang]);

  const load = useCallback(async () => {
    try {
      setRecipes(await pb.collection("recipes").getFullList<Recipe>({ filter: pb.filter("list_id = {:listId}", { listId }), sort: "created_at", fields: "id,name,url,servings,wanted", requestKey: null }));
    } catch (err) { console.warn("[recipes]", err); }
  }, [listId]);

  const read = useCallback(async (said: string) => {
    const mine = ++turn.current;
    setBusy(true);
    setProblem("");
    try {
      const url = linkIn(said);
      const page: Page = url ? await callRoute<Page>("recipes/read", { url }) : { name: "", servings: "", lang: "", lines: said.split(/[\r\n]+/).filter(l => l.trim()) };
      const entries = await dictionaryEntries();
      if (mine !== turn.current) return;
      const { lang: from, items } = readRecipe(page.lines, page.lang, l => (indexes.current[l] ??= buildIndex(entries, l)));
      if (!items.length) throw new Error("recipe_none");
      const servings = readServings(page.servings);
      setDraft({
        id: newId(), url, name: plainText(page.name).slice(0, 200) || t(lang, "recipe"), servings, wanted: servings,
        rows: items.map(i => ({ ...i, on: !i.staple, lang: from })),
      });
    } catch (err) {
      if (mine === turn.current) explain(err);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [lang, explain]);

  // Once, on opening. Another language meanwhile doesn't start it again.
  const start = useRef(() => { void load(); if (shared) void read(shared); });
  useEffect(() => {
    const turns = turn;
    start.current();
    return () => { turns.current++; };
  }, []);
  // Closed halfway, it is still there on opening again.
  useEffect(() => { kept = draft && { listId, draft }; }, [draft, listId]);

  const nameOf = (r: Row) => capitalize(r.entry?.translations[lang] || r.name);
  const change = (i: number, next: Partial<Row>) => setDraft(d => d && { ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...next } : r)) });
  // Corrected by hand: looked up again, in my language.
  const rename = async (i: number, typed: string) => {
    const name = typed.trim().slice(0, 200);
    if (!draft || !name || name === nameOf(draft.rows[i])) return;
    const entries = await dictionaryEntries();
    const index = (indexes.current[lang] ??= buildIndex(entries, lang));
    const found = readLine(name, lang, index);
    change(i, { name, lang, note: "", entry: found.length === 1 ? found[0].entry : undefined, on: true });
  };

  const add = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setProblem("");
    try {
      await callRoute("recipes/add", {
        id: draft.id, list_id: listId, name: draft.name, url: draft.url, servings: draft.servings, wanted: draft.wanted,
        ingredients: draft.rows.filter(r => r.on).map(r => ({
          original: r.entry?.translations[lang] || r.name,
          translations: r.entry?.translations ?? { [r.lang]: r.name, en: r.name },
          category: r.entry?.category || "other", qty: r.qty ?? 0, unit: r.unit, note: r.note,
        })),
      });
      setDraft(null);
      setText("");
      onChanged();
      await load();
    } catch (err) { explain(err); } finally { setBusy(false); }
  };

  const act = async (path: string, body: object) => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try { await callRoute(path, body); onChanged(); } catch (err) { explain(err); }
    setAsking("");
    await load();
    setBusy(false);
  };

  const people = (n: number, set: (n: number) => void) => (
    <span className="flex items-center gap-1">
      {[-1, 1].map(d => (
        <button key={d} type="button" disabled={busy || n + d < 1 || n + d > 100} onClick={() => set(n + d)} aria-label={`${t(lang, d < 0 ? "less" : "moreOf")}: ${t(lang, "servings")}`}
          className={`w-11 h-11 rounded-full bg-bg border border-border-light text-[22px] font-bold text-text cursor-pointer disabled:opacity-35 ${d < 0 ? "order-1" : "order-3"}`}>{d < 0 ? "−" : "+"}</button>
      ))}
      <b data-servings aria-live="polite" className="order-2 min-w-[34px] text-center text-[18px] text-text tabular-nums">{n}</b>
    </span>
  );
  const times = draft && draft.servings ? draft.wanted / draft.servings : 1;
  // As it will be bought: whole pieces and grams.
  const amount = (r: Row) => (r.qty ? String(Math.ceil(r.qty * times - 1e-6)) : "");
  const setAmount = (i: number, r: Row, typed: string) => {
    const n = Number(typed.trim().replace(",", "."));
    if (typed.trim() === amount(r) || !(n >= 0 && n <= 100_000)) return;
    change(i, n ? { qty: n / times, unit: r.unit || "x", on: true } : { qty: null, unit: "" });
  };
  const chosen = draft?.rows.filter(r => r.on).length ?? 0;

  return (
    <Sheet open onClose={onClose} title={draft ? draft.name : t(lang, "recipes")} closeLabel={t(lang, "close")}>
      {problem && <p role="alert" className="mb-3 px-3 py-2.5 rounded-xl text-[15px] font-semibold" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>{problem}</p>}
      {draft ? (
        <>
          {!draft.url && (
            <input defaultValue="" onChange={e => { const name = e.target.value.trim().slice(0, 200) || t(lang, "recipe"); setDraft(d => d && { ...d, name }); }}
              maxLength={200} aria-label={t(lang, "recipeName")} placeholder={t(lang, "recipeName")} enterKeyHint="done" data-recipe-name
              className="w-full h-12 mb-2 px-3.5 rounded-xl bg-bg border border-border-light text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent" />
          )}
          {draft.servings > 0 && (
            <div className="flex items-center justify-between gap-2 pb-2">
              <span className="text-[16px] font-semibold text-text">{t(lang, "servings")}</span>
              {people(draft.wanted, wanted => setDraft(d => d && { ...d, wanted }))}
            </div>
          )}
          <p className="text-[15px] text-text-soft pb-2">{t(lang, "recipeCheck")}</p>
          <ul className="list-none p-0 m-0 rounded-[14px] bg-bg divide-y divide-border overflow-hidden">
            {draft.rows.map((r, i) => (
              <li key={i} data-ingredient={r.on ? "on" : "off"} className="flex items-center min-h-[56px] pr-1.5">
                <button type="button" role="checkbox" aria-checked={r.on} aria-label={nameOf(r)} onClick={() => change(i, { on: !r.on })} className="shrink-0 w-12 h-14 flex items-center justify-center cursor-pointer">
                  <span className="w-6 h-6 rounded-[7px] flex items-center justify-center"
                    style={{ border: r.on ? "none" : "2px solid var(--color-text-muted)", background: r.on ? "var(--color-accent)" : "transparent", color: "var(--color-on-accent)" }}>
                    {r.on && <IconCheck size={16} strokeWidth={3} />}
                  </span>
                </button>
                <span className="flex-1 min-w-0 pb-2" style={{ opacity: r.on ? 1 : 0.7 }}>
                  <input key={nameOf(r)} defaultValue={nameOf(r)} maxLength={200} aria-label={nameOf(r)} aria-describedby={`recipe-line-${i}`} enterKeyHint="done"
                    onBlur={e => void rename(i, e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    className="w-full h-11 bg-transparent text-[16px] font-semibold text-text outline-none rounded focus:ring-2 focus:ring-accent" />
                  <span id={`recipe-line-${i}`} className="block text-[13px] leading-tight text-text-soft break-words">{r.line}{r.staple && !r.on ? ` · ${t(lang, "recipeStaple")}` : ""}</span>
                </span>
                <input key={amount(r)} data-amount defaultValue={amount(r)} inputMode="decimal" maxLength={8} placeholder="–" aria-label={`${t(lang, "quantity")}: ${nameOf(r)}`} enterKeyHint="done"
                  onBlur={e => setAmount(i, r, e.target.value)} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  className="shrink-0 w-[58px] h-11 ml-2 px-1 rounded-lg bg-card border border-border-light text-center text-[16px] font-semibold text-text tabular-nums outline-none focus:border-accent" />
                <span className="shrink-0 w-[34px] pl-1 text-[13px] text-text-soft">{amount(r) && formatQtyUnit(amount(r), r.unit, lang).split(" ").slice(1).join(" ")}</span>
              </li>
            ))}
          </ul>
          <div className="sticky -bottom-1 -mb-1 flex gap-2 pt-3 pb-1 bg-card">
            <button type="button" className={`${button} bg-bg border border-border-light text-text`} onClick={() => setDraft(null)}>{t(lang, "cancel")}</button>
            <button type="button" disabled={busy || !chosen} onClick={() => void add()} className={`${button} flex-1`} style={accent}>{t(lang, "recipeAdd")} ({chosen})</button>
          </div>
        </>
      ) : (
        <>
          <form onSubmit={e => { e.preventDefault(); if (text.trim()) void read(text); }} className="flex flex-col gap-2">
            <label htmlFor="recipe-text" className="text-[15px] text-text-soft">{t(lang, "recipePaste")}</label>
            <textarea id="recipe-text" rows={3} value={text} onChange={e => setText(e.target.value.slice(0, 20000))} placeholder="https://…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-bg border border-border-light text-text text-[16px] placeholder:text-text-muted outline-none focus:border-accent" />
            <button type="submit" disabled={busy || !text.trim()} className={button} style={accent}>{t(lang, busy && text ? "recipeReading" : "recipeRead")}</button>
          </form>
          {recipes.length > 0 && (
            <>
              <h3 className="pt-5 pb-2 text-[15px] font-bold text-text">{t(lang, "recipesHere")}</h3>
              <ul className="list-none p-0 m-0 flex flex-col gap-2">
                {recipes.map(r => (
                  <li key={r.id} data-recipe={r.id} className="rounded-[14px] bg-bg px-3 py-2">
                    <p className="text-[16px] font-semibold text-text break-words">🍳 {r.name}</p>
                    <div className="flex flex-wrap items-center gap-x-3">
                      {r.servings > 0 && <span className="flex items-center gap-2 text-[14px] text-text-soft">{t(lang, "servings")} {people(r.wanted, wanted => void act("recipes/servings", { id: r.id, wanted }))}</span>}
                      {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="min-h-[44px] flex items-center text-[15px] font-bold underline" style={{ color: "var(--color-accent-ink)" }}>{t(lang, "recipeOpen")}</a>}
                      <button type="button" onClick={() => setAsking(asking === r.id ? "" : r.id)} className="min-h-[44px] text-[15px] font-bold cursor-pointer" style={{ color: "var(--color-danger-ink)" }}>{t(lang, "recipeRemove")}</button>
                    </div>
                    {asking === r.id && (
                      <div className="pt-1 pb-1">
                        <p className="text-[15px] text-text pb-2">{t(lang, "recipeRemoveAsk")}</p>
                        <div className="flex gap-2">
                          <button type="button" className={`${button} flex-1 bg-card border border-border-light text-text`} onClick={() => setAsking("")}>{t(lang, "cancel")}</button>
                          <button type="button" disabled={busy} className={`${button} flex-1`} style={{ background: "var(--color-danger-strong)", color: "#fff" }} onClick={() => void act("recipes/remove", { id: r.id })}>{t(lang, "recipeRemoveYes")}</button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
