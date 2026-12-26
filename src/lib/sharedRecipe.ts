// A recipe sent from another app (Android: Share → BabelCart). It arrives in
// the address (public/manifest.json share_target) and waits here until a
// list is chosen for it.

const KEY = "babelcart_shared_recipe";

/** The https link in a message ("Look at this recipe… https://…"), or "". */
export function linkIn(text: string): string {
  const m = /https?:\/\/[^\s<>"']+/i.exec(text);
  return m ? m[0].replace(/[).,;!?]+$/, "") : "";
}

/** On starting: goes to the lists, where the link is shown and waits for a tap
 *  (anyone can write such an address); takes it out of the address, so a reload doesn't repeat it. */
export function catchShared(): void {
  const q = new URLSearchParams(window.location.search);
  if (!q.has("share_text") && !q.has("share_url") && !q.has("share_title")) return;
  const text = [q.get("share_url"), q.get("share_text"), q.get("share_title")].filter(Boolean).join("\n").slice(0, 20000);
  history.replaceState(history.state, "", window.location.pathname + "#/");
  try { if (text.trim()) sessionStorage.setItem(KEY, linkIn(text) || text); } catch { /* private mode: nothing to keep it in */ }
}

export const sharedRecipe = (): string => { try { return sessionStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export const forgetShared = (): void => { try { sessionStorage.removeItem(KEY); } catch { /* nothing kept */ } };
