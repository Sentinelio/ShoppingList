// Keeps admin-edited data fresh in every open app:
//   · app_config (themes, enabled languages, UI translations,
//     custom store types/categories) → realtime + re-read when the tab
//     comes back. Changes bump `configVersion`, which re-renders the app.
//   · dictionary → realtime: the suggestion cache is dropped and reloaded.
//   · store_phrases → realtime: the phrase list is refetched.
// See pocketbase/README.md, "Configuración editada desde el admin".

import { IS_DEMO, subscribe } from "./pocketbase";
import { applyConfigRow, loadRemoteConfig } from "./appConfigStore";
import { reloadThemes } from "./themeStore";
import { dictionaryRowsChanged, refreshDictionaryIfStale } from "./dictSuggest";
import type { DictionaryRow } from "./suggestRank";
import { refreshStorePhrases } from "./storePhrasesStore";

let version = 0;
const listeners = new Set<() => void>();

export function getConfigVersion(): number {
  return version;
}

export function subscribeConfigVersion(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function configChanged() {
  reloadThemes();
  version++;
  listeners.forEach(fn => fn());
}

let dictTimer: ReturnType<typeof setTimeout> | null = null;
let dictChanges: Parameters<typeof dictionaryRowsChanged>[0] = new Map();
function dictionaryChanged(id: string, row: Parameters<typeof dictChanges.set>[1]) {
  // A seed run sends dozens of events: all together once they calm down.
  dictChanges.set(id, row);
  if (dictTimer) clearTimeout(dictTimer);
  dictTimer = setTimeout(() => { dictTimer = null; const all = dictChanges; dictChanges = new Map(); dictionaryRowsChanged(all); }, 3000);
}

let started = false;

/** Call once after the first render. */
export function startLiveConfig(): void {
  if (started || IS_DEMO) return;
  started = true;

  subscribe<{ key: string; value: unknown }>("app_config", "", (action, rec) => {
    if (action !== "delete" && applyConfigRow(rec.key, rec.value)) configChanged();
  });
  subscribe<DictionaryRow & { id: string }>("dictionary", "", (action, rec) => dictionaryChanged(rec.id, action === "delete" ? null : rec));
  subscribe("store_phrases", "", () => { void refreshStorePhrases(); });

  // Realtime can miss events while the phone sleeps: re-read on return.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    loadRemoteConfig().then(changed => { if (changed) configChanged(); });
    void refreshStorePhrases();
    // The catalog is big (~600 KB): only when the device copy is old.
    refreshDictionaryIfStale();
  });
}
