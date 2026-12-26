// Accounts between the people of a list. The server keeps them and shows each
// one only their own part (pocketbase/pb_hooks/lib/accounts.js). Amounts are
// whole cents.

import { t } from "../data/i18n";
import { formatPrice } from "./itemData";
import { nameList } from "./people";
import { callRoute } from "./pocketbase";

export interface Person { id: string; name: string }
export interface Share { u: string; name?: string; common: number; own: { name: string; amount: number }[]; sum: number }
export interface Personal { name: string; users: string[]; amount: number; purchase?: string }
/** Money given back: of the common part (-1) or of a personal thing. */
export interface Refund { amount: number; item: number }
export interface Balance { user: string; name: string; here: boolean; currency: string; /** Positive: they owe me. */ amount: number; owes: number; owed: number }
export interface Expense {
  id: string; at: string; payer: string; payer_name: string; currency: string; people: number; mine: Share | null; editable: boolean;
  /** Only for whoever paid or wrote it. */
  total?: number; common?: string[]; personal?: Personal[]; refunds?: Refund[]; shares?: Share[];
}
export interface Payment { id: string; at: string; user: string; name: string; gave: boolean; amount: number; currency: string; forgiven: boolean; mine: boolean }
/** Something bought for someone and still in no account. */
export interface PendingThing { id: string; original: string; translations: Record<string, string>; users: string[]; buyer: string; price: number; currency: string }
export interface Accounts { on: boolean; people: Person[]; balances: Balance[]; expenses: Expense[]; payments: Payment[]; pending: PendingThing[] }

export const loadAccounts = (listId: string) => callRoute<Accounts>("accounts/view", { list_id: listId });
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), b => (b % 36).toString(36)).join("");

export const money = (cents: number, currency: string) => formatPrice(cents / 100, currency);

/** "1.234,50", "1,234.50", "12" → cents; 0 when it isn't an amount. */
export function toCents(typed: string): number {
  const s = typed.replace(/[^\d.,]/g, ""), last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  // "1.500" is one thousand five hundred.
  const decimals = last >= 0 && s.length - last - 1 <= 2 ? s.slice(last + 1) : "";
  const whole = (decimals || last === s.length - 1 ? s.slice(0, Math.max(last, 0)) : s).replace(/[.,]/g, "");
  const n = Number(whole || 0) * 100 + Number(decimals.padEnd(2, "0") || 0);
  return Number.isSafeInteger(n) && n <= 1e10 ? n : 0;
}
export const typedMoney = (cents: number, lang: string) => (cents ? (cents / 100).toFixed(2).replace(".", lang === "en" ? "." : ",") : "");

export interface Shopping { payer: string; total: number; common: string[]; personal: Personal[]; refunds: Refund[] }

/** Who owes what, as the server will write it. null: the personal things add
 *  up to more than the ticket. */
export function shareOut(x: Shopping): { pot: number; shares: Share[] } | null {
  const back = (item: number) => x.refunds.filter(r => r.item === item).reduce((n, r) => n + r.amount, 0);
  const own = x.personal.map((p, i) => p.amount - back(i));
  const pot = x.total - x.personal.reduce((n, p) => n + p.amount, 0) - back(-1);
  if (pot < 0 || own.some(n => n < 0)) return null;
  const shares = new Map<string, Share>();
  const of = (u: string) => shares.get(u) ?? shares.set(u, { u, common: 0, own: [], sum: 0 }).get(u)!;
  for (const u of x.common) { const s = of(u); s.common = Math.floor(pot / x.common.length); s.sum += s.common; }
  x.personal.forEach((p, i) => {
    for (const u of p.users) {
      const s = of(u), n = Math.floor(own[i] / p.users.length);
      if (n) { s.own.push({ name: p.name, amount: n }); s.sum += n; }
    }
  });
  const spent = pot + own.reduce((n, a) => n + a, 0);
  const others = [...shares.values()].filter(s => s.u !== x.payer).reduce((n, s) => n + s.sum, 0);
  if (shares.has(x.payer) || spent > others) of(x.payer).sum = spent - others;
  return { pot, shares: [...shares.values()] };
}

/** "For Ana", "For Luis and you", "For Ola +2"; "" when it is for everyone. */
export function forText(ids: string[] | undefined, people: Person[], me: string, lang: string): string {
  const known = people.filter(p => ids?.includes(p.id));
  if (!known.length) return "";
  if (known.length === 1 && known[0].id === me) return t(lang, "forMe");
  const names = [...known.filter(p => p.id !== me).map(p => p.name), ...(known.some(p => p.id === me) ? [t(lang, "youWord")] : [])];
  return t(lang, "forTag").replace("{names}", names.length > 2 ? `${names[0]} +${names.length - 1}` : nameList(names, lang));
}

// A notification about them opens the list right there.
let wanted = "";
export const openAccountsNext = (listId: string) => { wanted = listId; };
export const wantsAccounts = (listId: string) => wanted === listId;
export const forgetWanted = () => { wanted = ""; };
