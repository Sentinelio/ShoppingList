// The tutorial: one step at a time, on top of the button it explains
// (components/ui/Tour.tsx). Each is shown once; Settings starts it again.
const KEY = "babelcart_tour";
const ORDER = ["start", "add", "tick", "open", "store", "menu"] as const;
export type StepId = (typeof ORDER)[number];

function seen(): string[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    return Array.isArray(raw) ? raw as string[] : null;
  } catch { return null; }
}
const save = (ids: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* shown again next time */ } };

/** People who have been using the app for a while don't need it. */
export function startTour(accountCreated: string | undefined): void {
  if (seen()) return;
  const old = !!accountCreated && Date.now() - new Date(accountCreated.replace(" ", "T")).getTime() > 3 * 86400_000;
  save(old ? [...ORDER] : []);
}

/** The first step not seen yet whose button is on the screen. */
export function nextStep(ready: Partial<Record<StepId, boolean>>): StepId | null {
  const done = seen();
  return (done && ORDER.find(id => !done.includes(id) && ready[id])) ?? null;
}
export function stepSeen(id: StepId | "all"): void {
  save(id === "all" ? [...ORDER] : [...(seen() ?? []), id]);
}
export function tourAgain(): void { save([]); }
