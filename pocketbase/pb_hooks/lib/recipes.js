// Recipes: reading the page of one, and adding up what several ask for.
// Used by babelcart_recipes.pb.js.

const MAX_PAGE = 4 * 1024 * 1024
const MAX_LINES = 80
const MAX_LINE = 500
const MAX_INGREDIENTS = 80
const MAX_RECIPES = 60 // in one list
const DAILY_READS = 60
const DAILY_ADDS = 60
const READS_AT_ONCE = 6
const READS_PER_ADDRESS = 2 // a home, several phones
const READ_MS = 16000

// ── Limits (in memory: a restart starts again) ───────────────────────────

function overDaily(app, what, uid, limit) {
  const day = new Date().toISOString().slice(0, 10)
  let n = 0
  app.store().setFunc(`${what}:${uid}`, (old) => {
    const prev = String(old || "").split("|")
    n = prev[0] === day ? Number(prev[1]) || 0 : 0
    return day + "|" + (n + 1)
  })
  return n >= limit
}

// Runs `read` if there is room for it: one per person, two per address (`ip`),
// a few in all. Each
// place is given up by time too, should one never come back.
function inTurn(app, uid, ip, read) {
  const from = String(ip || "").replace(/[^0-9a-f.:]/gi, "").slice(0, 45)
  const now = Date.now()
  let mine = ""
  app.store().setFunc("recipe_reading", (old) => {
    const busy = String(old || "").split(",").filter((x) => x && Number(x.split("@")[1]) > now)
    if (busy.length >= READS_AT_ONCE || busy.some((x) => x.split("@")[0] === uid) || (from && busy.filter((x) => x.split("@")[2] === from).length >= READS_PER_ADDRESS)) { mine = ""; return busy.join(",") }
    mine = `${uid}@${now + READ_MS + 15000}@${from}`
    return busy.concat(mine).join(",")
  })
  if (!mine) throw new TooManyRequestsError("recipe_busy")
  try { return read() } finally {
    app.store().setFunc("recipe_reading", (old) => String(old || "").split(",").filter((x) => x && x !== mine).join(","))
  }
}

// ── The page ─────────────────────────────────────────────────────────────

// Its text. Same way out as photo links: public https sites only, every
// redirect checked (lib/photo_review.js publicUrl), and nothing of the answer
// is given back but the recipe.
function fetchPage(url) {
  const { publicUrl, reach } = require(`${__hooks}/lib/photo_review.js`)
  const dir = $os.tempDir() + "/babelcart-recipe-" + $security.randomString(12)
  const until = Date.now() + READ_MS
  $os.mkdirAll(dir, 0o700)
  try {
    const curl = $os.getenv("SystemRoot") ? $os.getenv("SystemRoot") + "\\System32\\curl.exe" : "curl"
    let next = publicUrl(url)
    if (!next) throw new BadRequestError("recipe_link")
    for (let hop = 0; hop < 5 && next; hop++) {
      const left = Math.floor((until - Date.now()) / 1000)
      if (left < 1) break
      let out
      const way = reach(next)
      if (!way) break
      try {
        out = toString($os.cmd(curl, "-q", ...way, "--silent", "--globoff", "--proto", "=https", "--max-redirs", "0", "--max-time", String(Math.min(left, 10)),
          "--max-filesize", String(MAX_PAGE), "--user-agent", "Mozilla/5.0 (compatible; recipe-fetch)", "--header", "Accept: text/html,application/xhtml+xml",
          "--output", dir + "/page", "--write-out", "%{http_code}\\n%{redirect_url}\\n%{content_type}", "--url", next).output())
      } catch (_) {
        break
      }
      const [code, to, type] = out.split("\n").map((x) => x.trim())
      if (/^30[12378]$/.test(code)) { next = publicUrl(to || ""); continue }
      if (code !== "200" || $filesystem.fileFromPath(dir + "/page").size > MAX_PAGE) break
      return pageText(dir + "/page", type || "")
    }
    throw new BadRequestError("recipe_link")
  } finally {
    $os.removeAll(dir)
  }
}

