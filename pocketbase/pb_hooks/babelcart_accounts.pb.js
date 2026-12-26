/// <reference path="../pb_data/types.d.ts" />

// BabelCart — accounts between the people of a list (lib/accounts.js,
// migration 1792540022). All under /api/babelcart/accounts/. No money is
// moved: it only keeps who owes what. Each change in one transaction.
// Each handler runs isolated: shared code is loaded with require() inside it.

// { list_id } → my part of its accounts.
routerAdd("POST", "/api/babelcart/accounts/view", (e) => {
  const a = require(`${__hooks}/lib/accounts.js`)
  const list = a.listOf($app, (e.requestInfo().body || {}).list_id, e.auth.id)
  return e.json(200, a.view($app, list, e.auth.id))
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// { list_id } → { open }: whether something is still to be paid: mine or, for
// an owner (who may delete the list), anyone's.
routerAdd("POST", "/api/babelcart/accounts/open", (e) => {
  const a = require(`${__hooks}/lib/accounts.js`)
  const list = a.listOf($app, (e.requestInfo().body || {}).list_id, e.auth.id)
  const who = {}
  who[e.auth.id] = true
  if (list.getStringSlice("owners").indexOf(e.auth.id) >= 0) {
    for (const x of $app.findRecordsByFilter("expenses", "list_id = {:list}", "", 0, 0, { list: list.id })) who[x.getString("payer")] = true
  }
  const open = Object.keys(who).some((u) => { const b = a.balances($app, list.id, u); return Object.keys(b).some((k) => a.net(b[k]) !== 0) })
  return e.json(200, { open: open })
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// { id, edit, list_id, payer, currency, total, common, personal, refunds } → {}
// `id` is made by the app: sent again after a lost answer, it isn't added
// twice (and what was changed meanwhile counts).
routerAdd("POST", "/api/babelcart/accounts/save", (e) => {
  const a = require(`${__hooks}/lib/accounts.js`)
  const { overDaily } = require(`${__hooks}/lib/recipes.js`)
  const { notify } = require(`${__hooks}/lib/notify.js`)
  const body = e.requestInfo().body || {}, me = e.auth.id, id = String(body.id || "")
  if (!/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("accounts_id")
  a.listOf($app, body.list_id, me, true)
  if (overDaily($app, "accounts", me, a.DAILY)) throw new TooManyRequestsError("accounts_daily_limit")
  $app.runInTransaction((tx) => {
    const list = a.listOf(tx, body.list_id, me, true)
    const members = list.getStringSlice("active_members")
    let rec = null
    try { rec = tx.findRecordById("expenses", id) } catch (_) { /* new */ }
    if (rec && (rec.getString("list_id") !== list.id || (!body.edit && rec.getString("author") !== me))) throw new NotFoundError("expense")
    if (!rec && body.edit) throw new NotFoundError("expense")
    const before = {}
    let payerBefore = ""
    if (rec) {
      const author = rec.getString("author")
      payerBefore = rec.getString("payer")
      if (author !== me && !(payerBefore === me && members.indexOf(author) < 0)) throw new ForbiddenError("accounts_not_yours")
      for (const s of a.parse(rec, "shares") || []) before[s.u] = s.sum
    } else if (tx.countRecords("expenses", $dbx.hashExp({ list_id: list.id })) >= a.MAX_EXPENSES) {
      throw new BadRequestError("accounts_too_many")
    }
    const x = a.readExpense(body, members, rec)
    const isNew = !rec
    if (isNew) {
      rec = new Record(tx.findCollectionByNameOrId("expenses"))
      rec.set("id", id)
      rec.set("list_id", list.id)
      rec.set("author", me)
    }
    const shares = a.write(tx, rec, x)
    a.countPurchases(tx, rec, x.personal)

    const tell = (u, type, amount) => {
      if (u !== me && members.indexOf(u) >= 0) notify(tx, u, type, { list: list.getString("name"), who: a.nameOf(tx, x.payer), by: a.nameOf(tx, me), currency: x.currency, amount: amount }, { listId: list.id })
    }
    const now = {}
    for (const s of shares) {
      now[s.u] = true
      if (s.u === x.payer) continue
      if (isNew) { if (s.sum) tell(s.u, "expense_added", s.sum) }
      else if (before[s.u] !== s.sum || payerBefore !== x.payer) tell(s.u, "expense_changed", s.sum)
    }
    if (payerBefore !== x.payer) tell(x.payer, "expense_yours", x.total)
    // Not in it any more.
    for (const u of Object.keys(before)) if (!now[u] && u !== x.payer) tell(u, "expense_changed", 0)
  })
  return e.json(200, {})
}, $apis.requireAuth("users"), $apis.bodyLimit(256 * 1024))

// { list_id, id } → {}
routerAdd("POST", "/api/babelcart/accounts/delete", (e) => {
  const a = require(`${__hooks}/lib/accounts.js`)
  const { notify } = require(`${__hooks}/lib/notify.js`)
  const body = e.requestInfo().body || {}, me = e.auth.id
  $app.runInTransaction((tx) => {
    const list = a.listOf(tx, body.list_id, me)
    const members = list.getStringSlice("active_members")
    let rec
    try { rec = tx.findRecordById("expenses", String(body.id || "")) } catch (_) { throw new NotFoundError("expense") }
    if (rec.getString("list_id") !== list.id) throw new NotFoundError("expense")
    const author = rec.getString("author"), payer = rec.getString("payer")
    if (author !== me && !(payer === me && members.indexOf(author) < 0)) throw new ForbiddenError("accounts_not_yours")
    a.countPurchases(tx, rec, [])
    const who = (a.parse(rec, "shares") || []).map((s) => s.u).concat(payer)
    tx.delete(rec)
    who.forEach((u, i) => {
      if (u !== me && who.indexOf(u) === i && members.indexOf(u) >= 0) notify(tx, u, "expense_deleted", { list: list.getString("name"), who: a.nameOf(tx, me) }, { listId: list.id })
    })
  })
  return e.json(200, {})
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// { list_id, user, currency, amount, forgiven } → {}: that debt is closed.
// `amount` is the one on the screen (positive: they owe me): if it has changed
// meanwhile, nothing is done. Whoever is owed says so; the one who owes, only
// when the other has left the list.
routerAdd("POST", "/api/babelcart/accounts/settle", (e) => {
  const a = require(`${__hooks}/lib/accounts.js`)
  const { overDaily } = require(`${__hooks}/lib/recipes.js`)
  const { notify } = require(`${__hooks}/lib/notify.js`)
  const body = e.requestInfo().body || {}, me = e.auth.id, other = String(body.user || ""), cur = String(body.currency || "")
  a.listOf($app, body.list_id, me)
  if (overDaily($app, "accounts", me, a.DAILY)) throw new TooManyRequestsError("accounts_daily_limit")
  $app.runInTransaction((tx) => {
    const list = a.listOf(tx, body.list_id, me)
    const b = a.balances(tx, list.id, me)[other + "|" + cur], amount = a.net(b)
    if (!amount || amount !== body.amount) throw new BadRequestError("accounts_changed")
    if (amount < 0 && list.getStringSlice("active_members").indexOf(other) >= 0) throw new ForbiddenError("accounts_not_yours")
    const forgiven = amount > 0 && body.forgiven === true, names = {}
    names[me] = a.nameOf(tx, me)
    names[other] = a.nameOf(tx, other) || b.name
    const rec = new Record(tx.findCollectionByNameOrId("debt_payments"))
    rec.set("list_id", list.id)
    rec.set("debtor", amount > 0 ? other : me)
    rec.set("creditor", amount > 0 ? me : other)
    rec.set("author", me)
    rec.set("currency", cur)
    rec.set("amount", Math.abs(amount))
    rec.set("forgiven", forgiven)
    rec.set("names", names)
    tx.save(rec)
    notify(tx, other, amount < 0 ? "debt_paid_you" : forgiven ? "debt_forgiven" : "debt_paid",
      { list: list.getString("name"), who: names[me], amount: Math.abs(amount), currency: cur }, { listId: list.id })
  })
  return e.json(200, {})
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// { list_id, id } → {}: marked by mistake.
routerAdd("POST", "/api/babelcart/accounts/unsettle", (e) => {
  const a = require(`${__hooks}/lib/accounts.js`)
  const { notify } = require(`${__hooks}/lib/notify.js`)
  const body = e.requestInfo().body || {}, me = e.auth.id
  $app.runInTransaction((tx) => {
    const list = a.listOf(tx, body.list_id, me)
    let rec
    try { rec = tx.findRecordById("debt_payments", String(body.id || "")) } catch (_) { throw new NotFoundError("payment") }
    if (rec.getString("list_id") !== list.id || rec.getString("author") !== me) throw new NotFoundError("payment")
    const other = rec.getString("debtor") === me ? rec.getString("creditor") : rec.getString("debtor")
    const params = { list: list.getString("name"), who: a.nameOf(tx, me), amount: rec.getInt("amount"), currency: rec.getString("currency") }
    tx.delete(rec)
    notify(tx, other, "debt_reopened", params, { listId: list.id })
  })
  return e.json(200, {})
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// Only an owner turns the accounts of a list on or off; the others are told.
onRecordUpdateRequest((e) => {
  const before = e.record.original().getBool("split_costs"), now = e.record.getBool("split_costs")
  const me = e.auth ? e.auth.id : ""
  if (before !== now && !e.hasSuperuserAuth() && e.record.original().getStringSlice("owners").indexOf(me) < 0) throw new ForbiddenError("accounts_owner")
  e.next()
  if (now && !before) {
    try {
      const { notify, userName } = require(`${__hooks}/lib/notify.js`)
      for (const u of e.record.getStringSlice("active_members")) if (u !== me) notify(e.app, u, "accounts_on", { list: e.record.getString("name"), who: userName(e.app, me) }, { listId: e.record.id })
    } catch (err) { console.error("[babelcart/accounts] could not tell:", err) }
  }
}, "lists")

onRecordCreateRequest((e) => {
  require(`${__hooks}/lib/accounts.js`).settleFor(e.app, e.record)
  e.next()
}, "items")

onRecordUpdateRequest((e) => {
  if (e.record.getStringSlice("for_users").join() !== e.record.original().getStringSlice("for_users").join()) require(`${__hooks}/lib/accounts.js`).settleFor(e.app, e.record)
  e.next()
}, "items")
