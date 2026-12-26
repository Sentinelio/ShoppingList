import { useSyncExternalStore } from "react";

// How big everything is drawn, for each person on their device (Settings →
// Letter size). It enlarges the whole app, buttons included, not only text.
// Heights measured on the screen (vh) divide by --zoom to stay on it.
const KEY = "babelcart_text_size";
export const TEXT_SIZES = { normal: 1, big: 1.15, huge: 1.3 } as const;
export type TextSize = keyof typeof TEXT_SIZES;

const listeners = new Set<() => void>();

export function getTextSize(): TextSize {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "big" || saved === "huge") return saved;
  } catch { /* ignore */ }
  return "normal";
}

export function applyTextSize(size: TextSize = getTextSize()): void {
  const root = document.documentElement;
  const zoom = TEXT_SIZES[size];
  root.style.setProperty("zoom", zoom === 1 ? "" : String(zoom));
  root.style.setProperty("--zoom", String(zoom));
}

export function setTextSize(size: TextSize): void {
  try { localStorage.setItem(KEY, size); } catch { /* ignore quota */ }
  applyTextSize(size);
  listeners.forEach(fn => fn());
}

export function useTextSize(): TextSize {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, getTextSize, getTextSize);
}
