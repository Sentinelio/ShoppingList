// Purchase log helpers shared by babelcart_purchases.pb.js and the routes.

const UNDO_MS = 15 * 60 * 1000

function pbDate(d) {
  return d.toISOString().replace("T", " ")
}

// The product, the same for every list: its English name, lower-cased.
function productKey(record) {
  let tr = {}
  try { tr = JSON.parse(toString(record.get("translations"))) || {} } catch (_) { /* none */ }
  return { tr, key: String(tr.en || record.getString("original") || "").trim().toLowerCase() }
}

// `again`: it was ticked already, so its purchase may be from hours ago.
function logPurchase(app, item, userId, again) {
  if (!productKey(item).key) return
  // Two people ticking it at once both arrive here: only the first one counts.
  // (Unticked in that time, its purchase would have been deleted.)
  const since = again ? "" : pbDate(new Date(Date.now() - UNDO_MS))
  if (app.findRecordsByFilter("purchases", "item_id = {:id} && created_at >= {:since}", "", 1, 0, { id: item.id, since: since }).length) return
  const row = newPurchase(app, item, userId)
  // Its price, written today before ticking it.
  const priced = app.findRecordsByFilter("item_prices", "item_id = {:id} && price_value > 0 && created_at >= {:since}", "-created_at", 1, 0,
    { id: item.id, since: pbDate(new Date(Date.now() - 864e5)) })
  if (priced.length) setPrice(row, priced[0])
  app.save(row)
}

// Not saved yet.
function newPurchase(app, item, userId) {
  const { tr, key } = productKey(item)
  let buyer = userId || item.getString("added_by")
  // An admin working in a list they aren't a member of isn't named in it
  // (babelcart_admin.pb.js), nor in its purchases.
  try {
    if (buyer && app.findRecordById("users", buyer).getBool("is_admin") &&
      app.findRecordById("lists", item.getString("list_id")).getStringSlice("active_members").indexOf(buyer) < 0) buyer = ""
  } catch (_) { buyer = "" }
  const row = new Record(app.findCollectionByNameOrId("purchases"))
  row.set("list_id", item.getString("list_id"))
  row.set("user_id", buyer)
  row.set("item_id", item.id)
  row.set("product_key", key)
  row.set("original", item.getString("original"))
  row.set("translations", tr)
  row.set("category", item.getString("category") || "other")
  row.set("qty", item.getString("qty"))
  row.set("unit", item.getString("unit"))
  // Remembered for the next time the product is added (migration 1792540011).
  row.set("photo", item.getString("photo"))
  row.set("brand", item.getString("brand"))
  row.set("substitute", item.getString("substitute"))
  row.set("substitute_tr", item.get("substitute_tr"))
  const who = item.getStringSlice("for_users")
  row.set("for_users", who.length ? who : null)
  row.set("recipes", require(`${__hooks}/lib/recipes.js`).boughtFor(app, item))
  row.set("bought_at", item.getString("checked_at") || pbDate(new Date()))
  return row
}

// The photo or brand of a product already ticked changed: its purchase, where
// they are remembered for the next time, follows.
function refreshPurchase(app, item) {
  const rows = app.findRecordsByFilter("purchases", "item_id = {:id}", "-bought_at", 1, 0, { id: item.id })
  if (!rows.length) return
  rows[0].set("photo", item.getString("photo"))
  rows[0].set("brand", item.getString("brand"))
  rows[0].set("substitute", item.getString("substitute"))
  rows[0].set("substitute_tr", item.get("substitute_tr"))
  // Whom it was for, until it is counted in the accounts.
  if (!rows[0].getString("expense")) {
    const who = item.getStringSlice("for_users")
    rows[0].set("for_users", who.length ? who : null)
  }
  app.save(rows[0])
}

const time = (s) => (s ? new Date(String(s).replace(" ", "T")).getTime() : 0)

