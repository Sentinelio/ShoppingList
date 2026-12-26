import { useCallback, useEffect, useRef, useState } from "react";
import { IS_DEMO, subscribe, type ItemPrice, type ItemComment, type ItemHistoryEvent } from "../lib/pocketbase";
import { getItemPrices, getItemComments, getItemHistory, scopeFilter, type ProductScope } from "../lib/itemData";
import { useRefreshOnReturn } from "./useRefreshOnReturn";

export interface Rows<T> {
  rows: T[];
  /** Couldn't be read: "there are none" would be a lie. */
  failed: boolean;
}

// Loads the rows of one product in its list (every time it was added, see
// ProductScope) and reloads them on any realtime change there and when the
// connection comes back. The subscription is closed on unmount.
function useRows<T>(collection: string, get: (scope: ProductScope) => Promise<T[]>, itemId?: string, listId?: string, productKey?: string): Rows<T> {
  const key = itemId ? JSON.stringify([itemId, listId, productKey]) : "";
  const wanted = useRef(key);
  const [found, setFound] = useState<Rows<T> & { key: string }>({ key: "", rows: [], failed: false });

  const load = useCallback(async () => {
    if (!itemId) return;
    try {
      const rows = await get({ itemId, listId, productKey });
      setFound(now => (wanted.current === key ? { key, rows, failed: false } : now));
    } catch (err) {
      console.warn(`[${collection}]`, err);
      // What was already on screen stays.
      setFound(now => (wanted.current !== key ? now : { key, rows: now.key === key ? now.rows : [], failed: true }));
    }
  }, [collection, get, itemId, listId, productKey, key]);

  useEffect(() => {
    wanted.current = key;
    if (!itemId) return;
    void load();
    const stop = IS_DEMO ? undefined : subscribe<T>(collection, scopeFilter({ itemId, listId, productKey }), () => void load());
    return () => { wanted.current = ""; stop?.(); };
  }, [load, collection, itemId, listId, productKey, key]);
  useRefreshOnReturn(load);

  return found.key === key ? found : (NONE as Rows<T>);
}
const NONE: Rows<never> = { rows: [], failed: false };

export const useItemPrices = (itemId?: string, listId?: string, productKey?: string) =>
  useRows<ItemPrice>("item_prices", getItemPrices, itemId, listId, productKey);
export const useItemComments = (itemId?: string, listId?: string, productKey?: string) =>
  useRows<ItemComment>("item_comments", getItemComments, itemId, listId, productKey);
export const useItemHistory = (itemId?: string, listId?: string, productKey?: string) =>
  useRows<ItemHistoryEvent>("item_history", getItemHistory, itemId, listId, productKey);
