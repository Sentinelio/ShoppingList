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
  const { tr, key } = productKey(item)
  if (!key) return
  // Two people ticking it at once both arrive here: only the first one counts.
  // (Unticked in that time, its purchase would have been deleted.)
  const since = again ? "" : pbDate(new Date(Date.now() - UNDO_MS))
  if (app.findRecordsByFilter("purchases", "item_id = {:id} && created_at >= {:since}", "", 1, 0, { id: item.id, since: since }).length) return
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
  // Its price, written today before ticking it.
  const priced = app.findRecordsByFilter("item_prices", "item_id = {:id} && price_value > 0 && created_at >= {:since}", "-created_at", 1, 0,
    { id: item.id, since: pbDate(new Date(Date.now() - 864e5)) })
  if (priced.length) {
    row.set("price", priced[0].getFloat("price_value"))
    row.set("currency", priced[0].getString("currency") || "EUR")
    row.set("rate_day", priced[0].getString("rate_day"))
  }
  app.save(row)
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

module.exports = { logPurchase, refreshPurchase, undoPurchase, whenDone, clearBought, productKey }
