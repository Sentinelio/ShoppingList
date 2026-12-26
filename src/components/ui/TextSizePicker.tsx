import { t } from "../../data/i18n";
import { setTextSize, TEXT_SIZES, useTextSize, type TextSize } from "../../lib/textSize";

const SIZES: [TextSize, "textNormal" | "textBig" | "textHuge", number][] = [["normal", "textNormal", 15], ["big", "textBig", 18], ["huge", "textHuge", 21]];

/** Three buttons, each written as big as it makes the app. */
export default function TextSizePicker({ lang, labelledBy }: { lang: string; labelledBy: string }) {
  const now = useTextSize();
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="flex gap-1.5">
      {SIZES.map(([id, key, px]) => (
        <button key={id} type="button" role="radio" aria-checked={now === id} onClick={() => setTextSize(id)}
          className={`flex-1 min-w-0 min-h-[56px] rounded-xl font-semibold leading-tight cursor-pointer ${now === id ? "" : "bg-card text-text"}`}
          style={{ fontSize: px / TEXT_SIZES[now], ...(now === id ? { background: "var(--color-accent)", color: "var(--color-on-accent)" } : {}) }}>
          {t(lang, key)}
        </button>
      ))}
    </div>
  );
}
