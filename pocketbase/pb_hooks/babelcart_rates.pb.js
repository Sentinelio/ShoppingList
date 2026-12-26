/// <reference path="../pb_data/types.d.ts" />

// BabelCart — exchange rates (migration 1792540018). A price keeps the day it
// was written, and with it what it was worth in every other currency.

// Never what the phone says; and without rates the price is saved all the same
// (it gets those of its day later, below).
onRecordCreate((e) => {
  let day = ""
  if (e.record.getFloat("price_value") > 0) {
    try { day = require(`${__hooks}/lib/rates.js`).latestDay(e.app) } catch (err) { console.error("[babelcart/rates]", err) }
  }
  e.record.set("rate_day", day)
  e.next()
}, "item_prices")

onRecordUpdateRequest((e) => {
  const before = e.record.original()
  let day = before.getString("rate_day")
  // Another price: with today's rates.
  if (e.record.getFloat("price_value") !== before.getFloat("price_value") || e.record.getString("currency") !== before.getString("currency")) {
    try { day = require(`${__hooks}/lib/rates.js`).latestDay(e.app) } catch (err) { day = ""; console.error("[babelcart/rates]", err) }
  }
  e.record.set("rate_day", day)
  e.next()
}, "item_prices")

// The bank publishes on working days around noon.
cronAdd("babelcart_rates", "25 * * * *", () => {
  const { ratesOf, fillMissing } = require(`${__hooks}/lib/rates.js`)
  try {
    ratesOf($app)
    const n = fillMissing($app)
    if (n) console.log(`[babelcart/rates] ${n} prices got the rates of their day`)
  } catch (err) {
    console.error("[babelcart/rates] could not read the exchange rates:", err)
  }
})
