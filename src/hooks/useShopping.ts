import { useCallback, useEffect, useRef, useState } from "react";
import { ClientResponseError } from "pocketbase";
import { pb, IS_DEMO, subscribe } from "../lib/pocketbase";
import { useRefreshOnReturn } from "./useRefreshOnReturn";

/** Someone who is buying right now in a list (gone when they finish). */
export interface Shopping {
  id: string;
  list_id: string;
  user_id: string;
  started_at: string;
  until: string;
  /** They have seen what the others added up to then. */
  seen_at: string;
}

const HOURS_3 = 3 * 3600_000;

/** Who is buying now: in one list, or (without it) in all of mine. */
export function useShoppers(listId?: string) {
  const [rows, setRows] = useState<Shopping[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    if (IS_DEMO || !pb.authStore.isValid) return;
    try {
      setRows(await pb.collection("shopping").getFullList<Shopping>(listId ? { filter: pb.filter("list_id = {:listId}", { listId }) } : {}));
      setLoaded(true);
    } catch (err) { console.warn("[shopping]", err); }
  }, [listId]);
  useEffect(() => {
    if (IS_DEMO) return;
    void reload();
    return subscribe<Shopping>("shopping", listId ? pb.filter("list_id = {:listId}", { listId }) : "", (action, row) =>
      setRows(prev => (action === "delete" ? prev.filter(r => r.id !== row.id) : [...prev.filter(r => r.id !== row.id), row])));
  }, [listId, reload]);
  useRefreshOnReturn(reload);
  return { rows, setRows, loaded };
}

// This phone's side of it: it goes on without a connection, and the server
// is told when there is one. `id`: its row there, once it has one.
interface Local { until: number; id: string | null }

function read<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
}
function write(key: string, value: unknown) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* only until the app closes */ }
}

/** "I'm buying", in one list. */
export function useShopping(listId: string, userId: string) {
  const { rows, setRows, loaded } = useShoppers(listId);
  const key = `babelcart_shopping_${userId}_${listId}`, endKey = `${key}_end`;
  const [local, setLocalState] = useState<Local | null>(() => {
    const l = read<Local>(key);
    return l && l.until > Date.now() ? l : null;
  });
  // Finished here, and the server doesn't know yet: the row to delete.
  const [ending, setEndingState] = useState<string | null>(() => read<string>(endKey));
  const wanted = useRef(!!local);
  const setLocal = useCallback((l: Local | null) => { wanted.current = !!l; write(key, l); setLocalState(l); }, [key]);
  const setEnding = useCallback((id: string | null) => { write(endKey, id); setEndingState(id); }, [endKey]);

  const mine = rows.find(r => r.user_id === userId && r.id !== ending) ?? null;
  const on = loaded ? !!mine || (!!local && !local.id) : !!local;
  // One thing at a time; `turn` looks again at what changed meanwhile.
  const busy = useRef(false);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!loaded || busy.current || !userId) return;
    const gone = (err: unknown) => err instanceof ClientResponseError && err.status === 404;
    const run = async (): Promise<boolean> => {
      if (ending) {
        try { await pb.collection("shopping").delete(ending); } catch (err) { if (!gone(err)) throw err; }
        setRows(prev => prev.filter(r => r.id !== ending));
        setEndingState(now => { if (now !== ending) return now; write(endKey, null); return null; });
      } else if (mine) {
        // Also started on another device.
        if (local?.id === mine.id) return false;
        setLocal({ until: Date.now() + HOURS_3, id: mine.id });
      } else if (local?.id) {
        setLocal(null); // finished on another device, or too long ago
      } else if (local) {
        const row = await pb.collection("shopping").create<Shopping>({ list_id: listId, user_id: userId });
        setRows(prev => [...prev.filter(r => r.id !== row.id), row]);
        if (wanted.current) setLocal({ until: local.until, id: row.id });
        else setEnding(row.id); // finished while it was being sent
      } else return false;
      return true;
    };
    busy.current = true;
    // (A failed one is tried again when the connection comes back: the rows
    // are read again.)
    run().then(did => { busy.current = false; if (did) setTurn(n => n + 1); }, err => { busy.current = false; console.warn("[shopping]", err); });
  }, [loaded, rows, local, ending, mine, listId, userId, endKey, turn, setRows, setLocal, setEnding]);

  const start = useCallback(() => {
    setEnding(null);
    setLocal({ until: Date.now() + HOURS_3, id: null });
  }, [setEnding, setLocal]);
  const finish = useCallback(() => {
    setLocal(null);
    if (mine) setEnding(mine.id);
  }, [mine, setLocal, setEnding]);

  const send = useCallback(async (row: Shopping, seenAt: string) => {
    setRows(prev => prev.map(r => (r.id === row.id ? { ...r, seen_at: seenAt } : r)));
    try {
      const saved = await pb.collection("shopping").update<Shopping>(row.id, { seen_at: seenAt });
      setRows(prev => prev.map(r => (r.id === saved.id ? saved : r)));
    } catch (err) { console.warn("[shopping]", err); }
  }, [setRows]);
  /** I have seen what was added up to then. */
  const seen = useCallback((at: string) => { if (mine && at > mine.seen_at) void send(mine, at); }, [mine, send]);
  /** Still at it (something was ticked): 3 more hours, told now and then. */
  const alive = useCallback(() => {
    if (mine && new Date(mine.until).getTime() - Date.now() < HOURS_3 - 1800_000) void send(mine, mine.seen_at);
  }, [mine, send]);

  return { on, mine, others: rows.filter(r => r.user_id !== userId), loaded, start, finish, seen, alive };
}
