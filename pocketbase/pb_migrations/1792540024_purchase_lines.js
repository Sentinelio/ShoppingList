/// <reference path="../pb_data/types.d.ts" />

// Additive only. What a receipt says of each purchase:
// · receipt: which one it comes from; store: its shop (kept if the receipt goes).
// · lines: its lines of the receipt ("queso": gouda, camembert...), each
//   { n: name, tr: names by language, q, u: how much, e: price of each, p: paid }.
//   The purchase's price is the sum of them.
// The receipts already saved are added to their purchases (until now only one
// line counted), and get the time printed on them: it had been taken for UTC.

migrate((app) => {
  const purchases = app.findCollectionByNameOrId("purchases");
  purchases.fields.add(new TextField({ name: "receipt", max: 30 }));
  purchases.fields.add(new TextField({ name: "store", max: 200 }));
  purchases.fields.add(new JSONField({ name: "lines", maxSize: 200000 }));
  purchases.indexes = purchases.indexes.concat(["CREATE INDEX idx_purchases_receipt ON purchases (receipt)"]);
  app.save(purchases);

  const time = (s) => new Date(String(s).replace(" ", "T")).getTime();
  const words = (s) => String(s || "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 2);
  const utc = (ms) => new Date(ms).toISOString().replace("T", " ");
  const db = (sql, params) => app.db().newQuery(sql).bind(params).execute();

  for (const receipt of app.findRecordsByFilter("receipts", "id != ''", "created_at", 0, 0)) {
    let raw = {};
    try { raw = JSON.parse(toString(receipt.get("raw_json"))) || {}; } catch (_) { /* none */ }
    const list = receipt.getString("list_id"), saved = time(receipt.getString("created_at")), was = receipt.getString("receipt_date");
    let printed = was ? time(was) : saved;
    if (was && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(raw.date || "") && was.slice(0, 16) === raw.date.replace("T", " ").slice(0, 16)) {
      printed = new Date(raw.date).getTime();
      db("UPDATE receipts SET receipt_date = {:at} WHERE id = {:id}", { at: utc(printed), id: receipt.id });
      db("UPDATE item_prices SET bought_at = {:at} WHERE list_id = {:list} AND bought_at = {:was}", { at: utc(printed), list: list, was: was });
    }
    if (printed > saved) printed = saved;

    // The product of each line: the price written with it says it, also when
    // the product has already left the list.
    const prices = app.findRecordsByFilter("item_prices", "list_id = {:list} && price_value > 0 && store = {:store}", "created_at", 0, 0, { list: list, store: receipt.getString("store") })
      .filter((p) => time(p.getString("created_at")) >= saved - 1000 && time(p.getString("created_at")) < saved + 120000);
    const used = {}, groups = {};
    for (const line of app.findRecordsByFilter("receipt_items", "receipt_id = {:id}", "created_at", 0, 0, { id: receipt.id })) {
      const paid = line.getFloat("total_price"), read = (raw.lines || []).filter((l) => l.raw_name === line.getString("raw_name") && (l.total_price || 0) === paid)[0] || {};
      const tr = read.translations || {}, item = line.getString("matched_item_id"), name = words(tr.en);
      const score = (p) => (item && p.getString("item_id") === item ? 100 : 0) + words(p.getString("product_key")).filter((w) => name.indexOf(w) >= 0).length;
      const price = prices.filter((p) => !used[p.id] && p.getFloat("price_value") === paid && p.getFloat("qty") === line.getFloat("qty")).sort((a, b) => score(b) - score(a))[0];
      if (!price) continue;
      used[price.id] = true;
      const own = app.findRecordsByFilter("purchases", "list_id = {:list} && product_key = {:key} && (receipt = '' || receipt = {:id})", "-created_at", 0, 0, { list: list, key: price.getString("product_key"), id: receipt.id })
        .filter((p) => time(p.getString("created_at")) < saved + 120000 && Math.abs(time(p.getString("bought_at")) - printed) < 3 * 864e5);
      const purchase = own.filter((p) => !groups[p.id] && p.getFloat("price") === paid)[0] || own[0];
      if (!purchase) continue;
      const g = groups[purchase.id] = groups[purchase.id] || { row: purchase, lines: [] };
      g.lines.push({ n: line.getString("expanded_name") || line.getString("raw_name"), tr: tr, q: line.getFloat("qty"), u: line.getString("unit"), e: line.getFloat("unit_price"), p: paid });
    }
    for (const id of Object.keys(groups)) {
      const { row, lines } = groups[id], same = lines.every((l) => l.u === lines[0].u);
      db("UPDATE purchases SET receipt = {:receipt}, store = {:store}, lines = {:lines}, price = {:price}, currency = {:currency}, qty = {:qty}, unit = {:unit}, bought_at = {:at} WHERE id = {:id}", {
        id: id, receipt: receipt.id, store: receipt.getString("store"), lines: JSON.stringify(lines),
        price: Math.round(lines.reduce((s, l) => s + l.p * 100, 0)) / 100, currency: receipt.getString("currency") || row.getString("currency"),
        qty: same ? String(Math.round(lines.reduce((s, l) => s + l.q, 0) * 1000) / 1000 || "") : "", unit: same ? lines[0].u : "", at: utc(printed),
      });
    }
  }
}, (app) => {
  const purchases = app.findCollectionByNameOrId("purchases");
  purchases.indexes = purchases.indexes.filter((i) => i.indexOf("idx_purchases_receipt") < 0);
  for (const f of ["receipt", "store", "lines"]) purchases.fields.removeByName(f);
  app.save(purchases);
});
