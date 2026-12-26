import { useEffect, useRef, useState } from "react";
import Sheet from "../ui/Sheet";
import { t } from "../../data/i18n";
import { getCategoryEmoji } from "../../data/categories";
import { categoryNames } from "../../lib/names";
import { IconChevronDown } from "../ui/icons";

/** The categories in the order one walks the store: dragged, or with ↑ ↓. */
export default function AisleSheet({ open, onClose, lang, listLang, categories, automatic, onChange }: {
  open: boolean;
  onClose: () => void;
  lang: string;
  listLang: string;
  /** In the order they are shown now. */
  categories: string[];
  /** Nobody has touched the order. */
  automatic: boolean;
  onChange: (order: string[] | null) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const box = useRef<HTMLUListElement>(null);
  const latest = useRef({ categories, onChange });
  useEffect(() => { latest.current = { categories, onChange }; });

  const move = (cat: string, to: number) => {
    const { categories: now, onChange: change } = latest.current;
    if (to < 0 || to >= now.length || now.indexOf(cat) === to) return;
    const rest = now.filter(c => c !== cat);
    change([...rest.slice(0, to), cat, ...rest.slice(to)]);
  };

  useEffect(() => {
    if (!dragging) return;
    // On the window: the row itself moves around in the page.
    const onMove = (e: PointerEvent) => {
      const rows = [...(box.current?.children ?? [])];
      const to = rows.findIndex(r => { const b = r.getBoundingClientRect(); return e.clientY >= b.top && e.clientY < b.bottom; });
      if (to >= 0) move(dragging, to);
    };
    const stop = () => setDragging(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [dragging]);

  const arrow = "shrink-0 w-11 h-12 flex items-center justify-center rounded-lg text-text cursor-pointer active:bg-text/10 disabled:opacity-25 disabled:cursor-default";
  return (
    <Sheet open={open} onClose={onClose} title={t(lang, "aisleOrder")} closeLabel={t(lang, "close")}>
      <p className="text-[15px] text-text-soft pb-3">{t(lang, "aisleHint")}</p>
      <ul ref={box} className="list-none p-0 m-0 rounded-[14px] bg-bg divide-y divide-border overflow-hidden">
        {categories.map((cat, i) => {
          const { primary, secondary } = categoryNames(cat, listLang, lang);
          return (
            <li key={cat} data-aisle={cat} className="flex items-center min-h-[56px] pr-1"
              style={{ background: dragging === cat ? "var(--color-accent-soft)" : undefined }}>
              <span aria-hidden="true" onPointerDown={e => { e.preventDefault(); setDragging(cat); }}
                className="shrink-0 w-11 h-14 flex items-center justify-center text-[20px] text-text-muted cursor-grab select-none" style={{ touchAction: "none" }}>⠿</span>
              <span aria-hidden="true" className="shrink-0 w-8 text-[20px]">{getCategoryEmoji(cat)}</span>
              <span className="flex-1 min-w-0 py-1.5 leading-tight break-words">
                <span className="block text-[16px] font-semibold text-text">{primary}</span>
                {secondary && <span className="block text-[13px]" style={{ color: "var(--color-secondary-name)" }}>{secondary}</span>}
              </span>
              <button type="button" className={arrow} disabled={i === 0} aria-label={t(lang, "moveUp").replace("{name}", secondary || primary)} onClick={() => move(cat, i - 1)}>
                <IconChevronDown size={24} className="rotate-180" />
              </button>
              <button type="button" className={arrow} disabled={i === categories.length - 1} aria-label={t(lang, "moveDown").replace("{name}", secondary || primary)} onClick={() => move(cat, i + 1)}>
                <IconChevronDown size={24} />
              </button>
            </li>
          );
        })}
      </ul>
      {!automatic && (
        <button type="button" onClick={() => onChange(null)} className="w-full min-h-[52px] mt-3 rounded-[14px] text-[16px] font-bold cursor-pointer bg-bg border border-border-light text-text">
          {t(lang, "aisleAuto")}
        </button>
      )}
    </Sheet>
  );
}
