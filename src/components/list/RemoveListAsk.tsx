import { useEffect, useState } from "react";
import { t } from "../../data/i18n";
import { asked, tooSoon } from "../../lib/doubleTap";
import { callRoute, IS_DEMO } from "../../lib/pocketbase";

interface Props {
  listId: string;
  name: string;
  /** People in the list, me included. */
  people: number;
  /** Owners delete it for everyone; the others only leave it. */
  isOwner: boolean;
  lang: string;
  onNo: () => void;
  onYes: () => void;
}

// "Delete «Casa»?", saying who else loses it. It can open right under the
// finger: a double tap must not answer it.
export default function RemoveListAsk({ listId, name, people, isOwner, lang, onNo, onYes }: Props) {
  useEffect(asked, []);
  // Money still owed between them.
  const [owed, setOwed] = useState(false);
  useEffect(() => {
    if (IS_DEMO) return;
    let alive = true;
    callRoute<{ open: boolean }>("accounts/open", { list_id: listId }).then(r => { if (alive) setOwed(r.open); }).catch(err => console.warn("[accounts]", err));
    return () => { alive = false; };
  }, [listId]);
  const button = "w-full min-h-12 rounded-xl font-semibold text-base cursor-pointer";
  return (
    <div role="alertdialog" aria-label={t(lang, isOwner ? "deleteList" : "leaveList")}>
      <h2 className="text-text font-bold text-lg mb-2 [overflow-wrap:anywhere]">{t(lang, isOwner ? "deleteListAsk" : "leaveListAsk").replace("{name}", name)}</h2>
      <p className="text-text-soft text-[16px] mb-5">
        {!isOwner ? t(lang, "leaveListHint") : people > 1 ? t(lang, "deleteForAll").replace("{n}", String(people)) : t(lang, "deleteForGood")}
      </p>
      {owed && <p role="alert" className="mb-4 px-3 py-2.5 rounded-xl text-[16px] font-semibold" style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>{t(lang, isOwner ? "openDelete" : "openLeave")}</p>}
      <button type="button" onClick={() => { if (!tooSoon()) onYes(); }} className={button} style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
        {t(lang, isOwner ? "deleteList" : "leaveList")}
      </button>
      <button type="button" onClick={() => { if (!tooSoon()) onNo(); }} className={`${button} mt-3`} style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "no")}</button>
    </div>
  );
}