// The app says when it was touched and when it is sent, both by the phone's
// clock (touched_at, sent_at, in ms): the difference with the server's clock
// corrects its dates. Returns when it was done, in ms.
function whenDone(item, before, body) {
  const now = Date.now()
  const sent = Number(body.sent_at) || 0, touched = Number(body.touched_at) || 0
  let done = now
  if (sent > 0 && touched > 0 && touched <= sent) {
    const skew = now - sent
    done = touched + skew
    if (now - done > 30 * 864e5) {
      // The phone's clock was put right meanwhile: nobody knows when it was.
      done = now
      for (const f of ["checked_at", "unavailable_at"]) if (f in body && item.getString(f)) item.set(f, pbDate(new Date(now)))
    } else if (Math.abs(skew) > 60000) for (const f of ["checked_at", "unavailable_at"]) {
      if (f in body && item.getString(f)) item.set(f, pbDate(new Date(time(item.getString(f)) + skew)))
    }
    // Unticked long ago, without a connection, and bought by someone since:
    // it is bought. (A minute of margin: requests take their time.)
    if ("checked" in body && !item.getBool("checked") && before.getBool("checked") && time(before.getString("checked_at")) > done + 60000) {
      for (const f of ["checked", "checked_at", "unavailable", "unavailable_at"]) item.set(f, before.get(f))
    }
  }
  if (time(item.getString("checked_at")) > now) item.set("checked_at", pbDate(new Date(now)))
  return done
}

// What a price is for ("6.83 for 0.805 kg"): the same sum as in the app
// (src/lib/unitPrice.ts), change both together.
const SIZES = { kg: ["kg", 1], g: ["kg", 0.001], l: ["l", 1], ml: ["l", 0.001], cl: ["l", 0.01], pack: ["pack", 1], packs: ["pack", 1] }
const sizeOf = (unit) => SIZES[String(unit || "").toLowerCase()] || ["x", 1]

// Writes a price in the purchase it belongs to. From a receipt it is what was
// paid, and for how much; from the shelf ("8.49 a kilo"), by what was bought.
function setPrice(purchase, price) {
  let paid = price.getFloat("price_value")
  const qty = price.getFloat("qty"), unit = price.getString("unit")
  if (price.getString("bought_at")) {
    if (qty > 0) {
      purchase.set("qty", String(qty))
      purchase.set("unit", unit)
    }
  } else if (qty > 0) {
    const bought = Number(purchase.getString("qty").replace(",", ".")), a = sizeOf(unit), b = sizeOf(purchase.getString("unit"))
    if (bought > 0 && a[0] === b[0]) paid = Math.round(paid / (qty * a[1]) * bought * b[1] * 100) / 100
  }
  purchase.set("price", paid)
  purchase.set("currency", price.getString("currency") || "EUR")
  purchase.set("rate_day", price.getString("rate_day"))
}

function json(record, field, none) {
  try { return JSON.parse(toString(record.get(field))) || none } catch (_) { return none }
}

// A purchase with its lines of the receipt: what was paid is all of them.
function setLines(purchase, lines) {
  const same = lines.every((l) => l.u === lines[0].u)
  purchase.set("lines", lines)
  purchase.set("price", Math.round(lines.reduce((sum, l) => sum + l.p * 100, 0)) / 100)
  purchase.set("qty", same ? String(Math.round(lines.reduce((sum, l) => sum + l.q, 0) * 1000) / 1000 || "") : "")
  purchase.set("unit", same ? lines[0].u : "")
}

