/// <reference path="../pb_data/types.d.ts" />

// Additive only.
// · exchange_rates: what each currency was worth, one row per day, never
//   changed afterwards. Written only by the server (pb_hooks/lib/rates.js).
// · item_prices / purchases.rate_day: the day whose rates count for that
//   price, so what it was in someone's own currency never changes.
// · users.home_currency: the currency a person thinks in ("" = the app guesses).

migrate((app) => {
  const SIGNED_IN = "@request.auth.id != ''";
  app.save(new Collection({
    type: "base",
    name: "exchange_rates",
    listRule: SIGNED_IN,
    viewRule: SIGNED_IN,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "day", required: true, pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      { type: "json", name: "rates", maxSize: 20000 },
      { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_exchange_rates_day ON exchange_rates (day)"],
  }));
  for (const [table, name, max] of [["item_prices", "rate_day", 10], ["purchases", "rate_day", 10], ["users", "home_currency", 3]]) {
    const c = app.findCollectionByNameOrId(table);
    if (c.fields.getByName(name)) continue;
    c.fields.add(new TextField({ name, max }));
    app.save(c);
  }
}, (app) => {
  for (const [table, name] of [["item_prices", "rate_day"], ["purchases", "rate_day"], ["users", "home_currency"]]) {
    const c = app.findCollectionByNameOrId(table);
    c.fields.removeByName(name);
    app.save(c);
  }
  app.delete(app.findCollectionByNameOrId("exchange_rates"));
});
