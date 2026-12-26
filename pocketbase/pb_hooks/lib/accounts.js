// Accounts between the people of a list. Used by babelcart_accounts.pb.js.
// Amounts are whole cents. What each one owes is written in the shopping
// (`shares`); balances are always added up from them and from the payments.

const MAX_MONEY = 1e10
const DAILY = 100
const MAX_EXPENSES = 2000 // in one list
const PENDING_MS = 14 * 864e5

function parse(record, field) {
  try { return JSON.parse(toString(record.get(field))) || null } catch (_) { return null }
}
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "")
const cents = (v) => (typeof v === "number" && isFinite(v) && Math.floor(v) === v && v > 0 && v <= MAX_MONEY ? v : 0)
const unique = (v) => (Array.isArray(v) ? v.filter((x, i) => typeof x === "string" && v.indexOf(x) === i) : [])

// The list, if `uid` is in it (and keeps accounts, when `on`).
function listOf(app, id, uid, on) {
  let list
  try { list = app.findRecordById("lists", String(id || "")) } catch (_) { throw new NotFoundError("list") }
  if (list.getStringSlice("active_members").indexOf(uid) < 0) throw new NotFoundError("list")
  if (on && !list.getBool("split_costs")) throw new BadRequestError("accounts_off")
  return list
}

// Who owes what of a shopping: what is personal to its people, the rest among
// `common`. Cents that can't be divided are the payer's. (src/lib/accounts.ts
// does the same to show it before saving.)
function shareOut(x) {
  const back = (item) => x.refunds.filter((r) => r.item === item).reduce((n, r) => n + r.amount, 0)
  const own = x.personal.map((p, i) => p.amount - back(i))
  const pot = x.total - x.personal.reduce((n, p) => n + p.amount, 0) - back(-1)
  if (pot < 0 || own.some((n) => n < 0)) throw new BadRequestError("accounts_more")
  if (pot > 0 && !x.common.length) throw new BadRequestError("accounts_nobody")
  const shares = {}
  const of = (u) => (shares[u] = shares[u] || { u: u, common: 0, own: [], sum: 0 })
  for (const u of x.common) {
    const n = Math.floor(pot / x.common.length)
    of(u).common = n
    shares[u].sum += n
  }
  x.personal.forEach((p, i) => {
    for (const u of p.users) {
      const n = Math.floor(own[i] / p.users.length)
      of(u)
      if (!n) continue
      shares[u].own.push({ name: p.name, amount: n })
      shares[u].sum += n
    }
  })
  // The payer's is what the others don't owe.
  const spent = pot + own.reduce((n, a) => n + a, 0)
  const others = Object.keys(shares).filter((u) => u !== x.payer).reduce((n, u) => n + shares[u].sum, 0)
  if (shares[x.payer] || spent > others) of(x.payer).sum = spent - others
  return Object.keys(shares).map((u) => shares[u])
}

// What the app sends. `before`: the shopping being corrected (the people in
// it can stay, though they aren't in the list any more).
function readExpense(body, members, before) {
  const known = before ? members.concat(Object.keys(parse(before, "names") || {})) : members
  const people = (v) => {
    const ids = unique(v)
    if (ids.length > 60 || ids.some((u) => known.indexOf(u) < 0)) throw new BadRequestError("accounts_people")
    return ids
  }
  const payer = people([String(body.payer || "")])[0]
  const total = cents(body.total)
  const currency = /^[A-Z]{3}$/.test(String(body.currency)) ? String(body.currency) : ""
  if (!payer || !total || !currency) throw new BadRequestError("accounts_total")
  const list = Array.isArray(body.personal) ? body.personal : [], back = Array.isArray(body.refunds) ? body.refunds : []
  if (list.length > 100 || back.length > 50) throw new BadRequestError("accounts_personal")
  const personal = list.map((p) => {
    const one = { name: text(p && p.name, 200), users: people(p && p.users), amount: cents(p && p.amount), purchase: /^[a-z0-9]{15}$/.test(String(p && p.purchase)) ? p.purchase : "" }
    if (!one.name || !one.users.length || !one.amount) throw new BadRequestError("accounts_personal")
    return one
  })
  const refunds = back.map((r) => {
    const one = { amount: cents(r && r.amount), item: r && r.item }
    if (!one.amount || !(one.item === -1 || (one.item >= 0 && one.item < personal.length && Math.floor(one.item) === one.item))) throw new BadRequestError("accounts_refund")
    return one
  })
  return { payer: payer, total: total, currency: currency, common: people(body.common), personal: personal, refunds: refunds }
}

const nameOf = (app, uid) => { try { return app.findRecordById("users", uid).getString("name") } catch (_) { return "" } }

// Into the record; returns its shares.
function write(app, record, x) {
  const shares = shareOut(x)
  const old = parse(record, "names") || {}, names = {}
  const all = x.common.concat([x.payer, record.getString("author")])
  for (const p of x.personal) for (const u of p.users) all.push(u)
  for (const u of all) names[u] = nameOf(app, u) || old[u] || ""
  for (const f of ["payer", "total", "currency", "common", "personal", "refunds"]) record.set(f, x[f])
  record.set("shares", shares)
  record.set("names", names)
  app.save(record)
  return shares
}

// The products counted in it aren't offered again; the ones left out are.
function countPurchases(app, record, personal) {
  const wanted = personal.map((p) => p.purchase).filter(Boolean)
  for (const p of app.findRecordsByFilter("purchases", "expense = {:id} && list_id = {:list}", "", 0, 0, { id: record.id, list: record.getString("list_id") })) {
    if (wanted.indexOf(p.id) < 0) { p.set("expense", ""); app.save(p) }
  }
  for (const id of wanted) {
    let p
    try { p = app.findRecordById("purchases", id) } catch (_) { continue }
    if (p.getString("list_id") === record.getString("list_id") && !p.getString("expense")) { p.set("expense", record.id); app.save(p) }
  }
}

