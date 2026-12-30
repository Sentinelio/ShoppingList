/// <reference path="../pb_data/types.d.ts" />

// Additive only.
// · official_prices: the average prices a statistics office publishes, one row
//   per country and month ({ its product number: price }). Written and read
//   only by the server (pb_hooks/lib/official_prices.js).

migrate((app) => {
  app.save(new Collection({
    type: "base",
    name: "official_prices",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "country", required: true, max: 2 },
      { type: "text", name: "month", required: true, pattern: "^\\d{4}-\\d{2}$" },
      { type: "json", name: "prices", maxSize: 20000 },
      { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_official_prices_month ON official_prices (country, month)"],
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("official_prices"));
});