// Pages from before everything was UTF-8: what each byte over 127 is.
const LATIN = "\u20ac \u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152 \u017d  \u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153 \u017e\u0178\u00a0\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ad\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff" // windows-1252, iso-8859-1
const EAST = "\u20ac \u201a \u201e\u2026\u2020\u2021 \u2030\u0160\u2039\u015a\u0164\u017d\u0179 \u2018\u2019\u201c\u201d\u2022\u2013\u2014 \u2122\u0161\u203a\u015b\u0165\u017e\u017a\u00a0\u02c7\u02d8\u0141\u00a4\u0104\u00a6\u00a7\u00a8\u00a9\u015e\u00ab\u00ac\u00ad\u00ae\u017b\u00b0\u00b1\u02db\u0142\u00b4\u00b5\u00b6\u00b7\u00b8\u0105\u015f\u00bb\u013d\u02dd\u013e\u017c\u0154\u00c1\u00c2\u0102\u00c4\u0139\u0106\u00c7\u010c\u00c9\u0118\u00cb\u011a\u00cd\u00ce\u010e\u0110\u0143\u0147\u00d3\u00d4\u0150\u00d6\u00d7\u0158\u016e\u00da\u0170\u00dc\u00dd\u0162\u00df\u0155\u00e1\u00e2\u0103\u00e4\u013a\u0107\u00e7\u010d\u00e9\u0119\u00eb\u011b\u00ed\u00ee\u010f\u0111\u0144\u0148\u00f3\u00f4\u0151\u00f6\u00f7\u0159\u016f\u00fa\u0171\u00fc\u00fd\u0163\u02d9" // windows-1250
const EAST_ISO = "\u0080\u0081\u0082\u0083\u0084\u0085\u0086\u0087\u0088\u0089\u008a\u008b\u008c\u008d\u008e\u008f\u0090\u0091\u0092\u0093\u0094\u0095\u0096\u0097\u0098\u0099\u009a\u009b\u009c\u009d\u009e\u009f\u00a0\u0104\u02d8\u0141\u00a4\u013d\u015a\u00a7\u00a8\u0160\u015e\u0164\u0179\u00ad\u017d\u017b\u00b0\u0105\u02db\u0142\u00b4\u013e\u015b\u02c7\u00b8\u0161\u015f\u0165\u017a\u02dd\u017e\u017c\u0154\u00c1\u00c2\u0102\u00c4\u0139\u0106\u00c7\u010c\u00c9\u0118\u00cb\u011a\u00cd\u00ce\u010e\u0110\u0143\u0147\u00d3\u00d4\u0150\u00d6\u00d7\u0158\u016e\u00da\u0170\u00dc\u00dd\u0162\u00df\u0155\u00e1\u00e2\u0103\u00e4\u013a\u0107\u00e7\u010d\u00e9\u0119\u00eb\u011b\u00ed\u00ee\u010f\u0111\u0144\u0148\u00f3\u00f4\u0151\u00f6\u00f7\u0159\u016f\u00fa\u0171\u00fc\u00fd\u0163\u02d9" // iso-8859-2
function pageText(path, type) {
  const bytes = $os.readFile(path)
  const said = toString(bytes)
  const m = /charset=["']?([\w-]+)/i.exec(type) || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(said.slice(0, 4000))
  const name = m ? m[1].toLowerCase() : ""
  const table = name === "windows-1250" ? EAST : name === "iso-8859-2" ? EAST_ISO : /^(windows-1252|iso-8859-15?|latin1)$/.test(name) ? LATIN : ""
  if (!table) return said
  const out = []
  for (let i = 0; i < bytes.length && i < 1500000; i++) out.push(bytes[i] < 128 ? String.fromCharCode(bytes[i]) : table.charAt(bytes[i] - 128))
  return out.join("")
}

const text = (v, max) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "")

