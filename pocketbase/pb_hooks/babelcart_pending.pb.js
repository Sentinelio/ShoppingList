/// <reference path="../pb_data/types.d.ts" />

// Products without translation (lib/pending.js). A failure here is logged
// and never blocks adding the product or saving the dictionary entry.
// Each handler runs isolated: shared code is loaded with require() inside it.

// Before the product memory hooks: they need its final name.
onRecordCreate((e) => {
  const { notePending, translateKnown, parse } = require(`${__hooks}/lib/pending.js`)
  try {
    translateKnown(e.app, e.record)
  } catch (err) {
    console.error("[babelcart/pending] could not look a product up:", err)
  }
  e.next()
  try {
    notePending(e.app, e.record.getString("original"), parse(e.record.get("translations")), e.record.getString("added_by"))
  } catch (err) {
    console.error("[babelcart/pending] could not note a product:", err)
  }
}, "items")

// Renamed by hand to something the phone's dictionary doesn't have.
onRecordUpdate((e) => {
  const { notePending, translateKnown, pendingKey, parse } = require(`${__hooks}/lib/pending.js`)
  const renamed = pendingKey(e.record.original().getString("original")) !== pendingKey(e.record.getString("original"))
  if (!renamed) return e.next()
  try {
    translateKnown(e.app, e.record)
  } catch (err) {
    console.error("[babelcart/pending] could not look a renamed product up:", err)
  }
  e.next()
  try {
    notePending(e.app, e.record.getString("original"), parse(e.record.get("translations")), e.record.getString("added_by"))
  } catch (err) {
    console.error("[babelcart/pending] could not note a renamed product:", err)
  }
}, "items")

onRecordAfterCreateSuccess((e) => {
  const { resolvePending } = require(`${__hooks}/lib/pending.js`)
  try {
    resolvePending(e.app, e.record)
  } catch (err) {
    console.error("[babelcart/pending] could not translate the waiting products:", err)
  }
  e.next()
}, "dictionary")

onRecordAfterUpdateSuccess((e) => {
  const { resolvePending } = require(`${__hooks}/lib/pending.js`)
  try {
    resolvePending(e.app, e.record)
  } catch (err) {
    console.error("[babelcart/pending] could not translate the waiting products:", err)
  }
  e.next()
}, "dictionary")
