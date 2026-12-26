import { useMemo, useState } from "react";
import { t } from "../../data/i18n";
import { primaryName, secondaryName } from "../../lib/names";
import { notNow, saidNotNow, usuallyDue } from "../../lib/usual";
import { productKeyOf, type Purchase } from "../../hooks/usePurchases";
import type { Item } from "../../lib/pocketbase";
import ItemIcon from "../items/ItemIcon";
import { IconClose } from "../ui/icons";

interface Props {
  listId: string;
  purchases: Purchase[];
  items: Item[];
  listLang: string;
  userLang: string;
  onAdd: (p: Purchase) => void;
}

/** "You usually buy:" under the list, what is bought regularly and is due. */
export default function UsualProducts({ listId, purchases, items, listLang, userLang, onAdd }: Props) {
  const [hidden, setHidden] = useState(() => saidNotNow(listId));
  const due = useMemo(() => usuallyDue(purchases, new Set([...items.map(productKeyOf), ...hidden])), [purchases, items, hidden]);
  if (!due.length) return null;
  const hide = (key: string) => setHidden(prev => new Set(prev).add(key));
  return (
    <section className="mt-4 mb-2 text-left" aria-labelledby="usual-title">
      <h2 id="usual-title" className="px-1 mb-1.5 text-[15px] font-semibold text-text-soft">{t(userLang, "usualTitle")}</h2>
      <div className="rounded-[14px] border border-dashed border-border-light divide-y divide-border overflow-hidden">
        {due.map(p => {
          const main = primaryName(p, listLang), mine = secondaryName(p, listLang, userLang);
          return (
            <div key={p.product_key} className="flex items-center gap-2 pl-3 pr-1 py-2">
              <ItemIcon name={p.original} en={p.translations?.en} category={p.category} size={36} />
              <span className="flex-1 min-w-0 px-1">
                <span className="line-clamp-2 [overflow-wrap:anywhere] text-[15px] font-semibold leading-tight" style={{ color: "var(--color-primary-name)" }}>{main}</span>
                {mine && <span className="line-clamp-2 [overflow-wrap:anywhere] text-[13px] leading-tight mt-0.5" style={{ color: "var(--color-secondary-name)" }}>{mine}</span>}
              </span>
              <button type="button" onClick={() => { hide(p.product_key); onAdd(p); }} aria-label={`${t(userLang, "usualAdd")}: ${mine || main}`}
                className="shrink-0 min-h-[44px] px-4 rounded-xl text-[15px] font-bold cursor-pointer"
                style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>+ {t(userLang, "usualAdd")}</button>
              <button type="button" onClick={() => { notNow(listId, p.product_key); hide(p.product_key); }} aria-label={`${t(userLang, "usualNo")}: ${mine || main}`}
                className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-text-muted cursor-pointer"><IconClose size={18} /></button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
