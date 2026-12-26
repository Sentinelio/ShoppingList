// Products typed with a name the dictionary doesn't have. They are added as
// typed and noted here (name, language and how many times — never who), to be
// translated later, all together, in a catalog pack (Admin → Catalog →
// Import). When the entry arrives, the products already in lists get it too.

const MAX_LENGTH = 80
const MAX_ROWS = 5000
// New words one person can add to the registry in a day.
const DAILY_NEW = 60
// Products translated at once for one waiting word.
const MAX_AT_ONCE = 300

// What is on the packets, by the list's country. Others: nothing.
const COUNTRY_LANGS = {
  pl: ["PL"], de: ["DE", "AT", "CH"], fr: ["FR", "BE", "LU"], it: ["IT"], nl: ["NL"], pt: ["PT", "BR"],
  es: ["ES", "MX", "AR", "CO", "CL", "PE", "EC", "VE", "UY", "PY", "BO", "CR", "PA", "GT", "HN", "SV", "NI", "DO", "CU", "PR"],
}

function pendingKey(name) {
  return String(name || "").trim().replace(/\s+/g, " ").replace(/\s+%/g, "%").toLowerCase()
}

function parse(value) {
  try { return JSON.parse(toString(value)) || {} } catch (_) { return {} }
}

// Added as typed: at most the typed language and English, both with the very
// text. Returns that language, or "" when the product has real names.
function typedLang(original, translations) {
  const key = pendingKey(original)
  const langs = Object.keys(translations)
  if (!key || langs.length > 2 || langs.some((l) => pendingKey(translations[l]) !== key)) return ""
  return langs.filter((l) => l !== "en")[0] || "en"
}

function shelfLang(app, listId) {
  let country = ""
  try {
    const list = app.findRecordById("lists", listId)
    // Lists made before they had a country: their creator's, as in the app.
    country = (list.getString("country") || app.findRecordById("users", list.getString("created_by")).getString("country")).toUpperCase()
  } catch (_) { /* no list, or nobody's */ }
  for (const l of Object.keys(COUNTRY_LANGS)) if (COUNTRY_LANGS[l].indexOf(country) >= 0) return l
  return ""
}

// Everything an entry is called: [language, compared name]. Its key only
// when it is the English name (else nobody knows its language).
function namesOf(entry) {
  const names = parse(entry.get("translations")), aliases = parse(entry.get("aliases"))
  const called = Object.keys(names).map((l) => [l.split("-")[0], pendingKey(names[l])])
  for (const l of Object.keys(aliases)) if (Array.isArray(aliases[l])) for (const n of aliases[l]) called.push([l, pendingKey(n)])
  return called.filter((c) => c[1])
}

// Whether `key`, typed in `lang`, means that entry: 2 = it has that name in
// that language (the word stays as typed), 1 = in English or in the language
// of the shop's country, from 5 letters up ("bulion" with the app in Spanish;
// short words mean different things: "pan", "gift"), 0 = no.
function meaning(called, key, lang, shelf) {
  if (called.some((c) => c[0] === lang && c[1] === key)) return 2
  return key.length >= 5 && called.some((c) => c[1] === key && (c[0] === "en" || c[0] === shelf)) ? 1 : 0
}

function namesFor(names, original, lang, means) {
  return means === 2 ? Object.assign({}, names, { [lang]: String(original).trim() }) : names
}

// Phones keep their copy of the dictionary for hours: a product added or
// renamed as typed gets here the names the dictionary has by now, before it
// is saved, so that everybody sees it translated from the start.
function translateKnown(app, record) {
  const original = record.getString("original"), lang = typedLang(original, parse(record.get("translations")))
  const key = pendingKey(original)
  if (!lang || key.length < 2 || key.length > MAX_LENGTH) return
  // Looked for whole, between its quotes. SQLite's LOWER only knows plain
  // letters, so the usual ways of writing it are tried and compared here.
  const words = key.split(" ").map((w) => w.charAt(0).toUpperCase() + w.slice(1))
  const ways = [key, key.charAt(0).toUpperCase() + key.slice(1), words.join(" "), key.toUpperCase(), original.trim()]
    .filter((w, i, all) => all.indexOf(w) === i)
  const params = {}
  const where = ways.map((w, i) => { params["w" + i] = JSON.stringify(w); return `instr(t, {:w${i}}) OR instr(low, LOWER({:w${i}}))` }).join(" OR ")
  const found = arrayOf(new DynamicModel({ id: "" }))
  app.db().newQuery(`SELECT id FROM (SELECT id, t, LOWER(t) AS low FROM (SELECT id, translations || COALESCE(aliases, '') AS t FROM dictionary)) WHERE ${where} LIMIT 50`).bind(params).all(found)
  const shelf = shelfLang(app, record.getString("list_id"))
  let best = null, means = 0
  for (const f of found) {
    const entry = app.findRecordById("dictionary", f.id)
    const m = Object.keys(parse(entry.get("translations"))).length >= 3 ? meaning(namesOf(entry), key, lang, shelf) : 0
    if (m > means) { best = entry; means = m }
  }
  if (!best) return
  record.set("translations", namesFor(parse(best.get("translations")), original, lang, means))
  if ((record.getString("category") || "other") === "other") record.set("category", best.getString("category") || "other")
}

