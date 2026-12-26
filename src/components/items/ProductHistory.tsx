import { useMemo, useState } from "react";
import { t } from "../../data/i18n";
import { byDay, dayTitle } from "../../lib/days";
import { historyText } from "../../lib/historyText";
import type { ItemHistoryEvent } from "../../lib/pocketbase";
import { IconChevronDown } from "../ui/icons";

/** What has happened to a product, one folded block per day; the same thing
 *  several times in a day is one line. */
export default function ProductHistory({ history, failed, lang }: { history: ItemHistoryEvent[]; failed: boolean; lang: string }) {
  const [now] = useState(Date.now);
  const [open, setOpen] = useState<string | null>(null);
  const days = useMemo(() => byDay(history, h => h.created_at).map(([day, rows]) => {
    const lines = new Map<string, { icon: string; at: string; times: number }>();
    for (const h of rows) { // newest first
      const text = historyText(h, lang), line = lines.get(text);
      if (line) line.times++;
      else lines.set(text, { icon: h.icon || "📝", at: h.created_at, times: 1 });
    }
    return { day, lines: [...lines] };
  }), [history, lang]);
  const clock = new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" });

  if (!days.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-2 p-5 text-center text-[14px] text-text-muted">
        <span className="text-[32px] opacity-40" aria-hidden="true">📋</span>
        <span>{t(lang, failed ? "loadFailed" : "noHistory")}</span>
      </div>
    );
  }
  return (
    <div className="p-3 flex flex-col gap-2">
      {days.map(({ day, lines }, i) => {
        const isOpen = open === day || (open === null && i === 0);
        return (
          <section key={day} className="rounded-[14px] bg-card overflow-hidden">
            <button type="button" onClick={() => setOpen(isOpen ? "" : day)} aria-expanded={isOpen}
              className="w-full min-h-[48px] flex items-center gap-2 px-4 cursor-pointer">
              <span className="flex-1 text-left text-[15px] font-semibold text-text first-letter:uppercase">{dayTitle(day, lang, now)}</span>
              <span className="text-[13px] text-text-muted tabular-nums">{lines.length}</span>
              <IconChevronDown size={18} className={`text-text-muted transition-transform ${isOpen ? "" : "-rotate-90"}`} />
            </button>
            {isOpen && (
              <ul className="list-none m-0 p-0 divide-y divide-border border-t border-border">
                {lines.map(([text, line]) => (
                  <li key={text} className="flex items-start gap-3 px-4 py-2.5 text-[15px] leading-snug text-text">
                    <span aria-hidden="true">{line.icon}</span>
                    <span className="flex-1 min-w-0 break-words">{text}{line.times > 1 && <span className="text-text-muted"> ×{line.times}</span>}</span>
                    <span className="shrink-0 text-[13px] text-text-muted tabular-nums">{clock.format(new Date(line.at.replace(" ", "T")))}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
