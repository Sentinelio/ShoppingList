import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { Item } from "../lib/pocketbase";

interface Pending {
  /** What the server has, as far as we know. */
  base: Item;
  keys: Set<string>;
  count: number;
  failed: boolean;
  last: Promise<unknown>;
}

// Changes to a list's products, shown at once and sent in the background.
// The ones to the same product go one after another, so a tick and an untick
// can't overtake each other. When the server doesn't take one, the product
// goes back to what the server has (not to an earlier unsaved tap), and the
// list is read again only once nothing is on its way: reading it earlier
// would hide the taps still being saved.
export function useSavedChanges(items: Item[], setItems: Dispatch<SetStateAction<Item[]>>, refresh: () => unknown, onFailed: () => void) {
  const itemsRef = useRef(items);
  useEffect(() => { itemsRef.current = items; }, [items]);
  const pending = useRef(new Map<string, Pending>());
  const sending = useRef(0);
  const mustRefresh = useRef(false);

  const send = useCallback(async (request: () => Promise<unknown>): Promise<boolean> => {
    sending.current++;
    try {
      await request();
      return true;
    } catch (err) {
      console.error("[list] change not saved", err);
      mustRefresh.current = true;
      onFailed();
      return false;
    } finally {
      sending.current--;
      if (!sending.current && mustRefresh.current) {
        mustRefresh.current = false;
        // Also finds out that the list is gone, or the product deleted.
        setTimeout(() => { if (sending.current) mustRefresh.current = true; else void refresh(); }, 0);
      }
    }
  }, [refresh, onFailed]);

  const change = useCallback(async (id: string, changes: Partial<Item>, request: () => Promise<unknown>): Promise<boolean> => {
    let p = pending.current.get(id);
    if (!p) {
      const base = itemsRef.current.find(i => i.id === id);
      if (!base) return false;
      p = { base, keys: new Set(), count: 0, failed: false, last: Promise.resolve() };
      pending.current.set(id, p);
    }
    const mine = p;
    mine.count++;
    for (const k of Object.keys(changes)) mine.keys.add(k);
    setItems(prev => prev.map(i => (i.id === id ? { ...i, ...changes } : i)));
    const done = send(() => mine.last.then(request));
    mine.last = done;
    const ok = await done;
    if (ok) mine.base = { ...mine.base, ...changes };
    else mine.failed = true;
    if (--mine.count === 0) {
      pending.current.delete(id);
      if (mine.failed) {
        const back = Object.fromEntries([...mine.keys].map(k => [k, mine.base[k as keyof Item]]));
        setItems(prev => prev.map(i => (i.id === id ? { ...i, ...back } : i)));
      }
    }
    return ok;
  }, [send, setItems]);

  return { change, send };
}
