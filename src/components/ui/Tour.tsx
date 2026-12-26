import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t, type TranslationKey } from "../../data/i18n";
import { useDialog } from "../../hooks/useDialog";
import { visible } from "../../lib/onScreen";
import { nextStep, stepSeen, type StepId } from "../../lib/tour";

const TEXT: Record<StepId, TranslationKey> = {
  start: "tourStart", add: "tourAdd", tick: "tourTick", open: "tourOpen", store: "tourStore", menu: "tourMenu",
};
interface Hole { left: number; top: number; width: number; height: number; screenW: number; screenH: number; round: string }
const PAD = 5, GAP = 14, EDGE = 12;

/** The tutorial: everything dark but one button (marked data-tour), outlined,
 *  with a box pointing at it that says what it is for. Touching the button
 *  works and goes on to the next step. */
export default function Tour({ ready, lang, text }: { ready: Partial<Record<StepId, boolean>>; lang: string; text?: Partial<Record<StepId, TranslationKey>> }) {
  const [, again] = useState(0);
  const step = nextStep(ready);
  if (!step) return null;
  return <Step key={step} id={step} lang={lang} text={text?.[step] ?? TEXT[step]} onDone={all => { stepSeen(all ? "all" : step); again(n => n + 1); }} />;
}

function Step({ id, lang, text, onDone }: { id: StepId; lang: string; text: TranslationKey; onDone: (all?: boolean) => void }) {
  const [hole, setHole] = useState<Hole | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const box = useDialog<HTMLDivElement>(!!hole, () => onDone(true));

  // Follows the button: the list moves, the phone is turned or unfolded.
  useEffect(() => {
    visible(`[data-tour="${id}"]`)?.scrollIntoView({ block: "nearest" });
    const look = () => {
      const probe = layer.current;
      const el = visible(`[data-tour="${id}"]`);
      // Not over an open window.
      const busy = [...document.querySelectorAll("[aria-modal=true],[role=menu]")].some(x => x !== box.current);
      if (!probe || !el || busy) { setHole(null); return; }
      // With bigger letters the page is zoomed: measured in its own units.
      const k = probe.getBoundingClientRect().width / 100 || 1, r = el.getBoundingClientRect();
      const next: Hole = {
        left: r.left / k - PAD, top: r.top / k - PAD, width: r.width / k + 2 * PAD, height: r.height / k + 2 * PAD,
        screenW: window.innerWidth / k, screenH: window.innerHeight / k, round: `calc(${getComputedStyle(el).borderTopLeftRadius} + ${PAD}px)`,
      };
      setHole(now => (now && JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    look();
    const timer = setInterval(look, 150);
    window.addEventListener("resize", look);
    return () => { clearInterval(timer); window.removeEventListener("resize", look); };
  }, [id, box]);

  const below = !!hole && hole.top + hole.height / 2 < hole.screenH / 2;
  const width = hole ? Math.min(340, hole.screenW - 2 * EDGE) : 0;
  const middle = hole ? hole.left + hole.width / 2 : 0;
  const left = hole ? Math.min(Math.max(EDGE, middle - width / 2), hole.screenW - EDGE - width) : 0;
  return createPortal(
    <>
      <div ref={layer} aria-hidden="true" className="fixed left-0 top-0 h-0 pointer-events-none" style={{ width: 100 }} />
      {hole && (
        <div ref={box} role="dialog" aria-modal="true" aria-labelledby="tour-text" className="fixed inset-0 z-[55] overflow-hidden">
          <button type="button" aria-label={t(lang, "tourTry")} tabIndex={-1}
            onClick={() => { const el = visible(`[data-tour="${id}"]`); onDone(); el?.click(); }}
            className="tour-ring absolute cursor-pointer"
            style={{ left: hole.left, top: hole.top, width: hole.width, height: hole.height, borderRadius: hole.round, border: "3px solid var(--color-accent)", boxShadow: "0 0 0 9999px rgba(0,0,0,.66)" }} />
          <div className="absolute rounded-2xl bg-card border border-border-light p-4 shadow-2xl"
            style={{ left, width, ...(below ? { top: hole.top + hole.height + GAP } : { bottom: hole.screenH - hole.top + GAP }) }}>
            <span aria-hidden="true" className="absolute w-4 h-4 bg-card rotate-45"
              style={{ left: Math.min(Math.max(16, middle - left - 8), width - 32), ...(below ? { top: -8 } : { bottom: -8 }) }} />
            <p id="tour-text" className="relative text-[17px] leading-snug font-semibold text-text">{t(lang, text)}</p>
            <div className="flex flex-wrap justify-between gap-2 mt-3">
              <button type="button" onClick={() => onDone(true)} className="min-h-[44px] px-2 rounded-lg text-[14px] text-text-soft cursor-pointer">{t(lang, "tourSkip")}</button>
              <button type="button" onClick={() => onDone()} className="ml-auto min-h-[44px] px-5 rounded-lg text-[15px] font-bold cursor-pointer"
                style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, id === "menu" ? "tourOk" : "next")}</button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
