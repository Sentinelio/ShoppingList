// The prices of a product written by anyone, in the country of a list.
// · Of my lists: all of them, with the name of who wrote each.
// · Of the rest: only those of a receipt, one per person, shop and week, and
//   never whose they are nor the time, nor how much they bought, nor any
//   text they typed.
const DAYS = 180, MAX = 100

function pbDate(ms) {
  return new Date(ms).toISOString().replace("T", " ")
}

function parse(record, field, none) {
  try { return JSON.parse(toString(record.get(field))) || none } catch (_) { return none }
}

function pricesOf(app, list, me, key) {
  if (!key) return []
  const country = list.getString("country") || me.getString("country")
  const lists = {}, people = {}
  const find = (kept, table, id) => {
    if (!(id in kept)) { try { kept[id] = app.findRecordById(table, id) } catch (_) { kept[id] = null } }
    return kept[id]
  }
  const seen = {}, out = []
  for (const p of app.findRecordsByFilter("item_prices", "product_key = {:key} && price_value > 0 && store != '' && created_at >= {:since}", "-created_at", 1000, 0, { key: key, since: pbDate(Date.now() - DAYS * 864e5) })) {
    if (out.length >= MAX) break
    const home = find(lists, "lists", p.getString("list_id"))
    if (!home) continue
    const by = p.getString("added_by"), who = by ? find(people, "users", by) : null
    if ((home.getString("country") || (who ? who.getString("country") : "")) !== country) continue
    const at = p.getString("bought_at") || p.getString("created_at"), mine = home.getStringSlice("active_members").indexOf(me.id) >= 0
    const row = {
      store: p.getString("store").slice(0, 60), price: p.getFloat("price_value"), currency: p.getString("currency") || "EUR", qty: p.getFloat("qty"), unit: p.getString("unit").slice(0, 20), each: p.getFloat("unit_price"),
      receipt: p.getString("bought_at") !== "", kind: {}, here: home.id === list.id, at: mine ? at : at.slice(0, 10), who: "",
    }
    // Its line of the receipt: what kind it is ("gouda").
    if (row.receipt) {
      for (const b of app.findRecordsByFilter("purchases", "list_id = {:list} && product_key = {:key} && receipt != '' && bought_at = {:at}", "", 5, 0, { list: home.id, key: key, at: p.getString("bought_at") })) {
        const line = parse(b, "lines", []).filter((l) => l.p === row.price && l.q === row.qty)[0]
        if (!line) continue
        row.kind = line.tr || {}
        row.proof = b.getString("receipt")
        if (mine && !Object.keys(row.kind).length && line.n) row.kind = { en: line.n }
        break
      }
    }
    if (mine) {
      row.who = by === me.id ? "me" : p.getString("added_by_name").slice(0, 60)
      row.person = by
    } else {
      if (!row.proof) continue
      const week = Math.floor(new Date(at.replace(" ", "T")).getTime() / (7 * 864e5)), once = [by || home.id, row.store.toLowerCase(), week, row.unit, String(row.kind.en || "").toLowerCase()].join("|")
      if (seen[once]) continue
      seen[once] = true
      // What a kilo or a piece costs, not how much they bought.
      const [per, size] = require(`${__hooks}/lib/purchases.js`).sizeOf(row.unit), qty = row.qty || 1
      row.price = Math.round((row.each && Math.abs(row.each * qty - row.price) < 0.011 ? row.each : row.price / qty) / size * 10000) / 10000
      row.qty = 1
      row.unit = per
      row.each = 0
    }
    delete row.proof
    out.push(row)
  }
  return out
}

module.exports = { pricesOf }
