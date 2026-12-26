import { useState } from "react";
import { localAmount, t } from "../../data/i18n";
import { parseAmount } from "../../lib/qtyParser";

// Quantities people pick most, per unit (shown in the ▾ menu).
const COMMON_QTYS: Record<string, string[]> = {
  "": ["1", "2", "3", "4", "5", "6", "8", "10", "12"],
  kg: ["0.5", "1", "1.5", "2", "3"],
  L: ["0.5", "1", "1.5", "2", "3"],
  ml: ["100", "200", "250", "330", "500"],
  g: ["100", "200", "250", "500", "750"],
  pack: ["1", "2", "3", "4", "6", "8"],
};
const STEP: Record<string, number> = { kg: 0.5, L: 0.5, g: 50, ml: 50 };

interface Props {
  qty: string;
  unit: string;
  lang: string;
  onQty: (qty: string) => void;
  /** "" when the unit is taken off: it is optional. */
  onUnit: (unit: string) => void;
}

// How many: − 8 +, or typed, or a common one from ▾. What of (pieces, packs,
// kg…) goes apart, all in sight, and can be left out.
export default function QuantityField({ qty, unit: savedUnit, lang, onQty, onUnit }: Props) {
  const [menu, setMenu] = useState(false);
  // What is being typed ("1/"), until the field is left.
  const [draft, setDraft] = useState<string | null>(null);
  // Older ways of writing the same units.
  const unit = savedUnit === "l" ? "L" : savedUnit === "un" ? "x" : savedUnit;
  const step = STEP[unit] ?? 1;
  const move = (delta: number) => {
    setDraft(null);
    const now = Number(qty) || 0;
    // To the next round step: 1.2 kg + → 1.5, and below the first one, none.
    const next = delta > 0 ? (Math.floor(now / step + 1e-9) + 1) * step : (Math.ceil(now / step - 1e-9) - 1) * step;
    onQty(next > 0 ? String(Number(next.toFixed(3))) : "");
  };
  const units = [
    { value: "x", label: t(lang, "unitPcs") },
    { value: "pack", label: t(lang, "unitPack") },
    { value: "kg", label: "kg" },
    { value: "g", label: "g" },
    { value: "L", label: "L" },
    { value: "ml", label: "ml" },
  ];
  // One it already had that isn't offered (cl).
  if (unit && !units.some(u => u.value === unit)) units.push({ value: unit, label: unit });
  const round = "w-12 h-12 shrink-0 rounded-full flex items-center justify-center text-[26px] leading-none font-bold cursor-pointer disabled:opacity-35 bg-bg border border-border-light text-text active:bg-text/10";
  const chip = (active: boolean) => ({
    className: `min-h-[44px] min-w-[44px] flex-auto px-2.5 rounded-full text-[14px] font-semibold cursor-pointer ${active ? "text-on-accent" : "text-text"}`,
    style: { background: active ? "var(--color-accent)" : "color-mix(in srgb, var(--color-text) 6%, transparent)" },
  });
  return (
    <div className="flex flex-col gap-2 shrink-0">
      <div className="relative flex items-center gap-2">
        <button type="button" onClick={() => move(-1)} disabled={!qty} aria-label={t(lang, "less")} className={round}>−</button>
        <div className="flex-1 min-w-0 flex items-center h-12 rounded-xl bg-bg border border-border-light focus-within:border-accent">
          <input
            type="text"
            inputMode="decimal"
            aria-label={t(lang, "quantity")}
            value={draft ?? localAmount(qty, lang)}
            onChange={e => {
              const typed = e.target.value.replace(/[^0-9.,/½¼¾]/g, "").slice(0, 7);
              setDraft(typed);
              onQty(parseAmount(typed));
            }}
            onBlur={() => setDraft(null)}
            placeholder={t(lang, "quantity")}
            className={`flex-1 min-w-0 h-full min-[360px]:pl-11 bg-transparent text-center text-text placeholder:text-text-muted placeholder:text-[16px] placeholder:font-normal outline-none ${qty ? "text-[22px] font-bold" : "text-[16px]"}`}
          />
          <button type="button" onClick={() => setMenu(v => !v)} aria-expanded={menu} aria-label={t(lang, "commonQuantities")}
            className="w-11 h-full shrink-0 flex items-center justify-center text-text-soft cursor-pointer">▾</button>
        </div>
        <button type="button" onClick={() => move(1)} aria-label={t(lang, "moreOf")} className={round}>+</button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
            <div role="listbox" aria-label={t(lang, "commonQuantities")}
              className="absolute left-0 right-0 bottom-full mb-2 z-20 p-2 rounded-2xl bg-card border border-border-light shadow-2xl grid grid-cols-5 gap-1.5">
              {(COMMON_QTYS[unit] ?? COMMON_QTYS[""]).map(q => (
                <button key={q} type="button" role="option" aria-selected={qty === q} onClick={() => { setDraft(null); onQty(q); setMenu(false); }} {...chip(qty === q)}>
                  {Number(q).toLocaleString(lang)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div role="group" aria-label={t(lang, "unit")} className="flex flex-wrap gap-1.5">
        {units.map(u => (
          <button key={u.value} type="button" aria-pressed={unit === u.value} onClick={() => onUnit(unit === u.value ? "" : u.value)} {...chip(unit === u.value)}>
            {u.label}
          </button>
        ))}
      </div>
    </div>
  );
}
