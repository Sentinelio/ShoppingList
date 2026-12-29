import { useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../data/i18n";
import Modal from "../ui/Modal";

interface Props {
  /** Name in the shop's language, and the brand: what is looked for. */
  shelfName: string;
  brand?: string | null;
  lang: string;
  className?: string;
}

/** "Ver fotos": Google Images, saying first that it leaves the app. */
export default function ProductPhotos({ shelfName, brand, lang, className = "bg-card" }: Props) {
  const [ask, setAsk] = useState(false);
  const google = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent([shelfName, brand?.trim()].filter(Boolean).join(" "))}`;
  const big = "w-full min-h-[56px] rounded-2xl text-[17px] font-bold flex items-center justify-center cursor-pointer active:brightness-90";
  return (
    <>
      <button type="button" onClick={() => setAsk(true)} aria-haspopup="dialog"
        className={`min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-[14px] border border-border-light text-[16px] font-semibold text-text cursor-pointer active:brightness-90 ${className}`}>
        🖼️ {t(lang, "seePhotos")}
      </button>
      {ask && createPortal(
        <Modal open label={t(lang, "seePhotos")} onClose={() => setAsk(false)}>
          <p className="text-[17px] text-text mb-4">{t(lang, "googleLeaving")}</p>
          <a href={google} target="_blank" rel="noopener noreferrer" onClick={() => setAsk(false)} className={big}
            style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "googleGo")}</a>
          <button type="button" onClick={() => setAsk(false)} className={`${big} mt-2 text-text-soft`}>{t(lang, "cancel")}</button>
        </Modal>, document.body)}
    </>
  );
}
