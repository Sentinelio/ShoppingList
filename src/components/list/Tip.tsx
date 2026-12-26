import { useState } from "react";
import { t, type TranslationKey } from "../../data/i18n";
import { nextTip, tipSeen, type TipId } from "../../lib/tips";

const TEXT: Record<TipId, { key: TranslationKey; icon: string }> = {
  tick: { key: "tipTick", icon: "☑️" },
  open: { key: "tipOpen", icon: "👆" },
  share: { key: "tipShare", icon: "👥" },
};

/** One short tip at a time, for people new to the app (lib/tips.ts). */
export default function Tip({ ready, lang, onShare }: { ready: Partial<Record<TipId, boolean>>; lang: string; onShare: () => void }) {
  const [, again] = useState(0);
  const tip = nextTip(ready);
  if (!tip) return null;
  const done = (all = false) => { tipSeen(all ? "all" : tip); again(n => n + 1); };
  return (
    <section role="status" className="shrink-0 mx-3 mb-2 p-3 rounded-xl bg-card border border-border-light">
      <p className="text-[16px] font-semibold text-text"><span aria-hidden="true">{TEXT[tip].icon} </span>{t(lang, TEXT[tip].key)}</p>
      <div className="flex flex-wrap justify-end gap-2 mt-2">
        <button type="button" onClick={() => done(true)} className="min-h-[44px] px-3 rounded-lg text-[14px] text-text-soft cursor-pointer">{t(lang, "tipNoMore")}</button>
        {tip === "share" && (
          <button type="button" onClick={() => { done(); onShare(); }} className="min-h-[44px] px-4 rounded-lg text-[15px] font-bold cursor-pointer"
            style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>{t(lang, "share")}</button>
        )}
        <button type="button" onClick={() => done()} className="min-h-[44px] px-4 rounded-lg text-[15px] font-bold cursor-pointer"
          style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "tipOk")}</button>
      </div>
    </section>
  );
}
