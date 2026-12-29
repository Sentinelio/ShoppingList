/// <reference path="../pb_data/types.d.ts" />

// BabelCart — purchase log (collection "purchases", migration 1792540008).
// · Ticking an item logs a purchase (who, what, how much, when).
// · Unticking it within 15 minutes undoes that purchase (a mis-tap).
// · A price added for the item fills in the price of its latest purchase.
// · Every hour, lists drop their bought items: "daily" (default) those
//   bought before today, "weekly" those bought before this Monday, "manual"
//   none. The purchases stay in the log.
// Each handler runs isolated: shared code is loaded with require() inside it.

onRecordUpdateRequest((e) => {
  const before = e.record.original()
  const wasChecked = before.getBool("checked")
  // What was done without a connection arrives later: when it was done, and by
  // the server's clock.
  const { logPurchase, refreshPurchase, undoPurchase, whenDone } = require(`${__hooks}/lib/purchases.js`)
  const done = whenDone(e.record, before, e.requestInfo().body)
  e.next()

  const nowChecked = e.record.getBool("checked")
  const remembered = ["photo", "brand", "substitute"].some((f) => e.record.getString(f) !== before.getString(f)) ||
    e.record.getStringSlice("for_users").join() !== before.getStringSlice("for_users").join()
  // Sent, even if it looks the same: someone else may have changed it between
  // the reading above and the saving.
  const sent = "checked" in e.requestInfo().body
  if (!sent && nowChecked === wasChecked && !(nowChecked && remembered)) return
  try {
    // In a transaction, as all that writes a purchase: the lines of a receipt
    // arrive at the same time, and saving an old copy would drop some.
    if (nowChecked && wasChecked && remembered) e.app.runInTransaction((tx) => refreshPurchase(tx, e.record))
    if (sent || nowChecked !== wasChecked) e.app.runInTransaction((tx) => {
      // Someone else may have ticked or unticked it meanwhile: as it is now.
      let item
      try { item = tx.findRecordById("items", e.record.id) } catch (_) { return } // deleted
      if (item.getBool("checked")) logPurchase(tx, item, e.auth ? e.auth.id : "", wasChecked)
      else undoPurchase(tx, item.id, done)
    })
  } catch (err) {
    console.error(`[babelcart/purchases] could not log item ${e.record.id}:`, err)
  }
}, "items")

onRecordAfterCreateSuccess((e) => {
  const price = e.record.getFloat("price_value")
  if (price) {
    try {
      e.app.runInTransaction((app) => {
        // Written before ticking it: logPurchase takes it then. (Without the
        // item, it has left the list already bought.)
        let item = null
        try { item = app.findRecordById("items", e.record.getString("item_id")) } catch (_) { /* gone */ }
        const rows = item && !item.getBool("checked") ? [] : app.findRecordsByFilter("purchases", "item_id = {:id}", "-bought_at", 1, 0, { id: e.record.getString("item_id") })
        // What a receipt says was paid isn't changed by the price of another store.
        const paid = !e.record.getString("bought_at") && app.countRecords("item_prices", $dbx.exp("item_id = {:id} AND bought_at != ''", { id: e.record.getString("item_id") })) > 0
        // With a receipt, its lines say it (below).
        if (rows.length && !paid && !(rows[0].getString("receipt") && e.record.getString("bought_at"))) {
          require(`${__hooks}/lib/purchases.js`).setPrice(rows[0], e.record)
          app.save(rows[0])
        }
      })
    } catch (err) {
      console.error(`[babelcart/purchases] could not set the price for item ${e.record.getString("item_id")}:`, err)
    }
  }
  e.next()
}, "item_prices")

// The lines of a receipt: what each purchase was, and how much in all.
onRecordAfterCreateSuccess((e) => {
  try {
    e.app.runInTransaction((tx) => require(`${__hooks}/lib/purchases.js`).addReceiptLine(tx, e.record))
  } catch (err) {
    console.error(`[babelcart/purchases] could not add the receipt line ${e.record.id}:`, err)
  }
  e.next()
}, "receipt_items")

// Taken back right after adding it (later, what was bought stays in the log).
onRecordDeleteRequest((e) => {
  const recent = Date.now() - new Date(e.record.getString("created_at").replace(" ", "T")).getTime() < 36e5
  e.next()
  if (!recent) return
  try {
    e.app.runInTransaction((tx) => require(`${__hooks}/lib/purchases.js`).dropReceipt(tx, e.record))
  } catch (err) {
    console.error(`[babelcart/purchases] could not take back the receipt ${e.record.id}:`, err)
  }
}, "receipts")

// A price corrected afterwards: the purchase that took it follows.
onRecordUpdate((e) => {
  const before = e.record.original()
  e.next()
  try {
    e.app.runInTransaction((app) => {
      if (before.getString("bought_at") && require(`${__hooks}/lib/purchases.js`).correctLine(app, before, e.record)) return
      const rows = app.findRecordsByFilter("purchases", "item_id = {:id} && price > 0", "-bought_at", 1, 0, { id: e.record.getString("item_id") })
      if (!rows.length) return
      const { setPrice } = require(`${__hooks}/lib/purchases.js`)
      const was = [rows[0].getFloat("price"), rows[0].getString("currency")]
      setPrice(rows[0], before)
      if (rows[0].getFloat("price") !== was[0] || rows[0].getString("currency") !== was[1]) return // it has another one
      setPrice(rows[0], e.record)
      app.save(rows[0])
    })
  } catch (err) {
    console.error(`[babelcart/purchases] could not correct the price for item ${e.record.getString("item_id")}:`, err)
  }
}, "item_prices")

// A deleted list leaves its purchases in their buyers' statistics, but not
// the photos: nobody can see them there and they'd never be cleaned up.
onRecordDelete((e) => {
  try {
    e.app.db().newQuery("UPDATE purchases SET photo = '' WHERE list_id = {:list}").bind({ list: e.record.id }).execute()
  } catch (err) {
    console.error("[babelcart/purchases] could not drop the photos of list " + e.record.id + ":", err)
  }
  e.next()
}, "lists")

cronAdd("babelcart_clear_bought", "15 * * * *", () => {
  const { clearBought } = require(`${__hooks}/lib/purchases.js`)
  try {
    const n = clearBought($app, new Date())
    if (n) console.log(`[babelcart/purchases] cleared ${n} bought items`)
  } catch (err) {
    console.error("[babelcart/purchases] clear bought failed:", err)
  }
})
