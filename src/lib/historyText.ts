import { t, type TranslationKey } from "../data/i18n";
import type { ItemHistoryEvent } from "./pocketbase";

// History rows are stored with a Spanish sentence (older apps show it as it
// is). Here the sentence is rebuilt in the reader's language from the type of
// event, taking only the values (quantities, names) from the stored one.
export function historyText(h: Pick<ItemHistoryEvent, "event_type" | "description" | "by_user_name">, lang: string): string {
  const who = h.by_user_name || t(lang, "someone");
  const d = h.description || "";
  const say = (key: TranslationKey, values: Record<string, string> = {}) =>
    [["name", who], ...Object.entries(values)].reduce((s, [k, v]) => s.split(`{${k}}`).join(v), t(lang, key) as string);
  switch (h.event_type) {
    case "created": return say("histCreated");
    case "purchased": return say("histBought");
    case "unpurchased": return say("histUnbought");
    case "unavailable": return `${who} ${t(lang, "markedUnavailable")}`;
    case "available": return `${who} ${t(lang, "unmarkedUnavailable")}`;
    case "note_changed": return say(/ eliminó la nota$/.test(d) ? "histNoteRemoved" : "histNote");
    case "important": return say(/ desmarcó importante$/.test(d) ? "histNotImportant" : "histImportant");
    case "photo": return say(/ quitó foto$/.test(d) ? "histPhotoRemoved" : "histPhoto");
    case "qty_changed": {
      const m = d.match(/ cambió cantidad: (.*)$/);
      return m ? say("histQty", { change: m[1] }) : d;
    }
    case "unit_changed": {
      const m = d.match(/ cambió unidad a (.*)$/);
      return m ? say("histUnit", { unit: m[1] }) : d;
    }
    case "name_changed": {
      const m = d.match(/ renombró (".*" → ".*")$/);
      return m ? say("histRenamed", { change: m[1] }) : d;
    }
    default: return d;
  }
}
