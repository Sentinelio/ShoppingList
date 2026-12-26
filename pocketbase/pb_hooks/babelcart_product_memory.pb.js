/// <reference path="../pb_data/types.d.ts" />

// Product memory (migration 1792540011): comments, history and prices are
// tied to the product in its list, set here from their item so clients
// can't attach them to another list. They outlive the item.
// Each handler runs isolated: shared code is loaded with require() inside it.

onRecordCreate((e) => {
  const { productKey } = require(`${__hooks}/lib/purchases.js`)
  const itemId = e.record.getString("item_id")
  if (itemId) {
    try {
      const item = e.app.findRecordById("items", itemId)
      e.record.set("list_id", item.getString("list_id"))
      e.record.set("product_key", productKey(item).key)
    } catch (_) {
      // No such item: the create rule rejects it anyway.
    }
  }
  e.next()
}, "item_comments", "item_history", "item_prices")

// A product added again gets back its last photo, brand and substitute (from its
// latest purchase in this list), unless the new one brings its own. Only
// the latest purchase counts: a photo the user removed stays removed.
onRecordCreate((e) => {
  const { productKey } = require(`${__hooks}/lib/purchases.js`)
  const needPhoto = !e.record.getString("photo")
  const needBrand = !e.record.getString("brand")
  const needSubstitute = !e.record.getString("substitute")
  if (needPhoto || needBrand || needSubstitute) {
    try {
      const key = productKey(e.record).key
      const listId = e.record.getString("list_id")
      if (key && listId) {
        const rows = e.app.findRecordsByFilter("purchases", "list_id = {:list} && product_key = {:key}", "-bought_at", 1, 0, { list: listId, key: key })
        if (rows.length) {
          if (needPhoto && rows[0].getString("photo")) e.record.set("photo", rows[0].getString("photo"))
          if (needBrand && rows[0].getString("brand")) e.record.set("brand", rows[0].getString("brand"))
          if (needSubstitute && rows[0].getString("substitute")) {
            e.record.set("substitute", rows[0].getString("substitute"))
            e.record.set("substitute_tr", rows[0].get("substitute_tr"))
          }
        }
      }
    } catch (err) {
      console.error("[babelcart/product-memory] could not look up the last photo/brand:", err)
    }
  }
  e.next()
}, "items")

// The product's name changed. Two cases:
// · Its English translation arrived late ("mleko" → "milk", same original):
//   the same product, so all its memory and purchases follow it — unless
//   another item in the list still has the old key.
// · The user renamed it ("Milk" → "Rice"): it's another product now. Only
//   this item's own rows move, and only those since it was last bought as
//   Milk; if it's ticked now, that purchase becomes one of the new product
//   (name, photo, brand). Everything else the list remembers about Milk stays.
// Plain SQL, so the guard below doesn't undo it.
onRecordUpdate((e) => {
  const { productKey } = require(`${__hooks}/lib/purchases.js`)
  const before = e.record.original()
  const oldKey = productKey(before).key
  const renamed = before.getString("original").trim().toLowerCase() !== e.record.getString("original").trim().toLowerCase()
  e.next()
  try {
    const newKey = productKey(e.record).key
    const listId = e.record.getString("list_id")
    if (oldKey && newKey && oldKey !== newKey && listId) {
      const others = renamed ? [] : e.app.findRecordsByFilter("items", "list_id = {:list} && id != {:id}", "", 0, 0, { list: listId, id: e.record.id })
      // This tick's purchase (if any) and the one before it.
      const bought = renamed ? e.app.findRecordsByFilter("purchases", "item_id = {:item}", "-bought_at", 2, 0, { item: e.record.id }) : []
      const current = bought.length && e.record.getBool("checked") ? bought[0] : null
      const earlier = current ? bought[1] : bought[0]
      const ownRowsOnly = renamed || others.some((it) => productKey(it).key === oldKey)
      const where = ownRowsOnly
        ? "item_id = {:item}" + (earlier ? " AND created_at > {:since}" : "")
        : "(list_id = {:list} AND product_key = {:old}) OR item_id = {:item}"
      for (const table of ["item_comments", "item_history", "item_prices"].concat(renamed ? [] : ["purchases"])) {
        e.app.db().newQuery(`UPDATE ${table} SET product_key = {:new} WHERE ${where}`)
          .bind({ new: newKey, old: oldKey, list: listId, item: e.record.id, since: earlier ? earlier.getString("created_at") : "" })
          .execute()
      }
      if (current) {
        e.app.db().newQuery("UPDATE purchases SET product_key = {:new}, original = {:original}, translations = {:tr}, category = {:category}, photo = {:photo}, brand = {:brand} WHERE id = {:id}")
          .bind({
            new: newKey,
            original: e.record.getString("original"),
            tr: JSON.stringify(productKey(e.record).tr),
            category: e.record.getString("category") || "other",
            photo: e.record.getString("photo"),
            brand: e.record.getString("brand"),
            id: current.id,
          })
          .execute()
      }
    }
  } catch (err) {
    console.error("[babelcart/product-memory] could not move the memory to the new name:", err)
  }
}, "items")

// Once set, the list and product never change (the migration's backfill
// fills them in from empty, which is allowed).
onRecordUpdate((e) => {
  const before = e.record.original()
  if (before.getString("list_id")) e.record.set("list_id", before.getString("list_id"))
  if (before.getString("product_key")) e.record.set("product_key", before.getString("product_key"))
  e.next()
}, "item_comments", "item_history", "item_prices")
