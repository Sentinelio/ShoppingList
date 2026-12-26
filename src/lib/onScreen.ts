/** The first element matching `selector` that can be seen now. */
export function visible(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && r.bottom > 0 && r.top < window.innerHeight && getComputedStyle(el).visibility !== "hidden") return el;
  }
  return null;
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function flash(el: HTMLElement) {
  const lit = { background: "var(--color-accent)", color: "var(--color-on-accent)" };
  el.animate([{}, calm() ? lit : { ...lit, transform: "scale(1.1)" }, {}], { duration: 600, easing: "ease-out" });
}

/** The product just ticked goes to the "Bought" tab, which lights up (where
 *  there are no tabs, the List button does). */
export function flyToBought(itemId: string): void {
  const to = visible('[data-fly="bought"]') ?? visible('[data-fly="list"]');
  if (!to) return;
  const row = visible(`[data-item="${CSS.escape(itemId)}"]`);
  if (!row || calm()) { flash(to); return; }
  const from = row.getBoundingClientRect(), end = to.getBoundingClientRect();
  const ghost = row.cloneNode(true) as HTMLElement;
  for (const el of [ghost, ...ghost.querySelectorAll<HTMLElement>("*")]) for (const a of ["data-item", "data-tour", "role", "id"]) el.removeAttribute(a);
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "fixed", left: "0px", top: "0px", width: "100px", zIndex: "55", pointerEvents: "none",
    background: "var(--color-card)", borderRadius: "14px", boxShadow: "0 6px 20px rgba(0,0,0,.3)", transformOrigin: "0 0",
  });
  document.body.appendChild(ghost);
  // With bigger letters the page is zoomed: how many screen pixels one is.
  const k = ghost.getBoundingClientRect().width / 100 || 1;
  Object.assign(ghost.style, { left: `${from.left / k}px`, top: `${from.top / k}px`, width: `${from.width / k}px`, height: `${from.height / k}px` });
  const small = Math.min(1, end.width / from.width);
  const x = (end.left - from.left) / k, y = (end.top + end.height / 2 - from.top - from.height * small / 2) / k;
  const flight = ghost.animate(
    [{ transform: "none", opacity: 1 }, { transform: `translate(${x}px, ${y}px) scale(${small})`, opacity: 0.35 }],
    { duration: 550, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" },
  );
  const land = () => { if (ghost.isConnected) { ghost.remove(); if (to.isConnected) flash(to); } };
  flight.onfinish = land;
  // The page went out of sight half way: nothing is left over it.
  setTimeout(land, 1500);
}