// schema.org's Recipe, wherever it is inside what the page declares.
function findRecipe(root) {
  const queue = [root]
  let looked = 0
  while (queue.length && looked++ < 5000) {
    const o = queue.shift()
    if (!o || typeof o !== "object") continue
    if (Array.isArray(o)) { for (const x of o.slice(0, 500)) queue.push(x); continue }
    const types = [].concat(o["@type"] || [])
    if (types.indexOf("Recipe") >= 0 && (o.recipeIngredient || o.ingredients)) return o
    for (const k of Object.keys(o).slice(0, 200)) if (o[k] && typeof o[k] === "object") queue.push(o[k])
  }
  return null
}

function fromJson(html) {
  const lower = html.toLowerCase()
  for (let at = lower.indexOf("<script"), n = 0; at >= 0 && n < 200; at = lower.indexOf("<script", at + 7), n++) {
    const open = lower.indexOf(">", at)
    if (open < 0) break
    if (lower.slice(at, Math.min(open, at + 500)).indexOf("ld+json") < 0) continue
    const end = lower.indexOf("</script", open)
    if (end < 0) break
    let found = null
    // Some pages leave line breaks inside the texts.
    try { found = findRecipe(JSON.parse(html.slice(open + 1, end).replace(/[\u0000-\u001f]+/g, " "))) } catch (_) { /* another one */ }
    if (!found) continue
    const list = found.recipeIngredient || found.ingredients
    const lines = (Array.isArray(list) ? list : String(list).split(/\n|<br\s*\/?>/i)).slice(0, MAX_LINES).map((x) => text(x && typeof x === "object" ? x.name || x.text : x, MAX_LINE)).filter(Boolean)
    if (!lines.length) continue
    const y = Array.isArray(found.recipeYield) ? found.recipeYield.map((x) => text(x, 100)).sort((a, b) => b.length - a.length)[0] : text(found.recipeYield, 100)
    return { name: text(found.name, 300), servings: y || "", lang: text(found.inLanguage, 10), lines: lines }
  }
  return null
}

// How many letters are looked through in one page: one made to be slow is
// given up.
const MAX_WORK = 6e6
let work = 0

// What is inside the element whose tag starts at `at`, up to `max` letters.
function inside(html, at, max) {
  const m = /^<([a-z][a-z0-9]{0,15})/i.exec(html.slice(at, at + 20))
  const open = html.indexOf(">", at)
  if (!m || open < 0 || open - at > 2000) return ""
  work += max
  if (work > MAX_WORK) return ""
  const part = html.slice(open + 1, open + 1 + max), low = part.toLowerCase(), tag = m[1].toLowerCase()
  let depth = 1, from = 0
  for (let n = 0; n < 2000; n++) {
    const close = low.indexOf("</" + tag, from)
    if (close < 0) return part
    const next = low.slice(from, close).indexOf("<" + tag), again = next < 0 ? -1 : from + next
    work += close - from
    if (work > MAX_WORK) return ""
    if (again >= 0 && again < close) { if (/[\s>]/.test(low.charAt(again + tag.length + 1))) depth++; from = again + 1; continue }
    if (--depth === 0) return part.slice(0, close)
    from = close + 2
  }
  return ""
}

