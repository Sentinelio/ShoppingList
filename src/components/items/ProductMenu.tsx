import type { ReactNode } from "react";
import { t, type TranslationKey } from "../../data/i18n";
import type { Item } from "../../lib/pocketbase";
import { productKeyOf } from "../../hooks/usePurchases";
import { useItemComments } from "../../hooks/useItemData";
import type { ProductPane } from "../../lib/router";
import { IconChevronRight } from "../ui/icons";

interface Props {
  item: Item;
  lang: string;
  onBought: (on: boolean) => void;
  onUnavailable: (on: boolean) => void;
  claim?: { name: string; mine: boolean } | null;
  /** Not given where there is nobody else to tell, or nothing to buy. */
  onClaim?: (on: boolean) => void;
  /** Whom it is for, in a list with accounts. */
  forWho?: string;
  onForWho: () => void;
  onPane: (pane: ProductPane) => void;
}

const ROW = "w-full min-h-[52px] flex items-center gap-3 px-4 py-1.5 text-left cursor-pointer active:bg-text/5";

function Row({ icon, label, hint, value, end, ...rest }: { icon: string; label: string; hint?: string; value?: string; end?: ReactNode; onClick: () => void; "aria-pressed"?: boolean }) {
  return (
    <button type="button" className={ROW} {...rest}>
      <span className="text-[22px]" aria-hidden="true">{icon}</span>
      <span className="flex-1 min-w-0 break-words text-[17px] text-text">{label}{hint && <span className="block text-[14px] leading-snug text-text-soft">{hint}</span>}</span>
      {value && <span className="text-[15px] text-text-soft tabular-nums">{value}</span>}
      {end ?? <IconChevronRight size={20} className="text-text-muted" />}
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="px-1 mb-1 text-[14px] font-semibold text-text-soft">{title}</h3>
      <div className="rounded-[14px] bg-bg divide-y divide-border overflow-hidden">{children}</div>
    </section>
  );
}

/** Everything that can be done with a product, by what it is about. */
export default function ProductMenu({ item, lang, onBought, onUnavailable, claim, onClaim, forWho, onForWho, onPane }: Props) {
  const { rows: comments } = useItemComments(item.id, item.list_id, productKeyOf(item));
  const state = item.unavailable ? "unavailable" : item.checked ? "bought" : "pending";
  const big = "flex-1 min-h-[52px] px-2 rounded-[14px] text-[17px] font-bold cursor-pointer";
  const back = (undo: () => void) => <button type="button" onClick={undo} className={`${big} bg-bg border border-border-light text-text`}>↩ {t(lang, "backToBuy")}</button>;
  const pane = (key: ProductPane, icon: string, label: TranslationKey, value?: string) => <Row icon={icon} label={t(lang, label)} value={value} onClick={() => onPane(key)} />;
  return (
    <div className="flex flex-col gap-3 pb-1">
      <div className="flex gap-2">
        {state === "bought" ? back(() => onBought(false)) : (
          <button type="button" onClick={() => onBought(true)} className={big} style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>✓ {t(lang, "gotIt")}</button>
        )}
        {state === "unavailable" ? back(() => onUnavailable(false)) : (
          <button type="button" onClick={() => onUnavailable(true)} className={big} style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>🚫 {t(lang, "notHere")}</button>
        )}
      </div>
      {((onClaim && !(claim && !claim.mine)) || forWho) && (
        <Group title={t(lang, "menuBuying")}>
          {onClaim && !(claim && !claim.mine) && (
            <Row icon="🙋" label={t(lang, claim ? "claimMine" : "claim")} hint={claim ? t(lang, "claimMineHint") : undefined} aria-pressed={!!claim} onClick={() => onClaim(!claim)}
              end={claim ? <span className="text-[20px] font-bold text-success" aria-hidden="true">✓</span> : <span />} />
          )}
          {forWho && <Row icon="👤" label={t(lang, "forWho")} hint={forWho} onClick={onForWho} />}
        </Group>
      )}
      <Group title={t(lang, "menuProduct")}>
        {pane("edit", "✏️", "tabEdit")}
        {pane("price", "💰", "pricesTitle")}
        {pane("recipes", "🍳", "recipes")}
        {pane("trans", "🌍", "tabLangs")}
      </Group>
      <Group title={t(lang, "menuActivity")}>
        {pane("comm", "💬", "tabComments", comments.length ? String(comments.length) : undefined)}
        {pane("hist", "📋", "tabHistory")}
      </Group>
      <button type="button" onClick={() => onPane("del")} className="w-full min-h-[52px] flex items-center gap-3 px-4 rounded-[14px] text-left text-[17px] font-semibold cursor-pointer"
        style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
        <span className="text-[22px]" aria-hidden="true">🗑</span>{t(lang, "tabDelete")}
      </button>
    </div>
  );
}
