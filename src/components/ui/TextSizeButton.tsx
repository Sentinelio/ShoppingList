import { useState } from "react";
import { t } from "../../data/i18n";
import { setTextSize, TEXT_MAX, TEXT_MIN, TEXT_STEP, useTextSize } from "../../lib/textSize";
import { IconChevronRight } from "./icons";
import Modal from "./Modal";

const percent = (n: number) => `${Math.round(n * 100)}%`;

/** Opens a window with a slider and an example. The app itself only changes
 *  on "Save": nothing moves under the finger meanwhile. */
export default function TextSizeButton({ lang }: { lang: string }) {
  const now = useTextSize();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(now);
  const close = () => setOpen(false);
  const button = "flex-1 min-h-12 rounded-xl font-semibold text-base cursor-pointer";
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => { setDraft(now); setOpen(true); }}
        className="w-full min-h-[52px] px-4 rounded-xl bg-card text-text text-[15px] flex items-center gap-3 text-left cursor-pointer active:brightness-90">
        <span aria-hidden="true" className="font-bold">Aa</span>
        <span className="flex-1 min-w-0">{t(lang, "textSize")}</span>
        <span className="text-text-soft tabular-nums">{percent(now)}</span>
        <IconChevronRight size={18} className="text-text-muted" />
      </button>
      <Modal label={t(lang, "textSize")} open={open} onClose={close}>
        <h2 className="text-text font-bold text-lg mb-3">{t(lang, "textSize")}</h2>
        {/* As tall as the biggest one, so that the slider stays in its place. */}
        <div className="rounded-xl bg-bg overflow-hidden flex items-center" style={{ height: 76 * TEXT_MAX / now }} aria-hidden="true">
          <div className="w-full flex items-center gap-3 px-3" style={{ zoom: draft / now }}>
            <span className="text-[30px] leading-none">🍞</span>
            <span className="flex-1 min-w-0">
              <span className="block truncate text-[15px] font-semibold" style={{ color: "var(--color-primary-name)" }}>Chleb</span>
              <span className="block truncate text-[13px]" style={{ color: "var(--color-secondary-name)" }}>{t(lang, "textSample")}</span>
            </span>
            <span className="shrink-0 w-6 h-6 rounded-[7px] border-2 border-text-muted" />
          </div>
        </div>
        <div className="flex items-center gap-3 mt-4 text-text">
          <span aria-hidden="true" className="text-[14px] font-bold">A</span>
          <input type="range" min={TEXT_MIN} max={TEXT_MAX} step={TEXT_STEP} value={draft} onChange={e => setDraft(Number(e.target.value))}
            aria-label={t(lang, "textSize")} aria-valuetext={percent(draft)} className="flex-1 min-w-0 h-11 cursor-pointer accent-[var(--color-accent)]" />
          <span aria-hidden="true" className="text-[26px] font-bold">A</span>
        </div>
        <div className="flex items-center justify-between min-h-11 text-[15px] text-text-soft">
          <span className="tabular-nums">{percent(draft)}</span>
          {draft !== 1 && <button type="button" onClick={() => setDraft(1)} className="min-h-11 px-2 underline cursor-pointer">{t(lang, "textNormal")}</button>}
        </div>
        <div className="flex gap-3 mt-3">
          <button type="button" onClick={close} className={`${button} bg-bg text-text`}>{t(lang, "cancel")}</button>
          <button type="button" onClick={() => { setTextSize(draft); close(); }} className={button}
            style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "save")}</button>
        </div>
      </Modal>
    </>
  );
}
