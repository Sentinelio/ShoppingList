/// <reference path="../pb_data/types.d.ts" />

// BabelCart — "I'll get it" (items.claimed_by, migration 1792540020).
// Each one only signs up (or off) themselves; the first one keeps it. It
// lasts 24 h, by the server's clock. Anyone can still buy the product.
// Each handler runs isolated: shared code is loaded with require() inside it.

onRecordCreateRequest((e) => {
  const { settleClaim } = require(`${__hooks}/lib/claims.js`)
  settleClaim(e.app, e.record, "", "", e.auth ? e.auth.id : "", true)
  e.next()
}, "items")

onRecordUpdateRequest((e) => {
  const { settleClaim } = require(`${__hooks}/lib/claims.js`)
  const before = e.record.original()
  settleClaim(e.app, e.record, before.getString("claimed_by"), before.getString("claimed_at"), e.auth ? e.auth.id : "", "claimed_by" in e.requestInfo().body)
  e.next()
}, "items")

cronAdd("babelcart_claims", "*/10 * * * *", () => {
  const { DAY_MS, pbDate } = require(`${__hooks}/lib/claims.js`)
  try {
    for (const r of $app.findRecordsByFilter("items", "claimed_by != '' && claimed_at < {:since}", "", 500, 0, { since: pbDate(Date.now() - DAY_MS) })) {
      r.set("claimed_by", "")
      r.set("claimed_at", "")
      $app.save(r)
    }
  } catch (err) { console.error("[babelcart/claims]", err) }
})
