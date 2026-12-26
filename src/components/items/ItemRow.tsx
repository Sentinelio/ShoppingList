import { memo, type ReactNode } from "react";
import type { Item } from "../../lib/pocketbase";
import { t, amountOf } from "../../data/i18n";
import { primaryName, secondaryName } from "../../lib/names";
import { isUntranslated } from "../../lib/suggestRank";
import { highlight } from "../../lib/highlight";
import { useNarrow } from "../../lib/textSize";
import ItemIcon from "./ItemIcon";
import ZoomablePhoto from "./ZoomablePhoto";
import { IconCheck } from "../ui/icons";

interface ItemRowProps {
  item: Item;
  listLang: string;
  userLang: string;
  /** Search query to highlight in both names. */
  query?: string;
  /** "New · Marta", "Seen by Manu". */
  tag?: string;
  /** "I'll get it": who, in words, and whether it is me. */
  claim?: string;
  claimMine?: boolean;
  /** "For Ana": beside the name, never under it. */
  forWho?: string;
  onToggle: (itemId: string, checked: boolean) => void;
  onOpen: (item: Item) => void;
}

// One product inside a category block: icon, primary name (list country's
// language; red with a dot when important), my language below, qty pill and
// the check box on the right. A tap on the product's photo shows it large; the
// rest of the row opens the product.
function ItemRow({ item, listLang, userLang, query, tag, claim, claimMine, forWho, onToggle, onOpen }: ItemRowProps) {
  const primary = primaryName(item, listLang);
  const mine = secondaryName(item, listLang, userLang);
  const untranslated = isUntranslated(item.translations, listLang) || isUntranslated(item.translations, userLang);
  const qty = amountOf(item, userLang);
  const mark = (s: string): ReactNode => (query ? highlight(s, query) : s);
  // With big letters (or a tiny phone) the name needs the whole width.
  const narrow = useNarrow();
  const amount = qty && (
    <span className="shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold tabular-nums"
      style={{ background: "color-mix(in srgb, var(--color-text) 7%, transparent)", color: "var(--color-text)" }}>
      {qty}
    </span>
  );
  const done = item.checked && !item.unavailable;

  return (
    <div data-item={item.id} className="flex items-center gap-3 pl-3 min-h-[56px]" data-claimed={claim ? (claimMine ? "me" : "other") : undefined}
      style={{ opacity: done ? 0.75 : 1, background: claim ? (claimMine ? "var(--color-accent-soft)" : "color-mix(in srgb, var(--color-info) 20%, var(--color-card))") : undefined }}>
      {item.photo && (
        <ZoomablePhoto src={item.photo} name={primary} lang={userLang} className="shrink-0 min-h-[44px] flex items-center">
          <ItemIcon name={item.original} en={item.translations?.en} category={item.category} photo={item.photo} size={40} />
        </ZoomablePhoto>
      )}
      <button
        type="button"
        data-tour="open"
        onClick={() => onOpen(item)}
        className="flex-1 min-w-0 flex items-center gap-3 py-2 text-left cursor-pointer active:opacity-70"
      >
        {!item.photo && <ItemIcon name={item.original} en={item.translations?.en} category={item.category} size={40} />}
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <span
              lang={item.translations?.[listLang] ? listLang : undefined}
              className={`${forWho ? "min-w-0 truncate" : "line-clamp-3 break-words hyphens-auto"} text-[15px] font-semibold leading-tight`}
              style={{
                color: item.important ? "var(--color-important)" : "var(--color-primary-name)",
                textDecoration: done ? "line-through" : undefined,
              }}
            >
              {mark(primary)}
            </span>
            {item.important && (
              <span
                className="shrink-0 rounded-full"
                style={{ width: 9, height: 9, background: "var(--color-important)" }}
                role="img"
                aria-label={t(userLang, "important")}
              />
            )}
            {forWho && (
              <span data-for className="shrink-0 max-w-[60%] truncate rounded-full px-2 py-0.5 text-[13px] leading-tight font-bold text-text"
                style={{ background: "color-mix(in srgb, var(--color-info) 22%, var(--color-card))" }}>{forWho}</span>
            )}
          </span>
          {mine && (
            <span className="line-clamp-3 break-words hyphens-auto text-[13px] leading-tight mt-0.5" style={{ color: "var(--color-secondary-name)" }}>
              {mark(mine)}
            </span>
          )}
          {narrow && amount && <span className="block mt-1">{amount}</span>}
          {claim && <span className="block text-[13px] leading-tight mt-0.5 font-semibold text-text">🙋 {claim}</span>}
          {tag && <span className="block text-[13px] leading-tight mt-0.5 font-semibold" style={{ color: "var(--color-accent-ink)" }}>{tag}</span>}
          {untranslated && <span className="block truncate text-[13px] leading-tight mt-0.5 text-text-soft">{t(userLang, "untranslated")}</span>}
        </span>
        {!narrow && amount}
      </button>
      <button
        type="button"
        role="checkbox"
        data-tour="tick"
        aria-checked={item.checked}
        aria-label={`${t(userLang, item.checked ? "uncheck" : "check")}: ${mine || primary}`}
        onClick={() => onToggle(item.id, !item.checked)}
        className="shrink-0 w-12 h-14 flex items-center justify-center cursor-pointer"
      >
        <span
          className="flex items-center justify-center rounded-[7px]"
          style={{
            width: 24,
            height: 24,
            border: item.checked ? "none" : "2px solid var(--color-text-muted)",
            background: item.checked ? "var(--color-accent)" : "transparent",
            color: "var(--color-on-accent)",
          }}
        >
          {item.checked && <IconCheck size={16} strokeWidth={3} />}
        </span>
      </button>
    </div>
  );
}

export default memo(ItemRow);
