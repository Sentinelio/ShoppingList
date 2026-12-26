import { useState } from "react";
import { t } from "../../data/i18n";
import type { Person } from "../../lib/accounts";
import { IconCheck } from "../ui/icons";
import Sheet from "../ui/Sheet";

function Box({ on }: { on: boolean }) {
  return (
    <span className="shrink-0 w-6 h-6 rounded-[7px] flex items-center justify-center" aria-hidden="true"
      style={{ border: on ? "none" : "2px solid var(--color-text-muted)", background: on ? "var(--color-accent)" : "transparent", color: "var(--color-on-accent)" }}>
      {on && <IconCheck size={16} strokeWidth={3} />}
    </span>
  );
}

/** Ticks people of the list. With `everyone`, nobody ticked is for all. */
export default function WhoSheet({ title, people, me, value, everyone = false, single = false, lang, onSave, onClose }: {
  title: string;
  people: Person[];
  me: string;
  value: string[];
  everyone?: boolean;
  /** Only one: a tap chooses. */
  single?: boolean;
  lang: string;
  onSave: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState(value.filter(id => people.some(p => p.id === id)));
  const sorted = [...people].sort((a, b) => Number(b.id === me) - Number(a.id === me));
  const row = "w-full min-h-[54px] flex items-center gap-3 px-4 py-2 text-left cursor-pointer";
  const tap = (id: string) => {
    if (single) { onSave([id]); return; }
    setPicked(v => (v.includes(id) ? v.filter(x => x !== id) : [...v, id]));
  };
  return (
    <Sheet open onClose={onClose} title={title} closeLabel={t(lang, "close")}>
      <div className="rounded-[14px] bg-bg divide-y divide-border overflow-hidden" role="group" aria-label={title}>
        {everyone && (
          <button type="button" role="checkbox" aria-checked={!picked.length} onClick={() => setPicked([])} className={row}>
            <Box on={!picked.length} />
            <span className="flex-1 text-[16px] font-bold text-text">{t(lang, "forAll")}
              <span className="block text-[14px] font-normal text-text-soft">{t(lang, "forAllHint")}</span>
            </span>
          </button>
        )}
        {sorted.map(p => (
          <button key={p.id} type="button" role={single ? "radio" : "checkbox"} aria-checked={picked.includes(p.id)} onClick={() => tap(p.id)} className={row}>
            <Box on={picked.includes(p.id)} />
            <span className="flex-1 min-w-0 text-[16px] text-text break-words">{p.id === me ? (everyone ? t(lang, "forMe") : t(lang, "you")) : p.name}</span>
          </button>
        ))}
      </div>
      {!single && (
        <button type="button" disabled={!everyone && !picked.length} onClick={() => onSave(picked)}
          className="w-full min-h-[52px] mt-3 mb-1 rounded-[14px] text-[17px] font-bold cursor-pointer disabled:opacity-50"
          style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "save")}</button>
      )}
    </Sheet>
  );
}
