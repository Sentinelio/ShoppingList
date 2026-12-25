import { useEffect, useState } from "react";
import { t } from "../../data/i18n";

const RETRY_MS = 20_000;
const CHECKING_TRIES = 6; // about two minutes; from there on it is something else

// A product's own photo. One that was just added may still be waiting for the
// server's check (it isn't served until then): say so and try again, instead
// of leaving a hole.
export default function ItemPhoto({ src, lang, className }: { src: string; lang: string; className: string }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ours = src.includes("/api/files/");
  useEffect(() => {
    if (!failed || !ours) return;
    const id = setTimeout(() => { setFailed(false); setAttempt(n => n + 1); }, attempt < CHECKING_TRIES ? RETRY_MS : 3 * RETRY_MS);
    return () => clearTimeout(id);
  }, [failed, ours, attempt]);

  if (failed) {
    return ours ? (
      <span role="status" className="block px-4 py-6 rounded-[10px] bg-card text-center text-[14px] text-text-soft">
        {attempt < CHECKING_TRIES && navigator.onLine ? `⏳ ${t(lang, "photoChecking")}` : t(lang, "photoMissing")}
      </span>
    ) : null;
  }
  // The number only makes the browser ask again.
  return <img src={attempt ? `${src}?r=${attempt}` : src} onError={() => setFailed(true)} alt="" className={className} />;
}
