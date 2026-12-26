import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../data/i18n";
import { useBackToClose } from "../../lib/router";
import { IconClose } from "../ui/icons";

interface Props {
  src: string;
  /** Product name: title of the large view and label of the button. */
  name: string;
  lang: string;
  className?: string;
  /** The small picture. */
  children: ReactNode;
}

// A product photo that opens large in a pop-up when tapped. A tap anywhere,
// the ✕, Escape or the phone's Back close it.
export default function ZoomablePhoto({ src, name, lang, className = "", children }: Props) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <button ref={buttonRef} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        aria-label={`${t(lang, "photoView")}: ${name}`} className={`cursor-zoom-in active:opacity-70 ${className}`}>
        {children}
      </button>
      {open && createPortal(<PhotoViewer src={src} name={name} lang={lang} onClose={close} />, document.body)}
    </>
  );
}

function PhotoViewer({ src, name, lang, onClose }: { src: string; name: string; lang: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useBackToClose(true, onClose);

  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    // Capture + stop: Escape closes only the photo, not the sheet under it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); }
      else if (e.key === "Tab") e.preventDefault(); // the ✕ is the only control
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={name}
      onClick={e => { e.stopPropagation(); onClose(); }}
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 px-3 bg-black/85 cursor-zoom-out"
      style={{ paddingTop: "max(12px, env(safe-area-inset-top))", paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
      <button ref={closeRef} type="button" aria-label={t(lang, "close")}
        className="absolute right-3 w-11 h-11 rounded-full flex items-center justify-center text-white cursor-pointer"
        style={{ top: "max(12px, env(safe-area-inset-top))", background: "rgba(0,0,0,0.55)" }}>
        <IconClose size={22} />
      </button>
      {/* Fills the pop-up, also when the original is small. */}
      <img src={src} alt={name} className="w-full max-w-[1100px] h-[calc(80dvh/var(--zoom,1))] object-contain" />
      <div className="max-w-full px-2 text-center text-[17px] font-bold text-white break-words">{name}</div>
    </div>
  );
}
