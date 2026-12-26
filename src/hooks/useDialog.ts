import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])";
// The ones open now: only the one on top answers to the keyboard.
const stack: object[] = [];

/** For whoever uses a keyboard or a screen reader: opening a dialog takes them
 *  into it, Tab stays inside, Escape closes it, and closing it takes them back
 *  to the button that opened it. The ref goes on the dialog itself. */
export function useDialog<T extends HTMLElement>(open: boolean, onClose: () => void): RefObject<T | null> {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    const box = ref.current;
    if (!open || !box) return;
    const me = {};
    stack.push(me);
    const before = document.activeElement as HTMLElement | null;
    // The dialog itself, not its first field: that would bring up the keyboard.
    if (!box.contains(before)) {
      if (!box.hasAttribute("tabindex")) box.tabIndex = -1;
      box.style.outline = "none";
      box.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (stack.at(-1) !== me) return;
      if (e.key === "Escape" && !e.defaultPrevented) { close.current(); return; }
      if (e.key !== "Tab") return;
      const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => !(x as HTMLButtonElement).disabled && x.getClientRects().length > 0);
      if (!all.length) { e.preventDefault(); return; }
      const now = document.activeElement, first = all[0], last = all[all.length - 1];
      if (!box.contains(now) || (e.shiftKey ? now === first || now === box : now === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(me), 1);
      // Unless something else has taken the focus on purpose.
      if (before?.isConnected && (!document.activeElement || document.activeElement === document.body || box.contains(document.activeElement))) before.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
