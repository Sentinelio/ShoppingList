import { useDialog } from "../../hooks/useDialog";
import { useBackToClose } from "../../lib/router";
import { t } from "../../data/i18n";
import { IconCheck, IconShare } from "../ui/icons";

interface ListMenuProps {
  open: boolean;
  onClose: () => void;
  lang: string;
  sortByCategory: boolean;
  onToggleSort: () => void;
  /** Only while they are sorted by category. */
  onAisles: () => void;
  onShare: () => void;
  onRecipes?: () => void;
  onAccounts?: () => void;
  /** Buying now, and how to start or finish. */
  shopping: boolean;
  onShopping?: () => void;
  /** Personal archive (only hides the list for me). */
  onArchive?: () => void;
  onSettings: () => void;
}

// 3.9 — ⋮ menu anchored under the top bar.
export default function ListMenu({ open, onClose, lang, sortByCategory, onToggleSort, onAisles, onShare, onRecipes, onAccounts, shopping, onShopping, onArchive, onSettings }: ListMenuProps) {
  useBackToClose(open, onClose);
  const box = useDialog<HTMLDivElement>(open, onClose);

  if (!open) return null;
  const item = "w-full min-h-[48px] flex items-center gap-3 px-4 text-left text-[15px] cursor-pointer active:bg-text/5";
  return (
    <div className="fixed inset-0 z-50" onClick={onClose}>
      <div
        ref={box}
        role="menu"
        aria-label={t(lang, "more")}
        className="absolute right-2 w-64 rounded-[14px] bg-card border border-border-light shadow-2xl overflow-hidden divide-y divide-border"
        style={{ top: "calc(env(safe-area-inset-top) + 52px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {onShopping && (
          <button role="menuitemcheckbox" aria-checked={shopping} className={item} onClick={() => { onShopping(); onClose(); }}>
            <span className="flex-1 text-text">🛒 {t(lang, "doingBuy")}</span>
            {shopping && <IconCheck size={18} className="text-[var(--color-accent-ink)]" />}
          </button>
        )}
        <button role="menuitem" className={item} onClick={() => { onShare(); onClose(); }}>
          <span className="flex-1 text-text">{t(lang, "share")}</span>
          <IconShare size={18} className="text-text-soft" />
        </button>
        {onRecipes && (
          <button role="menuitem" className={item} onClick={() => { onRecipes(); onClose(); }}>
            <span className="flex-1 text-text">🍳 {t(lang, "recipes")}</span>
          </button>
        )}
        {onAccounts && (
          <button role="menuitem" className={item} onClick={() => { onAccounts(); onClose(); }}>
            <span className="flex-1 text-text">💰 {t(lang, "accounts")}</span>
          </button>
        )}
        <button role="menuitemcheckbox" aria-checked={sortByCategory} className={item} onClick={() => { onToggleSort(); onClose(); }}>
          <span className="flex-1 text-text">{t(lang, "sortByCategory")}</span>
          {sortByCategory && <IconCheck size={18} className="text-[var(--color-accent-ink)]" />}
        </button>
        {sortByCategory && (
          <button role="menuitem" className={item} onClick={() => { onAisles(); onClose(); }}>
            <span className="flex-1 text-text">{t(lang, "aisleOrder")}</span>
          </button>
        )}
        {onArchive && (
          <button role="menuitem" className={item} onClick={() => { onArchive(); onClose(); }}>
            <span className="flex-1 text-text">{t(lang, "archiveList")}</span>
          </button>
        )}
        <button role="menuitem" className={item} onClick={() => { onSettings(); onClose(); }}>
          <span className="flex-1 text-text">{t(lang, "listSettings")}</span>
        </button>
      </div>
    </div>
  );
}
