export const dayKey = (when: string | number) => {
  const d = new Date(typeof when === "string" ? when.replace(" ", "T") : when);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "today", "yesterday", "Monday 14 December", with the year if it isn't this one. */
export function dayTitle(key: string, lang: string, now: number): string {
  const today = new Date(now);
  const ago = [dayKey(now), dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime())].indexOf(key);
  if (ago >= 0) return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-ago, "day");
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long", ...(y !== new Date(now).getFullYear() ? { year: "numeric" } : {}) }).format(new Date(y, m - 1, d));
}

/** Rows by day, the newest day first. */
export function byDay<T>(rows: T[], when: (row: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = dayKey(when(r));
    (map.get(k) ?? map.set(k, []).get(k)!).push(r);
  }
  return [...map].sort((a, b) => b[0].localeCompare(a[0]));
}
