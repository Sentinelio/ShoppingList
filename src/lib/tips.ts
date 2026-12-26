// Three short tips instead of a tutorial. Each is shown once, when what it
// explains is on the screen; Settings can show them again.
const KEY = "babelcart_tips";
const ORDER = ["tick", "open", "share"] as const;
export type TipId = (typeof ORDER)[number];

function seen(): string[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    return Array.isArray(raw) ? raw as string[] : null;
  } catch { return null; }
}
const save = (ids: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* shown again next time */ } };

/** People who have been using the app for a while don't need them. */
export function startTips(accountCreated: string | undefined): void {
  if (seen()) return;
  const old = !!accountCreated && Date.now() - new Date(accountCreated.replace(" ", "T")).getTime() > 3 * 86400_000;
  save(old ? [...ORDER] : []);
}

export function nextTip(ready: Partial<Record<TipId, boolean>>): TipId | null {
  const done = seen();
  // In order: the second one waits for the first.
  const next = done && ORDER.find(id => !done.includes(id));
  return next && ready[next] ? next : null;
}
export function tipSeen(id: TipId | "all"): void {
  save(id === "all" ? [...ORDER] : [...(seen() ?? []), id]);
}
export function tipsAgain(): void { save([]); }
