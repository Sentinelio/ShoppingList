import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Item } from "../../lib/pocketbase";
import { t } from "../../data/i18n";
import { useBackToClose } from "../../lib/router";
import { forgetPhotos, productPhotos, type ProductPhoto } from "../../lib/productPhotos";
import { IconBack } from "../ui/icons";

interface Props {
  item: Item;
  /** Name shown on top. */
  name: string;
  /** Name in the shop's language, for the search on Google. */
  shelfName: string;
  lang: string;
  className?: string;
}

// "Ver fotos": what the product looks like, without leaving the app. The
// photos are not links; Google is a second option that says how to return.
export default function ProductPhotos({ className = "", ...rest }: Props) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        className={`min-h-[48px] flex items-center justify-center gap-2 px-4 rounded-[14px] bg-card text-[15px] font-semibold text-text cursor-pointer active:brightness-90 ${className}`}>
        🖼️ {t(rest.lang, "seePhotos")}
      </button>
      {open && createPortal(<PhotosScreen {...rest} onClose={close} />, document.body)}
    </>
  );
}

// Opened at the end of the photos, out of sight.
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "end" });

function PhotosScreen({ item, name, shelfName, lang, onClose }: Omit<Props, "className"> & { onClose: () => void }) {
  const [photos, setPhotos] = useState<ProductPhoto[] | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [askGoogle, setAskGoogle] = useState(false);
  const backRef = useRef<HTMLButtonElement>(null);
  useBackToClose(true, onClose);

  useEffect(() => {
    let alive = true;
    productPhotos(item.translations).then(
      list => { if (alive) setPhotos(list); },
      err => { console.warn("[photos]", err); if (alive) setPhotos("failed"); },
    );
    return () => { alive = false; };
  }, [item.translations, attempt]);

  useEffect(() => {
    backRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const list = Array.isArray(photos) ? photos : [];
  const drop = (url: string) => {
    // All of them: it's the connection, not that there are none.
    if (list.every(x => x.url === url)) forgetPhotos(item.translations);
    setPhotos(prev => {
      if (!Array.isArray(prev)) return prev;
      const rest = prev.filter(x => x.url !== url);
      return rest.length ? rest : "failed";
    });
  };
  const message = photos === null ? "photosSearching" : photos === "failed" ? "photosFailed" : list.length ? null : "photosNone";
  const google = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(shelfName + (item.brand ? " " + item.brand : ""))}`;
  const big = "w-full min-h-[56px] rounded-2xl text-[17px] font-bold flex items-center justify-center gap-2 cursor-pointer active:brightness-90";

  return (
    <div role="dialog" aria-modal="true" aria-label={`${t(lang, "seePhotos")}: ${name}`} className="fixed inset-0 z-[60] bg-bg flex flex-col"
      style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <h2 className="shrink-0 px-4 py-3 text-[20px] font-bold text-text truncate">{name}</h2>
      <div className="flex-1 overflow-y-auto px-3 pb-4 flex flex-col gap-3">
        {message && (
          <p role="status" className={`text-center text-[17px] text-text-soft py-16 px-6 ${photos === null ? "animate-pulse" : ""}`}>{t(lang, message)}</p>
        )}
        {photos === "failed" && (
          <button type="button" onClick={() => { setPhotos(null); setAttempt(a => a + 1); }} className={`shrink-0 ${big} bg-card text-text`}>{t(lang, "retry")}</button>
        )}
        {list.map(p => (
          <figure key={p.url} className="shrink-0 rounded-2xl bg-card overflow-hidden">
            <img src={p.url} alt={name} loading="lazy" referrerPolicy="no-referrer" className="w-full min-h-[160px] max-h-[calc(70dvh/var(--zoom,1))] object-contain"
              onError={() => drop(p.url)} />
            <figcaption className="px-3 py-1.5 text-[13px] text-text-muted truncate">{p.credit}</figcaption>
          </figure>
        ))}
        {photos !== null && (askGoogle ? (
          <div ref={intoView} className="shrink-0 rounded-2xl bg-card p-4 flex flex-col gap-3">
            <p className="text-[16px] text-text">{t(lang, "googleLeaving")}</p>
            <a href={google} target="_blank" rel="noopener noreferrer" onClick={() => setAskGoogle(false)}
              className={`${big} border border-border-light text-text`}>{t(lang, "googleGo")}</a>
            <button type="button" onClick={() => setAskGoogle(false)} className={`${big} text-text-soft`}>{t(lang, "cancel")}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setAskGoogle(true)} className="shrink-0 min-h-[48px] text-[15px] font-semibold text-text-soft underline cursor-pointer">
            {t(lang, "googleImages")}
          </button>
        ))}
      </div>
      <div className="shrink-0 px-3 pt-2 bg-bg border-t border-border" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <button ref={backRef} type="button" onClick={onClose} className={big}
          style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
          <IconBack size={22} /> {t(lang, "back")}
        </button>
      </div>
    </div>
  );
}