// One more new word from this person today? (In memory: a restart starts again.)
function mayAdd(uid) {
  if (!uid) return true
  const day = new Date().toISOString().slice(0, 10)
  let n = 0
  $app.store().setFunc("pending_words:" + uid, (old) => {
    const prev = String(old || "").split("|")
    n = prev[0] === day ? Number(prev[1]) || 0 : 0
    return day + "|" + (n + 1)
  })
  return n < DAILY_NEW
}

function notePending(app, original, translations, uid) {
  const lang = typedLang(original, translations)
  const key = pendingKey(original)
  if (!lang || key.length < 2 || key.length > MAX_LENGTH) return
  // In one step: several people can add the same word at once.
  const seen = () => app.db().newQuery("UPDATE pending_products SET times = times + 1 WHERE `key` = {:key} AND lang = {:lang}")
    .bind({ key: key, lang: lang }).execute().rowsAffected() > 0
  if (seen() || !mayAdd(uid)) return
  if (app.countRecords("pending_products") >= MAX_ROWS) {
    // Full: the oldest word typed only once makes room.
    app.db().newQuery("DELETE FROM pending_products WHERE id IN (SELECT id FROM pending_products WHERE times <= 1 AND ignored = FALSE ORDER BY created_at LIMIT 1)").execute()
    if (app.countRecords("pending_products") >= MAX_ROWS) return
  }
  const row = new Record(app.findCollectionByNameOrId("pending_products"))
  row.set("key", key)
  row.set("name", String(original).trim())
  row.set("lang", lang)
  row.set("times", 1)
  try { app.save(row) } catch (err) { if (!seen()) throw err }
}

// A dictionary entry was added or changed: the products waiting for it get
// its names.
function resolvePending(app, entry) {
  const names = parse(entry.get("translations"))
  if (Object.keys(names).length < 3) return 0
  const called = namesOf(entry)
  const keys = called.map((c) => c[1]).filter((k, i, all) => all.indexOf(k) === i)
  let done = 0
  for (let from = 0; from < keys.length; from += 50) {
    const params = {}
    const where = keys.slice(from, from + 50).map((k, i) => { params["k" + i] = k; return "key = {:k" + i + "}" }).join(" || ")
    for (const row of app.findRecordsByFilter("pending_products", where, "", 0, 0, params)) {
      // Some left: products in another country's list, where the word may
      // mean something else, or too many for once.
      if (translateEverywhere(app, row.getString("key"), row.getString("lang"), names, called, entry.getString("category") || "other")) continue
      app.delete(row)
      done++
    }
  }
  return done
}

// Returns how many products with that name stay as they are.
function translateEverywhere(app, key, lang, names, called, category) {
  const shelves = {}
  let left = 0, room = MAX_AT_ONCE
  const untranslated = (table) => {
    const found = arrayOf(new DynamicModel({ id: "", list_id: "", original: "", translations: "" }))
    app.db().newQuery(`SELECT id, COALESCE(list_id, '') AS list_id, original, COALESCE(translations, '{}') AS translations FROM ${table} WHERE (SELECT count(*) FROM json_each(${table}.translations)) <= 2`).all(found)
    const out = []
    for (const r of found) {
      if (pendingKey(r.original) !== key || typedLang(r.original, parse(r.translations)) !== lang) continue
      if (!(r.list_id in shelves)) shelves[r.list_id] = shelfLang(app, r.list_id)
      const means = meaning(called, key, lang, shelves[r.list_id])
      if (!means || room <= 0) { left++; continue }
      room--
      out.push({ id: r.id, list_id: r.list_id, original: r.original, names: namesFor(names, r.original, lang, means) })
    }
    return out
  }
  // Products in lists: a normal save, so open apps see it and the product's
  // memory follows its new name (babelcart_product_memory.pb.js).
  for (const r of untranslated("items")) {
    const item = app.findRecordById("items", r.id)
    item.set("translations", r.names)
    if ((item.getString("category") || "other") === "other") item.set("category", category)
    app.save(item)
  }
  // Purchases of products no longer in the list, with what is remembered of
  // them there.
  const lists = {}
  for (const r of untranslated("purchases")) {
    const oldKey = String(r.original).trim().toLowerCase()
    const newKey = String(r.names.en || r.original).trim().toLowerCase()
    app.db().newQuery("UPDATE purchases SET product_key = {:new}, translations = {:tr}, category = CASE WHEN category IN ('', 'other') THEN {:cat} ELSE category END WHERE id = {:id}")
      .bind({ new: newKey, tr: JSON.stringify(r.names), cat: category, id: r.id }).execute()
    if (r.list_id) lists[r.list_id + "|" + oldKey] = [r.list_id, oldKey, newKey]
  }
  for (const k of Object.keys(lists)) {
    for (const table of ["item_comments", "item_history", "item_prices"]) {
      app.db().newQuery(`UPDATE ${table} SET product_key = {:new} WHERE list_id = {:list} AND product_key = {:old}`)
        .bind({ new: lists[k][2], list: lists[k][0], old: lists[k][1] }).execute()
    }
  }
  return left
}

module.exports = { pendingKey, typedLang, notePending, translateKnown, resolvePending, parse, MAX_ROWS }
