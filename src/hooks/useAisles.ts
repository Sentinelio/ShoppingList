import { useCallback, useEffect, useRef, useState } from "react";
import { pb, IS_DEMO } from "../lib/pocketbase";
import { useRefreshOnReturn } from "./useRefreshOnReturn";

// The order in which this person walks the store, in one list: category ids.
// null: the automatic one. Kept on this phone, and on the server for the
// other devices; changed without a connection, it is sent later.
interface Kept { order: string[] | null; unsent: boolean }
interface Row { id: string; categories: string[] | null }

const read = (key: string): Kept => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as Kept | null ?? { order: null, unsent: false }; } catch { return { order: null, unsent: false }; }
};

export function useAisles(listId: string, userId: string) {
  const key = `babelcart_aisles_${userId}_${listId}`;
  const [kept, setKept] = useState<Kept>(() => read(key));
  const now = useRef(kept);
  const save = useCallback((next: Kept) => {
    now.current = next;
    setKept(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* only until the app closes */ }
  }, [key]);

  const busy = useRef(false);
  const sync = useCallback(async () => {
    if (IS_DEMO || !userId || busy.current || !pb.authStore.isValid) return;
    busy.current = true;
    try {
      const rows = await pb.collection("aisles").getList<Row>(1, 1, { filter: pb.filter("list_id = {:listId} && user_id = {:userId}", { listId, userId }), requestKey: null });
      const row = rows.items[0];
      while (now.current.unsent) {
        const sending = now.current;
        const categories = sending.order ?? [];
        if (row) await pb.collection("aisles").update(row.id, { categories }, { requestKey: null });
        else if (categories.length) {
          await pb.collection("aisles").create({ list_id: listId, user_id: userId, categories }, { requestKey: null });
          if (now.current === sending) save({ ...sending, unsent: false });
          break; // changed meanwhile: it goes the next time, as an update
        }
        if (now.current === sending) { save({ ...sending, unsent: false }); return; }
      }
      if (!now.current.unsent && row) save({ order: row.categories?.length ? row.categories : null, unsent: false });
    } catch (err) { console.warn("[aisles]", err); } finally { busy.current = false; }
  }, [listId, userId, save]);

  useEffect(() => { void sync(); }, [sync]);
  useRefreshOnReturn(sync);
  // After a moment without moving anything.
  useEffect(() => {
    if (!kept.unsent) return;
    const id = setTimeout(() => void sync(), 800);
    return () => clearTimeout(id);
  }, [kept, sync]);

  const setOrder = useCallback((order: string[] | null) => save({ order, unsent: true }), [save]);
  return { order: kept.order, setOrder };
}
