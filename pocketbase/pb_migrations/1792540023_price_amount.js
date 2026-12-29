/// <reference path="../pb_data/types.d.ts" />

// Additive only. What a price is for: "6.83 for 0.805 kg".
// · qty, unit: how much price_value pays for. Empty: not known (one piece).
// · unit_price: the price per unit printed on the receipt.
// · bought_at: the receipt's date; only in prices that come from one.
// The prices already added from receipts get theirs from the lines kept of
// each receipt, when there is no doubt. Nothing that existed is changed.

migrate((app) => {
  const prices = app.findCollectionByNameOrId("item_prices");
  prices.fields.add(new NumberField({ name: "qty", min: 0 }));
  prices.fields.add(new TextField({ name: "unit", max: 20 }));
  prices.fields.add(new NumberField({ name: "unit_price", min: 0 }));
  prices.fields.add(new DateField({ name: "bought_at" }));
  app.save(prices);

  const time = (r) => new Date(r.getString("created_at").replace(" ", "T")).getTime();
  for (const receipt of app.findRecordsByFilter("receipts", "id != ''", "", 0, 0)) {
    const lines = app.findRecordsByFilter("receipt_items", "receipt_id = {:id} && qty > 0 && total_price > 0", "", 0, 0, { id: receipt.id });
    const rows = app.findRecordsByFilter("item_prices", "list_id = {:list} && price_value > 0 && store = {:store}", "", 0, 0, { list: receipt.getString("list_id"), store: receipt.getString("store") });
    for (const row of rows) {
      // Written together, for the same product (or, if it has left the list,
      // the only amount that price can be for).
      const near = lines.filter((l) => l.getFloat("total_price") === row.getFloat("price_value") && Math.abs(time(l) - time(row)) < 60000);
      const own = near.filter((l) => l.getString("matched_item_id") && l.getString("matched_item_id") === row.getString("item_id"));
      const found = own.length ? own : near.filter((l) => !l.getString("matched_item_id"));
      if (!found.length || found.some((l) => l.getFloat("qty") !== found[0].getFloat("qty") || l.getString("unit") !== found[0].getString("unit"))) continue;
      app.db().newQuery("UPDATE item_prices SET qty = {:qty}, unit = {:unit}, unit_price = {:each}, bought_at = {:at} WHERE id = {:id}").bind({
        id: row.id, qty: found[0].getFloat("qty"), unit: found[0].getString("unit"), each: found[0].getFloat("unit_price"),
        at: receipt.getString("receipt_date") || receipt.getString("created_at"),
      }).execute();
    }
  }
}, (app) => {
  const prices = app.findCollectionByNameOrId("item_prices");
  for (const f of ["qty", "unit", "unit_price", "bought_at"]) prices.fields.removeByName(f);
  app.save(prices);
});