const inList = (app, name, list) => app.findRecordsByFilter(name, "list_id = {:list}", "-created_at", 0, 0, { list: list })

// { "user|CUR": { user, currency, owes, owed, paid } } of `me`: what they owe
// me, what I owe them, and what has been paid (by them: positive).
function balances(app, listId, me) {
  const all = {}
  const between = (user, currency, name) => {
    const k = user + "|" + currency
    all[k] = all[k] || { user: user, currency: currency, name: "", owes: 0, owed: 0, paid: 0, payments: 0 }
    if (name && !all[k].name) all[k].name = name
    return all[k]
  }
  for (const e of inList(app, "expenses", listId)) {
    const payer = e.getString("payer"), cur = e.getString("currency"), names = parse(e, "names") || {}
    for (const s of parse(e, "shares") || []) {
      if (s.u === payer || !s.sum) continue
      if (payer === me) between(s.u, cur, names[s.u]).owes += s.sum
      else if (s.u === me) between(payer, cur, names[payer]).owed += s.sum
    }
  }
  for (const p of inList(app, "debt_payments", listId)) {
    const debtor = p.getString("debtor"), creditor = p.getString("creditor"), names = parse(p, "names") || {}
    if (debtor !== me && creditor !== me) continue
    const other = debtor === me ? creditor : debtor
    const b = between(other, p.getString("currency"), names[other])
    b.paid += (debtor === me ? -1 : 1) * p.getInt("amount")
    b.payments++
  }
  return all
}
// Positive: they owe me.
const net = (b) => (b ? b.owes - b.owed - b.paid : 0)

// Everything of one person in a list, and nothing of the others'.
function view(app, list, me) {
  const members = list.getStringSlice("active_members")
  const names = {}
  const name = (u, kept) => { if (!(u in names)) names[u] = nameOf(app, u); return names[u] || kept || "" }
  const all = balances(app, list.id, me)
  const expenses = []
  for (const e of inList(app, "expenses", list.id)) {
    const payer = e.getString("payer"), author = e.getString("author"), shares = parse(e, "shares") || [], kept = parse(e, "names") || {}
    const mine = shares.filter((s) => s.u === me)[0] || null
    const whole = payer === me || author === me
    if (!whole && !mine) continue
    const one = {
      id: e.id, at: e.getString("created_at"), payer: payer, payer_name: name(payer, kept[payer]), currency: e.getString("currency"), people: shares.length, mine: mine,
      // Whoever wrote it corrects it; if they have left, whoever paid.
      editable: author === me || (payer === me && members.indexOf(author) < 0),
    }
    if (whole) {
      one.total = e.getInt("total")
      one.common = parse(e, "common") || []
      one.personal = parse(e, "personal") || []
      one.refunds = parse(e, "refunds") || []
      one.shares = shares.map((s) => Object.assign({ name: name(s.u, kept[s.u]) }, s))
    }
    expenses.push(one)
  }
  const payments = []
  for (const p of inList(app, "debt_payments", list.id)) {
    const debtor = p.getString("debtor"), creditor = p.getString("creditor"), other = debtor === me ? creditor : debtor
    if (debtor !== me && creditor !== me) continue
    payments.push({ id: p.id, at: p.getString("created_at"), user: other, name: name(other, (parse(p, "names") || {})[other]), gave: debtor === me, amount: p.getInt("amount"), currency: p.getString("currency"), forgiven: p.getBool("forgiven"), mine: p.getString("author") === me })
  }
  const pending = []
  if (list.getBool("split_costs")) {
    const since = new Date(Date.now() - PENDING_MS).toISOString().replace("T", " ")
    for (const p of app.findRecordsByFilter("purchases", "list_id = {:list} && expense = '' && for_users != null && bought_at >= {:since}", "-bought_at", 200, 0, { list: list.id, since: since })) {
      const who = (parse(p, "for_users") || []).filter((u) => members.indexOf(u) >= 0)
      if (who.length) pending.push({ id: p.id, original: p.getString("original"), translations: parse(p, "translations") || {}, users: who, buyer: p.getString("user_id"), price: Math.round(p.getFloat("price") * 100), currency: p.getString("currency") })
    }
  }
  return {
    on: list.getBool("split_costs"),
    people: members.map((u) => ({ id: u, name: name(u) })),
    // owes, owed: what the amount comes from, while nothing has been paid.
    balances: Object.keys(all).map((k) => all[k]).filter((b) => net(b) !== 0)
      .map((b) => ({ user: b.user, name: name(b.user, b.name), here: members.indexOf(b.user) >= 0, currency: b.currency, amount: net(b), owes: b.payments ? 0 : b.owes, owed: b.payments ? 0 : b.owed })),
    expenses: expenses.slice(0, 200), payments: payments.slice(0, 200), pending: pending,
  }
}

// Whom a product is for: only people of its list, once each.
function settleFor(app, item) {
  const wanted = item.getStringSlice("for_users")
  if (!wanted.length) return
  let members = []
  try { members = app.findRecordById("lists", item.getString("list_id")).getStringSlice("active_members") } catch (_) { /* no list */ }
  item.set("for_users", unique(wanted.slice()).filter((u) => members.indexOf(u) >= 0))
}

module.exports = { DAILY, MAX_EXPENSES, parse, listOf, readExpense, write, countPurchases, balances, net, view, nameOf, settleFor }
