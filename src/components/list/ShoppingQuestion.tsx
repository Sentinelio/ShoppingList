import Modal from "../ui/Modal";
import { t } from "../../data/i18n";

/** On entering a list shared with someone: adding things, or buying? */
export default function ShoppingQuestion({ open, lang, others, onAdd, onBuy }: {
  open: boolean;
  lang: string;
  /** Who is buying already ("Marta is shopping"), if anyone. */
  others: string;
  onAdd: () => void;
  onBuy: () => void;
}) {
  const button = "w-full min-h-[76px] px-5 py-3 rounded-2xl text-left cursor-pointer active:brightness-90";
  return (
    <Modal open={open} onClose={onAdd} label={t(lang, "doingTitle")}>
      <div className="flex flex-col gap-3">
        <h2 className="text-text font-bold text-[21px] text-center">{t(lang, "doingTitle")}</h2>
        {others && <p className="text-[15px] text-center font-semibold" style={{ color: "var(--color-accent-ink)" }}>🛒 {others}</p>}
        <button type="button" onClick={onBuy} className={button} style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
          <span className="block text-[19px] font-bold">🛒 {t(lang, "doingBuy")}</span>
          <span className="block text-[15px] mt-0.5">{t(lang, "doingBuyHint")}</span>
        </button>
        <button type="button" onClick={onAdd} className={`${button} bg-bg border border-border-light text-text`}>
          <span className="block text-[19px] font-bold">📝 {t(lang, "doingAdd")}</span>
        </button>
      </div>
    </Modal>
  );
}