// A line of a receipt, saved after ticking its product: it goes into the
// purchase of that product and receipt, with its own name. Four cheeses ticked
// as "cheese" are one purchase with four lines; the milk of two receipts, two.
function addReceiptLine(app, line) {
  let item, receipt
  try {
    item = app.findRecordById("items", line.getString("matched_item_id"))
    receipt = app.findRecordById("receipts", line.getString("receipt_id"))
  } catch (_) { return } // not tied to a product
  if (!item.getBool("checked") || !productKey(item).key) return
  const now = Date.now(), at = Math.min(time(receipt.getString("receipt_date")) || now, now)
  const find = (filter) => app.findRecordsByFilter("purchases", "item_id = {:item} && " + filter, "-bought_at", 1, 0, { item: item.id, receipt: receipt.id })[0]
  let row = find("receipt = {:receipt}")
  if (!row) {
    row = find("receipt = ''")
    if (!row || Math.abs(time(row.getString("bought_at")) - at) > 3 * 864e5) row = newPurchase(app, item, receipt.getString("added_by"))
    row.set("receipt", receipt.id)
    row.set("store", receipt.getString("store"))
    row.set("bought_at", pbDate(new Date(at)))
    row.set("currency", receipt.getString("currency") || "EUR")
    row.set("lines", null)
  }
  const paid = line.getFloat("total_price"), typed = line.getString("expanded_name")
  // Its names in every language, unless someone wrote another one.
  const read = (json(receipt, "raw_json", {}).lines || []).filter((l) => l && l.raw_name === line.getString("raw_name") && (l.total_price || 0) === paid)[0]
    || (json(receipt, "raw_json", {}).lines || []).filter((l) => l && l.raw_name === line.getString("raw_name"))[0] || {}
  const names = {}
  for (const k of Object.keys(read.translations || {})) if (typeof read.translations[k] === "string") names[k] = read.translations[k].slice(0, 200)
  const known = !typed || typed === read.expanded_name || typed === read.raw_name || Object.keys(names).some((k) => names[k] === typed)
  setLines(row, json(row, "lines", []).concat([{
    n: typed || line.getString("raw_name"), tr: known ? names : {}, q: line.getFloat("qty"), u: line.getString("unit"), e: line.getFloat("unit_price"),
    p: paid || Math.round(line.getFloat("unit_price") * (line.getFloat("qty") || 1) * 100) / 100,
  }]))
  app.save(row)
}

// One of its prices corrected afterwards: so is its line. Says whether it was one.
function correctLine(app, before, after) {
  const same = (l) => l.p === before.getFloat("price_value") && l.q === before.getFloat("qty")
  for (const row of app.findRecordsByFilter("purchases", "item_id = {:id} && receipt != ''", "-bought_at", 0, 0, { id: after.getString("item_id") })) {
    const lines = json(row, "lines", []), i = lines.map(same).indexOf(true)
    if (i < 0) continue
    lines[i] = Object.assign({}, lines[i], { p: after.getFloat("price_value"), q: after.getFloat("qty"), u: after.getString("unit"), e: after.getFloat("unit_price") })
    setLines(row, lines)
    row.set("currency", after.getString("currency") || row.getString("currency"))
    app.save(row)
    return true
  }
  return false
}

// A receipt just added and taken back: its purchases aren't from it any more.
// Those it made go; what is still ticked keeps one, without its prices.
function dropReceipt(app, receipt) {
  for (const row of app.findRecordsByFilter("purchases", "receipt = {:id}", "", 0, 0, { id: receipt.id })) {
    let ticked = false
    try { ticked = app.findRecordById("items", row.getString("item_id")).getBool("checked") } catch (_) { /* gone */ }
    const others = app.findRecordsByFilter("purchases", "item_id = {:item} && id != {:id}", "", 1, 0, { item: row.getString("item_id"), id: row.id }).length > 0
    if (time(row.getString("created_at")) >= time(receipt.getString("created_at")) && (others || !ticked)) { app.delete(row); continue }
    for (const f of ["receipt", "store", "qty", "unit"]) row.set(f, "")
    row.set("lines", null)
    row.set("price", 0)
    app.save(row)
  }
}

// Unticked right after ticking: it wasn't bought.
function undoPurchase(app, itemId, done) {
  const since = pbDate(new Date((done || Date.now()) - UNDO_MS))
  const rows = app.findRecordsByFilter("purchases", "item_id = {:id} && created_at >= {:since}", "-created_at", 1, 0, { id: itemId, since: since })
  for (const r of rows) app.delete(r)
}

// Bought items leave their list (they stay in the purchase log).
function clearBought(app, now) {
  const today = new Date(now.getTime())
  today.setHours(0, 0, 0, 0)
  const monday = new Date(today.getTime())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  let n = 0
  const sweep = (filter, since) => {
    const rows = app.findRecordsByFilter("items", "checked = true && checked_at != '' && checked_at < {:since} && (" + filter + ")", "", 0, 0, { since: pbDate(since) })
    for (const r of rows) {
      app.delete(r)
      n++
    }
  }
  sweep("list_id.clear_bought = '' || list_id.clear_bought = 'daily'", today)
  sweep("list_id.clear_bought = 'weekly'", monday)
  return n
}

module.exports = { sizeOf, addReceiptLine, correctLine, dropReceipt, setPrice, logPurchase, refreshPurchase, undoPurchase, whenDone, clearBought, productKey }
