import { t, type TranslationKey } from "../../data/i18n";
import { IconChevronRight } from "../ui/icons";

export type ProductPane = "edit" | "price" | "comm" | "trans" | "hist" | "recipes" | "del";

const OPTIONS: { key: ProductPane; icon: string; label: TranslationKey; hint?: TranslationKey }[] = [
  { key: "edit", icon: "✏️", label: "tabEdit" },
  { key: "price", icon: "💰", label: "pricesTitle", hint: "pricesHint" },
  { key: "recipes", icon: "🍳", label: "recipes" },
  { key: "comm", icon: "💬", label: "tabComments" },
  { key: "trans", icon: "🌍", label: "tabLangs" },
  { key: "hist", icon: "📋", label: "tabHistory" },
];

/** What is under "More options" of a product, on its page and in the store. */
export default function ProductOptions({ lang, comments = 0, onPick, className = "bg-card" }: { lang: string; comments?: number; onPick: (pane: ProductPane) => void; className?: string }) {
  return (
    <>
      <div className={`rounded-[14px] divide-y divide-border overflow-hidden ${className}`}>
        {OPTIONS.map(o => (
          <button key={o.key} type="button" onClick={() => onPick(o.key)}
            className="w-full min-h-[56px] flex items-center gap-3 px-4 py-2 text-left cursor-pointer active:bg-text/5">
            <span className="text-[22px]" aria-hidden="true">{o.icon}</span>
            <span className="flex-1 min-w-0 text-[17px] text-text">{t(lang, o.label)}{o.hint && <span className="block text-[14px] leading-snug text-text-soft">{t(lang, o.hint)}</span>}</span>
            {o.key === "comm" && comments > 0 && <span className="text-[15px] text-text-soft tabular-nums">{comments}</span>}
            <IconChevronRight size={20} className="text-text-muted" />
          </button>
        ))}
      </div>
      <button type="button" onClick={() => onPick("del")}
        className="w-full min-h-[56px] mt-3 flex items-center gap-3 px-4 rounded-[14px] text-left text-[17px] font-semibold cursor-pointer"
        style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
        <span className="text-[22px]" aria-hidden="true">🗑</span>{t(lang, "tabDelete")}
      </button>
    </>
  );
}
