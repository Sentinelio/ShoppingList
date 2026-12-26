import { useSyncExternalStore } from "react";

// How big everything is drawn, for each person on their device (Settings →
// Letter size). It enlarges the whole app, buttons included, not only text.
// Heights measured on the screen (vh) divide by --zoom to stay on it.
const KEY = "babelcart_text_size";
export const TEXT_MIN = 0.8;
export const TEXT_MAX = 1.4;
export const TEXT_STEP = 0.05;
// How it was kept when there were only three sizes.
const NAMED: Record<string, number> = { big: 1.15, huge: 1.3 };

const listeners = new Set<() => void>();

export function getTextSize(): number {
  try {
    const saved = localStorage.getItem(KEY) ?? "";
    const n = NAMED[saved] ?? Number(saved);
    if (n) return Math.min(TEXT_MAX, Math.max(TEXT_MIN, n));
  } catch { /* ignore */ }
  return 1;
}

/** A phone whose browser asks for the "desktop site" lays the page out about
 *  980 wide and shrinks it all to fit (the outer screen of a foldable keeps
 *  that setting from the big one). Drawn that much bigger, it looks right. */
function phoneFit(): number {
  const phone = navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 500;
  if (!phone) return 1;
  // iPhones keep the upright width when turned.
  const turned = window.innerWidth > window.innerHeight;
  const ratio = window.innerWidth / (turned ? Math.max(screen.width, screen.height) : screen.width);
  return ratio > 1.3 ? ratio : 1;
}

/** How much everything is enlarged. */
export const zoomNow = () => getTextSize() * phoneFit();

export function applyTextSize(): void {
  const root = document.documentElement;
  const zoom = zoomNow();
  root.style.setProperty("zoom", zoom === 1 ? "" : String(zoom));
  root.style.setProperty("--zoom", String(zoom));
  root.style.setProperty("--letters", String(getTextSize()));
}

export function setTextSize(size: number): void {
  try { localStorage.setItem(KEY, String(size)); } catch { /* ignore quota */ }
  applyTextSize();
  listeners.forEach(fn => fn());
}

// Folding, unfolding or turning the phone.
if (typeof window !== "undefined") {
  const fit = () => { applyTextSize(); listeners.forEach(fn => fn()); };
  // Twice: the window and the screen don't always change at the same moment.
  window.addEventListener("resize", () => { fit(); setTimeout(fit, 400); });
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function useTextSize(): number {
  return useSyncExternalStore(subscribe, getTextSize, getTextSize);
}

/** With big letters (or a tiny phone) a name needs the whole width. */
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, () => window.innerWidth / zoomNow() < 330, () => false);
}
