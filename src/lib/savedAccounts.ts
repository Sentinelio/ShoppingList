// Accounts this device has left ("Log out") or that the server no longer
// accepted. The account is invisible — its random password exists only here —
// so throwing it away would lose the person's lists for ever: the first
// screen offers "Continue as …" instead.

import { CREDS_KEY } from "./pocketbase";

export interface SavedAccount { email: string; password: string; name: string }

const KEY = `${CREDS_KEY}_saved`;
const LEGACY_KEY = `${CREDS_KEY}_previous`; // sessionTransfer kept a single one here

function parse(raw: string | null): unknown {
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

const isAccount = (a: unknown): a is SavedAccount =>
  !!a && typeof (a as SavedAccount).email === "string" && typeof (a as SavedAccount).password === "string";

export function savedAccounts(): SavedAccount[] {
  try {
    const list = parse(localStorage.getItem(KEY));
    const out = Array.isArray(list) ? list.filter(isAccount) : [];
    const legacy = parse(localStorage.getItem(LEGACY_KEY));
    if (isAccount(legacy) && !out.some(a => a.email === legacy.email)) out.push(legacy);
    return out.map(a => ({ ...a, name: a.name || "" }));
  } catch {
    return [];
  }
}

function write(list: SavedAccount[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  localStorage.removeItem(LEGACY_KEY);
}

/** Newest first, all of them: dropping one would lose it for ever. Throws if the device can't store it: don't drop the credentials then. */
export function saveAccount(account: SavedAccount): void {
  write([account, ...savedAccounts().filter(a => a.email !== account.email)]);
}

export function forgetAccount(email: string): void {
  write(savedAccounts().filter(a => a.email !== email));
}
