/// <reference path="../pb_data/types.d.ts" />

// BabelCart — what a product costs in each shop, for everybody (lib/shared_prices.js).

// { list_id, key } → { prices, average }: those of the product (its
// product_key) in the country of that list, and the official average there.
routerAdd("POST", "/api/babelcart/prices", (e) => {
  const body = e.requestInfo().body || {}, key = String(body.key || "").trim().toLowerCase().slice(0, 300)
  const list = require(`${__hooks}/lib/accounts.js`).listOf($app, body.list_id, e.auth.id)
  let average = null
  try { average = require(`${__hooks}/lib/official_prices.js`).averageOf($app, list, e.auth, key) } catch (err) { console.error("[babelcart/official prices]", err) }
  return e.json(200, { prices: require(`${__hooks}/lib/shared_prices.js`).pricesOf($app, list, e.auth, key), average })
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// A month comes out around the middle of the next one: asked once a day (at
// first, until there is one, three times an hour).
cronAdd("babelcart_official_prices", "10,30,50 * * * *", () => {
  const { update, latest } = require(`${__hooks}/lib/official_prices.js`), now = new Date()
  try {
    if (latest($app, "PL") && !(now.getUTCHours() === 10 && now.getUTCMinutes() < 20)) return
    const month = update($app, now)
    if (month) console.log(`[babelcart/official prices] Poland, ${month}`)
  } catch (err) {
    console.error("[babelcart/official prices] could not read them:", err)
  }
})
