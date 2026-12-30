// The average price of some basic foods in Poland, from its statistics office
// (GUS, "Retail prices of foodstuffs"): monthly, free, no key. Its data may be
// reused as long as the source is given (stat.gov.pl/en/copyright).

const API = "https://api-dbw.stat.gov.pl/api/1.1.0/variable/variable-data-section?id-zmienna=303&id-przekroj=740&ilosc-na-stronie=50&lang=en"
const POLAND = 33617, JANUARY = 247
const note = (en, es, pl, de, fr, pt, nl) => ({ en, es, pl, de, fr, pt, nl })

// Its product number → our products, what the price is for, and what it
// measures when our name doesn't say it. Only what is clearly the same.
const PRODUCTS = {
  5967449: [["bread"], 0.5, "kg", note("wheat and rye", "de trigo y centeno", "pszenno-żytni", "Weizen-Roggen", "blé et seigle", "de trigo e centeio", "tarwe en rogge")],
  5967450: [["flour", "all-purpose flour"], 1, "kg", note("wheat", "de trigo", "pszenna", "Weizen", "de blé", "de trigo", "tarwe")],
  5967451: [["pearl barley"], 0.5, "kg"],
  5967455: [["pork loin"], 1, "kg", note("with bone", "con hueso", "z kością", "mit Knochen", "avec os", "com osso", "met bot")],
  5967456: [["whole chicken", "chicken"], 1, "kg", note("whole", "entero", "cały", "ganz", "entier", "inteiro", "heel")],
  5967458: [["cooked ham", "ham"], 1, "kg", note("cooked, pork", "cocido, de cerdo", "gotowana, wieprzowa", "gekocht, vom Schwein", "cuit, de porc", "cozido, de porco", "gekookt, varkensvlees")],
  5967461: [["smoked sausage"], 1, "kg"],
  5967462: [["hake"], 1, "kg", note("frozen fillets", "filetes congelados", "filety mrożone", "Filets, tiefgekühlt", "filets surgelés", "filetes congelados", "diepvriesfilets")],
  5967463: [["milk", "whole milk", "uht milk", "sterilised milk"], 1, "L", note("long-life, 3–3.5% fat", "de larga duración, 3-3,5 % de grasa", "sterylizowane, 3–3,5% tłuszczu", "haltbar, 3–3,5 % Fett", "longue conservation, 3–3,5 % de MG", "de longa duração, 3–3,5 % de gordura", "lang houdbaar, 3–3,5% vet")],
  5967464: [["cottage cheese", "quark"], 1, "kg", note("semi-fat twaróg", "twaróg semigraso", "twaróg półtłusty", "Twaróg, halbfett", "twaróg demi-écrémé", "twaróg meio-gordo", "halfvolle twaróg")],
  5967465: [["egg", "eggs"], 1, "x"],
  5967467: [["butter"], 200, "g", note("about 82.5% fat", "82,5 % de grasa aprox.", "ok. 82,5% tłuszczu", "ca. 82,5 % Fett", "env. 82,5 % de MG", "cerca de 82,5 % de gordura", "ca. 82,5% vet")],
  5967468: [["rapeseed oil"], 1, "L"],
  5967469: [["orange", "oranges"], 1, "kg"],
  5967470: [["apple", "apples"], 1, "kg"],
  5967472: [["beetroot", "beetroots"], 1, "kg"],
  5967473: [["carrot", "carrots"], 1, "kg"],
  5967474: [["onion", "onions", "yellow onion"], 1, "kg"],
  5967475: [["potato", "potatoes"], 1, "kg"],
  5967476: [["sugar", "white sugar"], 1, "kg", note("white", "blanco", "biały", "weiß", "blanc", "branco", "wit")],
  5967477: [["apple juice"], 1, "L"],
}

const latest = (app, country) => app.findRecordsByFilter("official_prices", "country = {:c}", "-month", 1, 0, { c: country })[0]

// { product number: price } of a month, or null if it isn't out yet.
function fetchMonth(year, month) {
  if ($os.getenv("BABELCART_DRY_RUN") === "1") return { 5967473: 3.37, 5967467: 6.1, 5967465: 1.16 }
  const prices = {}
  for (let page = 0, pages = 1; page < pages && page < 20; page++) {
    const res = $http.send({ url: `${API}&id-rok=${year}&id-okres=${JANUARY + month - 1}&numer-strony=${page}`, timeout: 20, headers: { "User-Agent": "average-prices/1.0", "Accept": "application/json" } })
    if (res.statusCode === 404 && !page) return null
    if (res.statusCode !== 200 || !res.json || !Array.isArray(res.json.data)) throw new Error("GUS: " + res.statusCode)
    pages = res.json["page-count"]
    // The whole country comes first, then its regions. 0: no price that month.
    const rows = res.json.data.filter((r) => r["id-pozycja-1"] === POLAND)
    for (const r of rows) if (PRODUCTS[r["id-pozycja-2"]] && r.wartosc > 0) prices[r["id-pozycja-2"]] = r.wartosc
    if (!rows.length) break
  }
  if (Object.keys(prices).length < 10) throw new Error("GUS: only " + Object.keys(prices).length + " prices")
  return prices
}

// Saves the newest month there is, if it isn't saved. Returns it, or "".
function update(app, now) {
  const last = latest(app, "PL")
  for (let back = 1; back <= 4; back++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)), month = d.toISOString().slice(0, 7)
    if (last && last.getString("month") >= month) return ""
    const prices = fetchMonth(d.getUTCFullYear(), d.getUTCMonth() + 1)
    if (!prices) continue
    const row = new Record(app.findCollectionByNameOrId("official_prices"))
    row.set("country", "PL")
    row.set("month", month)
    row.set("prices", prices)
    app.save(row)
    return month
  }
  return ""
}

// The average price of a product in the country of the list, or null.
function averageOf(app, list, me, key) {
  if ((list.getString("country") || me.getString("country")) !== "PL") return null
  const id = Object.keys(PRODUCTS).filter((n) => PRODUCTS[n][0].indexOf(key) >= 0)[0], row = id && latest(app, "PL")
  if (!row) return null
  const price = JSON.parse(toString(row.get("prices")))[id]
  if (!price) return null
  const [, qty, unit, what] = PRODUCTS[id]
  return { month: row.getString("month"), price, currency: "PLN", qty, unit, note: what || {} }
}

module.exports = { update, averageOf, latest }