// Marked one by one (itemprop), or a list with "ingredients" for a name.
function fromMarks(html) {
  const lines = []
  const marks = /itemprop=["']?(?:recipeIngredient|ingredients)\b/gi
  for (let m; lines.length < MAX_LINES && (m = marks.exec(html));) {
    const at = html.lastIndexOf("<", m.index)
    const line = at >= 0 ? text(inside(html, at, 1500), MAX_LINE) : ""
    if (line) lines.push(line)
  }
  if (lines.length > 1) return lines
  const lists = /(?:class|id)=["'][^"']{0,200}(?:ingredi|skladnik|składnik|zutaten)[^"']{0,200}["']/gi
  for (let m, n = 0; n < 60 && (m = lists.exec(html)); n++) {
    const at = html.lastIndexOf("<", m.index)
    if (at < 0) continue
    const rows = inside(html, at, 30000).split(/<li[\s>]/i).slice(1, MAX_LINES + 1).map((x) => x.split(/<\/li/i)[0].replace(/^[^<>]{0,300}>/, ""))
    // A menu of the site ("recipes by ingredient") is all links.
    if (rows.length > 1 && rows.filter((r) => /<a\s/i.test(r)).length * 2 < rows.length) return rows.map((r) => text(r, MAX_LINE)).filter(Boolean)
  }
  return []
}

function readPage(html) {
  work = 0
  const lang = /<html[^>]{0,500}?\slang=["']?([a-z]{2})/i.exec(html.slice(0, 20000))
  const said = fromJson(html)
  if (said) return Object.assign(said, { lang: (said.lang || (lang ? lang[1] : "")).slice(0, 2).toLowerCase() })
  const lines = fromMarks(html)
  if (!lines.length) return null
  const title = html.search(/<h1[\s>]/i)
  return { name: title >= 0 ? text(inside(html, title, 1000), 300) : "", servings: "", lang: lang ? lang[1].toLowerCase() : "", lines: lines }
}

// ── Adding up ────────────────────────────────────────────────────────────
// An item keeps in `recipes`: { made: a recipe put it in the list; base: what
// was there besides the recipes; parts: [{ r: recipe, n: its name, i: which
// ingredient, q, u }]; set: [qty, unit] as written here the last time (other
// ones: someone changed them by hand); more: [{ q, u }] what can't be added
// to it ("500 g" and "3 pieces"); note: the one it was made with; stale: a
// recipe changed after it was bought }. Exact amounts; rounded only to show them.

const UNITS = { g: ["g", 1], kg: ["g", 1000], dag: ["g", 10], ml: ["ml", 1], cl: ["ml", 10], L: ["ml", 1000], l: ["ml", 1000], x: ["x", 1], un: ["x", 1], "": ["x", 1], pack: ["pack", 1], packs: ["pack", 1] }

function parse(value) {
  try { return JSON.parse(toString(value)) || null } catch (_) { return null }
}
const near = (n) => Math.round(n * 1000) / 1000
const up = (n) => Math.ceil(n - 1e-6)

function amountOf(qty, unit) {
  const q = Number(String(qty || "").replace(",", ".")), u = UNITS[unit || ""]
  return q > 0 && isFinite(q) && u ? { q: q * u[1], u: u[0] } : null
}
// To buy: whole pieces and grams, kilos from 1000 g. `like`: the unit it had.
function shown(a, like) {
  if (a.u === "g" || a.u === "ml") {
    const big = a.u === "g" ? "kg" : "L"
    if (a.q >= 1000 || like === big || (like === "l" && big === "L")) return [String(up(a.q / 10) / 100), big]
    return [String(up(a.q)), a.u]
  }
  return [String(up(a.q)), a.u === "x" && like === "" ? "" : a.u]
}

function stateOf(item) {
  const qty = item.getString("qty"), unit = item.getString("unit"), now = amountOf(qty, unit)
  const s = parse(item.get("recipes"))
  if (!s || !Array.isArray(s.parts)) return { made: false, base: now, parts: [], like: unit, note: "" }
  let base = s.base || null, parts = s.parts
  if (!s.set || s.set[0] !== qty || s.set[1] !== unit) {
    // Changed by hand: the difference is theirs. Pieces instead of grams: the
    // grams aren't wanted any more.
    const was = s.set && s.set[0] ? UNITS[s.set[1] || ""] : null
    if (now && was && was[0] !== now.u) parts = parts.map((p) => (p.u === was[0] ? Object.assign({}, p, { q: 0 }) : p))
    base = now
    if (now) for (const p of parts) if (p.u === now.u && p.q > 0) base = { q: base.q - p.q, u: base.u }
  }
  return { made: !!s.made, base: base, parts: parts, like: unit, note: s.note || "" }
}

// Writes what `s` adds up to. False: nothing of it is left to buy.
// `byHand`: its quantity stays as someone has just written it.
function settle(item, s, byHand) {
  const mine = s.base && s.base.q > 0
  if (!s.parts.length && s.made && !mine) return false
  const sums = {}, order = []
  const add = (a) => {
    if (!a || !a.u || !(Math.abs(a.q) > 0)) return
    if (!(a.u in sums)) { sums[a.u] = 0; order.push(a.u) }
    sums[a.u] += a.q
  }
  if (s.base) { sums[s.base.u] = 0; order.push(s.base.u) }
  add(s.base)
  for (const p of s.parts) add(p)
  const all = order.map((u) => ({ q: near(sums[u]), u: u })).filter((a) => a.q > 0)
  const set = byHand ? [item.getString("qty"), item.getString("unit")] : all.length ? shown(all[0], s.like) : ["", ""]
  const more = byHand && !set[0] ? [] : all.slice(1)
  item.set("qty", set[0])
  item.set("unit", set[1])
  item.set("recipes", s.parts.length
    ? { made: s.made, note: s.note, base: s.base ? { q: near(s.base.q), u: s.base.u } : null, parts: s.parts, set: set, more: more.map((a) => { const x = shown(a, a.u); return { q: x[0], u: x[1] } }) }
    : null)
  return true
}

// Someone changes an item with parts of recipes (its quantity, or it wasn't
// bought after all): what is written of them follows.
function followChange(item, before) {
  const s = parse(item.get("recipes"))
  if (!s || !Array.isArray(s.parts)) return
  if (item.getString("qty") !== before.getString("qty") || item.getString("unit") !== before.getString("unit")) {
    if (!settle(item, stateOf(item), true)) item.set("recipes", null)
  } else if (s.stale && before.getBool("checked") && !item.getBool("checked") && !settle(item, stateOf(item))) {
    item.set("qty", "")
    item.set("unit", "")
    item.set("recipes", null)
  }
}

// For its purchase: the recipes it was for, still there when they are taken
// out of the list. null: none.
function boughtFor(app, item) {
  const s = parse(item.get("recipes"))
  if (!s || !Array.isArray(s.parts) || !s.parts.length) return null
  const urls = {}
  const urlOf = (id) => {
    if (!(id in urls)) {
      try { urls[id] = app.findRecordById("recipes", id).getString("url") } catch (_) { urls[id] = "" }
      if (urls[id].length > 300) urls[id] = ""
    }
    return urls[id]
  }
  return s.parts.slice(0, 80).map((p) => ({ n: p.n, q: p.q, u: p.u, url: urlOf(p.r) }))
}

// Someone has put something of theirs in it. Not its photo, brand or
// substitute: those are remembered from the last time.
function isWorkedOn(app, item, s) {
  const of = $dbx.hashExp({ item_id: item.id })
  return item.getBool("important") || !!item.getString("claimed_by") || !sameText(item.getString("note"), s.note) ||
    app.countRecords("item_prices", of) > 0 || app.countRecords("item_comments", of) > 0
}

// The same product: by its English name, singular or plural.
function productOf(translations, original) {
  return String((translations && translations.en) || original || "").toLowerCase().trim().split(/\s+/).map((w) => (w.length < 4 ? w : /ies$/.test(w) ? w.slice(0, -3) + "y" : w.replace(/(o|x|ch|sh|ss)es$/, "$1").replace(/([^s])s$/, "$1"))).join(" ")
}
const sameText = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase()
// To buy, or there wasn't any the last time; for everyone; and with an amount that can be added to.
const isOpen = (it) => !it.getBool("checked") && !it.getStringSlice("for_users").length && (!it.getString("qty") || !!amountOf(it.getString("qty"), it.getString("unit")))

function partOf(recipe, i, ing) {
  const servings = recipe.getFloat("servings"), wanted = recipe.getFloat("wanted")
  const times = servings > 0 && wanted > 0 ? wanted / servings : 1
  return { r: recipe.id, n: recipe.getString("name"), i: i, q: ing.q ? near(ing.q * times) : 0, u: ing.q ? ing.u : "" }
}

// Its ingredients into the list: added to what is waiting there, or new.
function putIn(app, recipe, user) {
  const listId = recipe.getString("list_id")
  const items = app.findRecordsByFilter("items", "list_id = {:list}", "created_at", 0, 0, { list: listId }).filter(isOpen)
  const byProduct = {}
  const file = (it) => { const k = " " + productOf(parse(it.get("translations")), it.getString("original")); (byProduct[k] = byProduct[k] || []).push(it) }
  items.forEach(file)
  const collection = app.findCollectionByNameOrId("items")
  parse(recipe.get("ingredients")).forEach((ing, i) => {
    const same = byProduct[" " + productOf(ing.translations, ing.original)] || []
    // "Red" onions aren't just onions; onions are whatever onions there are.
    let item = ing.note ? same.find((it) => sameText(it.getString("note"), ing.note)) : same.find((it) => !it.getString("note")) || same[0]
    if (!item) {
      item = new Record(collection)
      item.set("list_id", listId)
      item.set("original", ing.original)
      item.set("translations", ing.translations)
      item.set("category", ing.category)
      item.set("note", ing.note)
      item.set("added_by", user.id)
      item.set("added_by_name", user.getString("name"))
      item.set("recipes", { made: true, note: ing.note, base: null, parts: [], set: ["", ""] })
      file(item)
    }
    // "No hay" the last time: it is wanted again.
    if (item.getBool("unavailable")) { item.set("unavailable", false); item.set("unavailable_at", "") }
    const s = stateOf(item)
    s.parts = s.parts.concat(partOf(recipe, i, ing))
    settle(item, s)
    app.save(item)
  })
}

// Every item of the list with a part of that recipe, through `change`.
function eachItem(app, recipe, change) {
  for (const item of app.findRecordsByFilter("items", "list_id = {:list} && recipes ~ {:id}", "", 0, 0, { list: recipe.getString("list_id"), id: recipe.id })) {
    const s = stateOf(item)
    if (!s.parts.some((p) => p.r === recipe.id)) continue
    s.parts = change(s.parts)
    if (item.getBool("checked")) {
      // Bought: it stays as it was bought, unless it goes back (followChange).
      item.set("recipes", Object.assign(parse(item.get("recipes")), { parts: s.parts, stale: true }))
      app.save(item)
    } else if (settle(item, s)) app.save(item)
    else if (isWorkedOn(app, item, s)) {
      for (const f of ["qty", "unit"]) item.set(f, "")
      item.set("recipes", null)
      app.save(item)
    } else app.delete(item)
  }
}
const takeOut = (app, recipe) => eachItem(app, recipe, (parts) => parts.filter((p) => p.r !== recipe.id))
function resize(app, recipe) {
  const ings = parse(recipe.get("ingredients")) || []
  eachItem(app, recipe, (parts) => parts.map((p) => (p.r === recipe.id && ings[p.i] && (p.q || !ings[p.i].q) ? partOf(recipe, p.i, ings[p.i]) : p)))
}

// ── What the app sends ───────────────────────────────────────────────────

function cleanIngredients(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_INGREDIENTS) throw new BadRequestError("recipe_ingredients")
  return list.map((x) => {
    const original = text(x && x.original, 200)
    if (!original) throw new BadRequestError("recipe_ingredients")
    const translations = {}
    for (const l of Object.keys((x.translations && typeof x.translations === "object" && x.translations) || {}).slice(0, 60)) {
      const name = text(x.translations[l], 200)
      if (name && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(l)) translations[l] = name
    }
    const q = Number(x.qty)
    const amount = q > 0 && q <= 100000 && ["g", "ml", "x", "pack"].indexOf(x.unit) >= 0
    return {
      original: original, translations: translations, category: /^[a-z_]{1,40}$/.test(String(x.category)) ? String(x.category) : "other",
      note: text(x.note, 200), q: amount ? near(q) : 0, u: amount ? x.unit : "",
    }
  })
}
const people = (v) => { const n = Math.round(Number(v)); return n >= 1 && n <= 100 ? n : 0 }

module.exports = { MAX_RECIPES, DAILY_READS, DAILY_ADDS, overDaily, inTurn, fetchPage, readPage, putIn, takeOut, resize, followChange, boughtFor, cleanIngredients, people, text }
