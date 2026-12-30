/// <reference path="../pb_data/types.d.ts" />

// BabelCart — what a product costs in each shop, for everybody (lib/shared_prices.js).

// { list_id, key } → { prices }: those of the product (its product_key) in the
// country of that list.
routerAdd("POST", "/api/babelcart/prices", (e) => {
  const body = e.requestInfo().body || {}
  const list = require(`${__hooks}/lib/accounts.js`).listOf($app, body.list_id, e.auth.id)
  return e.json(200, { prices: require(`${__hooks}/lib/shared_prices.js`).pricesOf($app, list, e.auth, String(body.key || "").trim().toLowerCase().slice(0, 300)) })
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))
