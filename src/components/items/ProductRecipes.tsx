import { useEffect, useState } from "react";
import { t, formatQtyUnit } from "../../data/i18n";
import type { Purchase } from "../../hooks/usePurchases";
import { dayKey, dayTitle } from "../../lib/days";
import { pb, type Item } from "../../lib/pocketbase";

interface Part { n: string; q: number; u: string; r?: string; url?: string }

/** What one recipe asked for, as it asked for it (not rounded to buy). */
function say({ q, u }: { q: number; u: string }, lang: string): string {
  if (!(q > 0)) return "";
  const big = q >= 1000 ? { g: "kg", ml: "L" }[u] : undefined;
  return formatQtyUnit(String(big ? Math.round(q / 10) / 100 : u === "g" || u === "ml" ? Math.round(q) : Math.round(q * 100) / 100), big ?? u, lang);
}

/** The same recipe asking twice for it ("butter", "butter for the tin"). */
function together(parts: Part[], lang: string) {
  const byRecipe = new Map<string, { name: string; url: string; sums: Map<string, number> }>();
  for (const p of parts) {
    const key = p.r ?? p.n, one = byRecipe.get(key) ?? { name: p.n, url: p.url ?? "", sums: new Map<string, number>() };
    if (p.q > 0) one.sums.set(p.u, (one.sums.get(p.u) ?? 0) + p.q);
    byRecipe.set(key, one);
  }
  return [...byRecipe].map(([key, r]) => ({ key, name: r.name, url: r.url, amount: [...r.sums].map(([u, q]) => say({ q, u }, lang)).join(" + ") }));
}

/** The recipes a product is for now, with how much each one asks for and what
 *  is apart from them; and the ones it was bought for before. */
export default function ProductRecipes({ item, purchases, lang }: { item: Item; purchases: Purchase[]; lang: string }) {
  const [now] = useState(Date.now);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const parts = item.recipes?.parts ?? [], base = item.recipes?.base;
  const ids = [...new Set(parts.map(p => p.r))].join(",");
  useEffect(() => {
    if (!ids) return;
    let here = true;
    pb.collection("recipes").getFullList<{ id: string; url: string }>({ filter: ids.split(",").map(id => pb.filter("id = {:id}", { id })).join(" || "), fields: "id,url", requestKey: null })
      .then(rows => { if (here) setUrls(Object.fromEntries(rows.map(r => [r.id, r.url]))); }, err => console.warn("[recipes]", err));
    return () => { here = false; };
  }, [ids]);

  const current = together(parts.map(p => ({ ...p, url: urls[p.r] })), lang);
  const before = purchases.filter(p => p.recipes?.length && p.item_id !== item.id).map(p => ({ id: p.id, day: dayTitle(dayKey(p.bought_at), lang, now), recipes: together(p.recipes!, lang) }));

  const line = (r: { key: string; name: string; url?: string; amount: string }) => (
    <li key={r.key} className="flex items-center gap-3 px-4 py-2 min-h-[52px]">
      <span className="flex-1 min-w-0">
        <span className="block text-[16px] text-text break-words">{r.name}</span>
        {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[36px] text-[14px] font-bold underline" style={{ color: "var(--color-accent-ink)" }}>{t(lang, "recipeOpen")}</a>}
      </span>
      <span className="shrink-0 max-w-[45%] text-right text-[16px] font-bold text-text tabular-nums">{r.amount || "–"}</span>
    </li>
  );
  if (!current.length && !before.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 p-5 text-center text-[15px] text-text-soft">
        <span className="text-[32px]" aria-hidden="true">🍳</span>
        <span>{t(lang, "recipesNever")}</span>
      </div>
    );
  }
  const heading = "px-1 pt-2 pb-1.5 text-[15px] font-bold text-text";
  const card = "list-none m-0 p-0 rounded-[14px] bg-card divide-y divide-border overflow-hidden";
  return (
    <div className="p-3 flex flex-col gap-1">
      {current.length > 0 && (
        <section data-recipes="now">
          <h2 className={heading}>{t(lang, "recipesNow")}</h2>
          <ul className={card}>
            {current.map(line)}
            {base && base.q > 0 && line({ key: "apart", name: t(lang, "recipeApart"), amount: say(base, lang) })}
          </ul>
        </section>
      )}
      {before.length > 0 && (
        <section data-recipes="before">
          <h2 className={heading}>{t(lang, "recipesBefore")}</h2>
          <div className="flex flex-col gap-2">
            {before.map(b => (
              <div key={b.id} className="rounded-[14px] bg-card overflow-hidden">
                <p className="px-4 pt-2.5 text-[14px] text-text-soft first-letter:uppercase">{b.day}</p>
                <ul className={card}>{b.recipes.map(line)}</ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
