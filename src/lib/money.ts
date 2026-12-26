import { useEffect, useState } from "react";
import { getCountryCurrency } from "./itemData";
import { getLangDef } from "./langConfig";
import { IS_DEMO, pb, type User } from "./pocketbase";

// Prices in the currency a person thinks in. Each price carries the day it was
// written (rate_day) and that day's rates never change, so neither does this.
type Rates = Record<string, number>;

export const CURRENCIES = ["EUR", "USD", "GBP", "PLN", "CZK", "HUF", "RON", "SEK", "NOK", "DKK", "CHF", "UAH", "TRY", "JPY", "CNY", "KRW", "INR", "CAD", "AUD", "NZD", "MXN", "BRL", "ARS", "CLP", "COP", "PEN", "ZAR", "RUB"];

/** Chosen in Settings or, if not, that of the country of the phone's language. */
export function homeCurrency(user: User | null): string {
  if (user?.home_currency) return user.home_currency;
  const mine = navigator.languages?.find(l => l.includes("-") && l.split("-")[0] === user?.lang)?.split("-").at(-1);
  const known = mine && /^[A-Za-z]{2}$/.test(mine) ? mine : getLangDef(user?.lang ?? "")?.countries[0]?.code;
  return getCountryCurrency(known ?? user?.country);
}

const cache = new Map<string, Promise<Rates | null>>();
function ratesOf(day: string): Promise<Rates | null> {
  let rates = cache.get(day);
  if (!rates) {
    const found = day === "latest"
      ? pb.collection("exchange_rates").getList<{ rates: Rates }>(1, 1, { sort: "-day", skipTotal: true }).then(r => r.items[0]?.rates ?? null)
      : pb.collection("exchange_rates").getFirstListItem<{ rates: Rates }>(pb.filter("day = {:day}", { day })).then(r => r.rates);
    rates = found.catch(err => { console.warn("[rates]", day, err); cache.delete(day); return null; });
    cache.set(day, rates);
    // What is new today isn't tomorrow.
    if (day === "latest") setTimeout(() => cache.delete(day), 3600_000);
  }
  return rates;
}

/** Turns an amount of a day ("latest": now) into the person's currency; null
 *  when it is that one already or the rates aren't known. */
export function useInMyMoney(user: User | null, days: (string | undefined)[]) {
  const [known, setKnown] = useState<Record<string, Rates>>({});
  const mine = homeCurrency(user);
  const wanted = [...new Set(days.filter(Boolean))].sort().join();
  useEffect(() => {
    if (!wanted || IS_DEMO) return;
    let alive = true;
    for (const day of wanted.split(",")) void ratesOf(day).then(r => { if (alive && r) setKnown(k => (k[day] === r ? k : { ...k, [day]: r })); });
    return () => { alive = false; };
  }, [wanted]);
  return { mine, toMine: (value: number, currency: string, day: string | undefined): number | null => {
    const r = day ? known[day] : undefined;
    return !r?.[currency] || !r[mine] || currency === mine ? null : value * r[currency] / r[mine];
  } };
}
