// What each currency is worth, from the National Bank of Poland (free, no key,
// about 150 currencies): { EUR: 4.26, PLN: 1, … }, in zlotys per unit.

const NBP = "https://api.nbp.pl/api/exchangerates/tables/"
const iso = (ms) => new Date(ms).toISOString().slice(0, 10)

function fetchTable(table, range) {
  const res = $http.send({ url: NBP + table + "/" + range + "?format=json", timeout: 6,
    // It turns away requests that don't say what they are.
    headers: { "User-Agent": "currency-rates/1.0", "Accept": "application/json" } })
  if (res.statusCode !== 200 || !Array.isArray(res.json) || !res.json.length) throw new Error("NBP table " + table + ": " + res.statusCode)
  return res.json[res.json.length - 1]
}

// The rates in force on `date` ("YYYY-MM-DD"; none: now), saved if they are new.
// Returns their day.
function ratesOf(app, date) {
  let day, rates
  if ($os.getenv("BABELCART_DRY_RUN") === "1") {
    day = date || iso(Date.now())
    rates = { PLN: 1, EUR: 4, USD: 3.5, GBP: 5 }
  } else {
    // Not every day has a table (weekends, holidays); B comes out once a week.
    const range = date ? iso(new Date(date).getTime() - 12 * 864e5) + "/" + date + "/" : ""
    const main = fetchTable("A", range)
    day = main.effectiveDate
    if (find(app, day)) return day
    rates = { PLN: 1 }
    let rest = { rates: [] }
    try { rest = fetchTable("B", range) } catch (err) { console.warn("[babelcart/rates] only the main currencies:", err) }
    for (const r of rest.rates.concat(main.rates)) if (r.mid > 0) rates[r.code] = r.mid
  }
  if (find(app, day)) return day
  const row = new Record(app.findCollectionByNameOrId("exchange_rates"))
  row.set("day", day)
  row.set("rates", rates)
  app.save(row)
  return day
}

function find(app, day) {
  return app.findRecordsByFilter("exchange_rates", "day = {:day}", "", 1, 0, { day: day }).length > 0
}

// The newest day there is ("" if the bank has never answered).
function latestDay(app) {
  const rows = app.findRecordsByFilter("exchange_rates", "id != ''", "-day", 1, 0)
  return rows.length ? rows[0].getString("day") : ""
}

// Prices written before there were rates (or while the bank didn't answer) get
// the ones of their day. A few at a time.
function fillMissing(app) {
  let n = 0
  for (const [table, price, when] of [["item_prices", "price_value", "created_at"], ["purchases", "price", "bought_at"]]) {
    const days = {}
    for (const r of app.findRecordsByFilter(table, price + " > 0 && rate_day = ''", "-" + when, 100, 0)) {
      const date = r.getString(when).slice(0, 10)
      if (!(date in days)) {
        if (Object.keys(days).length >= 10) continue
        try { days[date] = ratesOf(app, date) } catch (err) { days[date] = ""; console.warn("[babelcart/rates] " + date + ":", err) }
      }
      if (!days[date]) continue
      // By hand: saving it would send it to every phone as a new change.
      app.db().newQuery("UPDATE " + table + " SET rate_day = {:day} WHERE id = {:id}").bind({ day: days[date], id: r.id }).execute()
      n++
    }
  }
  return n
}

module.exports = { ratesOf, latestDay, fillMissing }
