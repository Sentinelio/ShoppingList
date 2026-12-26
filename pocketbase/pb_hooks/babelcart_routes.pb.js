/// <reference path="../pb_data/types.d.ts" />

// BabelCart — custom API routes (replace the Supabase Edge Functions and RPCs).
// All under /api/babelcart/, all require an authenticated user.
// Each handler runs isolated: shared code is loaded with require() inside it.

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/join   { code }  →  { list, status, already }
// A non-member can't see the list, so joining by code happens here.
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/join", (e) => {
  const { publicList } = require(`${__hooks}/lib/members.js`)
  const body = e.requestInfo().body || {}
  const code = String(body.code || "").trim().toUpperCase()
  if (!code) throw new BadRequestError("Missing 'code'")

  let list
  try {
    list = $app.findFirstRecordByData("lists", "code", code)
  } catch (_) {
    throw new NotFoundError("List not found")
  }

  const uid = e.auth.id
  const status = list.getBool("require_approval") ? "pending" : "active"

  let member = null
  try {
    member = $app.findFirstRecordByFilter(
      "list_members",
      "list_id = {:list} && user_id = {:user}",
      { list: list.id, user: uid },
    )
  } catch (_) { /* not a member yet */ }

  if (member) {
    // Already active or pending: report the current state. A rejected user
    // may ask again.
    if (member.getString("status") === "rejected") {
      member.set("status", status)
      $app.save(member)
    }
    return e.json(200, { list: publicList(list), status: member.getString("status"), already: true })
  }

  member = new Record($app.findCollectionByNameOrId("list_members"))
  member.set("list_id", list.id)
  member.set("user_id", uid)
  member.set("role", "member")
  member.set("status", status)
  $app.save(member)
  console.log(`[babelcart/join] user ${uid} → list ${list.id} (${status})`)

  return e.json(200, { list: publicList(list), status: status, already: false })
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// GET /api/babelcart/my-requests  →  [{ list_id, list_name, list_code, status, joined_at }]
// The user's join requests that aren't active yet — pending or rejected
// (they can't read those lists).
// ─────────────────────────────────────────────────────────────────────────
routerAdd("GET", "/api/babelcart/my-requests", (e) => {
  const rows = $app.findRecordsByFilter(
    "list_members",
    "user_id = {:user} && status != 'active'",
    "-joined_at",
    0,
    0,
    { user: e.auth.id },
  )
  const out = []
  for (const row of rows) {
    let list = null
    try { list = $app.findRecordById("lists", row.getString("list_id")) } catch (_) { continue }
    out.push({
      list_id: list.id,
      list_name: list.getString("name"),
      list_code: list.getString("code"),
      status: row.getString("status"),
      joined_at: row.getString("joined_at"),
    })
  }
  return e.json(200, out)
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/archive  { list_id, archived }  →  { list_id, archived }
// Archive / unarchive a list for the caller only (their own active
// membership row). The other members keep seeing it as before.
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/archive", (e) => {
  const body = e.requestInfo().body || {}
  const listId = String(body.list_id || "")
  if (!listId) throw new BadRequestError("Missing 'list_id'")
  if (typeof body.archived !== "boolean") throw new BadRequestError("'archived' must be true or false")

  let row
  try {
    row = $app.findFirstRecordByFilter(
      "list_members",
      "list_id = {:list} && user_id = {:user} && status = 'active'",
      { list: listId, user: e.auth.id },
    )
  } catch (_) {
    throw new NotFoundError("Not a member of this list")
  }
  row.set("archived", body.archived)
  $app.save(row)
  return e.json(200, { list_id: listId, archived: row.getBool("archived") })
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/translate   { text, langs }  →  { t, c, b }
// Same contract as the old Edge Function. The result is also saved to
// `dictionary` here (the client used to do it, but clients can't write there).
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/translate", (e) => {
  const { callClaude, extractJson } = require(`${__hooks}/lib/claude.js`)
  const { translatePrompt, CATEGORY_KEYS } = require(`${__hooks}/lib/prompts.js`)

  const body = e.requestInfo().body || {}
  const text = typeof body.text === "string" ? body.text.trim() : ""
  const langs = Array.isArray(body.langs) ? body.langs.filter((l) => typeof l === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(l)) : []
  if (!text || langs.length === 0) {
    throw new BadRequestError("Invalid request. Provide 'text' (string) and 'langs' (string[]).")
  }
  if (text.length > 200 || langs.length > 60) {
    throw new BadRequestError("Request too large")
  }
  // People's products no longer use paid AI: they are added as typed and wait
  // in pending_products (lib/pending.js). Only the admin's catalog calls it.
  const { isAdmin } = require(`${__hooks}/lib/members.js`)
  if (!isAdmin(e)) throw new ApiError(503, "Translation by AI is off")

  // The reply's shape is enforced (structured outputs), so it can't come with
  // text around the JSON. 4096 leaves room for the model's thinking, which
  // counts towards the limit; only what is used is paid.
  const codes = langs.concat("en").filter((l, i, all) => all.indexOf(l) === i)
  const names = { type: "object", properties: {}, required: codes, additionalProperties: false }
  for (const l of codes) names.properties[l] = { type: "string" }
  const schema = {
    type: "object",
    properties: { t: names, c: { type: "string" }, b: { type: "boolean" } },
    required: ["t", "c", "b"],
    additionalProperties: false,
  }
  const res = callClaude("translate", "translate", 4096, translatePrompt(text, langs), 60, schema)
  if (res.dryRun) return e.json(200, { dry_run: true, request: res.dryRun })

  const parsed = extractJson("translate", res.text, "object")
  const t = parsed && typeof parsed.t === "object" && parsed.t ? parsed.t : {}
  const c = CATEGORY_KEYS.includes(parsed.c) ? parsed.c : "other"
  const b = parsed.b === true

  // Save for future lookups — what the user typed is the key (never a name
  // the model chose: a crafted text could otherwise make it answer "milk"
  // and overwrite that shared entry). Brands collapse punctuation so
  // "Coca Cola" / "coca-cola" share a row. An entry that already exists
  // only gets the languages it lacks; its names, category and brand flag
  // (admin edits included) are never changed from here.
  try {
    const normalizeKey = (s) => s.toLowerCase().trim().replace(/[\s\-_.·'"]+/g, "")
    const key = b ? normalizeKey(text) : text.toLowerCase().trim()
    let rec = null
    try { rec = $app.findFirstRecordByData("dictionary", "key", key) } catch (_) { /* new */ }
    const isNew = !rec
    if (isNew) {
      rec = new Record($app.findCollectionByNameOrId("dictionary"))
      rec.set("key", key)
      rec.set("store_type", "grocery")
      rec.set("category", c)
      rec.set("is_brand", b)
    }
    let existing = {}
    try { existing = JSON.parse(rec.getString("translations") || "{}") || {} } catch (_) { existing = {} }
    const merged = Object.assign({}, existing)
    let added = 0
    for (const [l, v] of Object.entries(t)) {
      if (typeof v === "string" && v.trim() && !merged[l]) { merged[l] = v.trim(); added++ }
    }
    if (b && isNew) {
      const canonical = t.en || Object.values(t)[0] || text
      for (const l of langs) if (!merged[l]) { merged[l] = canonical; added++ }
    }
    if (isNew || added) {
      rec.set("translations", merged)
      $app.save(rec)
    }
  } catch (err) {
    console.error("[babelcart/translate] could not save to dictionary:", err)
  }

  return e.json(200, { t: t, c: c, b: b })
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/translate-ui   (admins)   { strings, targetLang, targetLangName }
//   →  { translations }
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/translate-ui", (e) => {
  const { callClaude, extractJson } = require(`${__hooks}/lib/claude.js`)
  const { translateUiPrompt } = require(`${__hooks}/lib/prompts.js`)
  const { isAdmin } = require(`${__hooks}/lib/members.js`)

  if (!isAdmin(e)) throw new ForbiddenError("Admins only")

  const body = e.requestInfo().body || {}
  const { strings, targetLang, targetLangName } = body
  if (!strings || typeof strings !== "object" || !targetLang || !targetLangName) {
    throw new BadRequestError("Provide strings (object), targetLang (code), targetLangName (name)")
  }

  const res = callClaude("translate-ui", "ui", 16000, translateUiPrompt(strings, targetLang, targetLangName))
  if (res.dryRun) return e.json(200, { dry_run: true, request: res.dryRun })

  const translated = extractJson("translate-ui", res.text, "object")
  return e.json(200, { translations: translated })
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/parse-receipt
//   { imageBase64?, mediaType?, imageUrl?, targetLangs? }  →  ParsedReceipt
// imageBase64 takes priority over imageUrl. 422 { not_a_receipt } when the
// photo is not a receipt.
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/parse-receipt", (e) => {
  const { callClaude, extractJson } = require(`${__hooks}/lib/claude.js`)
  const { receiptPrompt } = require(`${__hooks}/lib/prompts.js`)
  const { validateReceipt } = require(`${__hooks}/lib/receipt.js`)

  const body = e.requestInfo().body || {}
  const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : ""
  const imageUrl = typeof body.imageUrl === "string" ? body.imageUrl : ""
  if (!imageUrl && !imageBase64) throw new BadRequestError("Provide imageUrl or imageBase64")

  // Each one is paid: 20 a day per person (in memory: a restart starts again).
  const day = new Date().toISOString().slice(0, 10)
  let today = 0
  $app.store().setFunc("receipts:" + e.auth.id, (old) => {
    const prev = String(old || "").split("|")
    today = prev[0] === day ? Number(prev[1]) || 0 : 0
    return day + "|" + (today + 1)
  })
  if (today >= 20) throw new TooManyRequestsError("receipt_daily_limit")

  const langs = Array.isArray(body.targetLangs) && body.targetLangs.length > 0 ? body.targetLangs : ["en"]

  const imageBlock = imageBase64
    ? {
        type: "image",
        source: {
          type: "base64",
          media_type: typeof body.mediaType === "string" && body.mediaType ? body.mediaType : "image/jpeg",
          data: imageBase64,
        },
      }
    : { type: "image", source: { type: "url", url: imageUrl } }

  const res = callClaude("parse-receipt", "receipt", 8192, [
    imageBlock,
    { type: "text", text: receiptPrompt(langs) },
  ], 180)
  if (res.dryRun) return e.json(200, { dry_run: true, request: res.dryRun })

  const parsed = extractJson("parse-receipt", res.text, "object")
  if (parsed && parsed.error === "not_a_receipt") {
    throw new ApiError(422, "not_a_receipt")
  }
  const validated = validateReceipt(parsed)
  if (!validated) {
    console.error("[babelcart/parse-receipt] invalid receipt JSON shape:", res.text.slice(0, 500))
    throw new ApiError(502, "Invalid receipt JSON shape")
  }
  return e.json(200, validated)
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/seed-dictionary   (superuser or users.is_admin)
//   { count, prompt, category?, storeType?, mode?, langs?, avoidExisting? }
//   →  { success, generated, inserted, created, updated, unchanged, langs,
//        existing, usage: { input, output }, model }
// avoidExisting: tell Claude what the section already has, so repeated calls
// (the admin generates in batches up to a target) bring new entries.
// Existing entries keep their category and every translation already set
// (hand edits win); only missing languages are filled in.
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/seed-dictionary", (e) => {
  const { callClaude, extractJson, extractCompleteObjects } = require(`${__hooks}/lib/claude.js`)
  const { seedPrompt, seedLangs } = require(`${__hooks}/lib/prompts.js`)
  const { isAdmin } = require(`${__hooks}/lib/members.js`)

  if (!isAdmin(e)) throw new ForbiddenError("Admins only")

  const body = e.requestInfo().body || {}
  const count = Number(body.count)
  const catPrompt = typeof body.prompt === "string" ? body.prompt : ""
  if (!count || !catPrompt) {
    throw new BadRequestError("Provide count, prompt, category, storeType")
  }
  const isBrandsMode = body.mode === "brands"
  const langs = Array.isArray(body.langs)
    ? body.langs.filter((c) => typeof c === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(c)).slice(0, 40)
    : []

  // What the section already has (English names), newest first, capped so
  // the prompt stays small; only when asked (batch generation).
  const sectionNames = () => {
    const rows = arrayOf(new DynamicModel({ key: "", translations: "" }))
    $app.db()
      .newQuery("SELECT `key`, translations FROM dictionary WHERE category = {:cat} AND is_brand = {:brand} ORDER BY created_at DESC LIMIT 1500")
      .bind({ cat: String(body.category || "other"), brand: isBrandsMode })
      .all(rows)
    return rows.map((r) => {
      let tr = {}
      try { tr = JSON.parse(toString(r.translations)) || {} } catch (_) { /* key only */ }
      return String(tr.en || r.key || "").trim()
    }).filter(Boolean)
  }
  const avoid = body.avoidExisting === true ? sectionNames() : []

  // 35 products x 7 languages overflowed the old 4096-token limit: the reply
  // was cut before its closing "]".
  // The reply's shape is enforced (structured outputs): {"items": [{en, es, …}]}.
  // Without it the model sometimes wrote 16000 tokens of notes about the
  // "avoid" list before any JSON and the batch failed (audit 2026-11-13).
  const codes = seedLangs(langs)
  const entry = { type: "object", properties: {}, required: codes, additionalProperties: false }
  for (const c of codes) entry.properties[c] = { type: "string" }
  const schema = { type: "object", properties: { items: { type: "array", items: entry } }, required: ["items"], additionalProperties: false }
  const res = callClaude("seed-dictionary", "translate", 16000, seedPrompt(count, catPrompt, isBrandsMode, langs, avoid), 180, schema)
  if (res.dryRun) return e.json(200, { dry_run: true, request: res.dryRun })

  let items
  if (res.stopReason === "max_tokens") {
    items = extractCompleteObjects(res.text)
    $app.logger().warn("seed-dictionary reply cut by max_tokens", "kept", items.length, "head", String(res.text).slice(0, 400))
    if (!items.length) throw new ApiError(502, "Claude's reply was cut by the token limit before any complete entry")
  } else {
    let parsed = null
    try { parsed = JSON.parse(res.text) } catch (_) { /* not pure JSON: look for the array below */ }
    items = parsed && Array.isArray(parsed.items) ? parsed.items : extractJson("seed-dictionary", res.text, "array")
  }
  if (!Array.isArray(items)) throw new ApiError(502, "Response is not an array")

  // Brand keys collapse punctuation so "Coca-Cola" and "Coca Cola" share a row.
  const normalizeKey = (s) => s.toLowerCase().trim().replace(/[\s\-_.·'"]+/g, "")
  const collection = $app.findCollectionByNameOrId("dictionary")
  let created = 0
  let updated = 0
  let unchanged = 0
  for (const item of items) {
    const raw = String((item && item.en) || "").trim()
    if (!raw) continue
    const key = isBrandsMode ? normalizeKey(raw) : raw.toLowerCase()

    const generated = {}
    for (const [k, v] of Object.entries(item)) {
      if (typeof v === "string" && v.trim()) generated[k] = v.trim()
    }

    try {
      let rec = null
      try { rec = $app.findFirstRecordByData("dictionary", "key", key) } catch (_) { /* new */ }
      if (!rec) {
        rec = new Record(collection)
        rec.set("key", key)
        rec.set("translations", generated)
        rec.set("category", body.category || "other")
        rec.set("store_type", body.storeType || "grocery")
        rec.set("is_brand", isBrandsMode)
        $app.save(rec)
        created++
        continue
      }
      let current = {}
      try { current = JSON.parse(toString(rec.get("translations"))) || {} } catch (_) { /* empty */ }
      const merged = Object.assign({}, current)
      let added = 0
      for (const [k, v] of Object.entries(generated)) {
        if (typeof merged[k] !== "string" || !merged[k].trim()) { merged[k] = v; added++ }
      }
      if (!added) { unchanged++; continue }
      rec.set("translations", merged)
      $app.save(rec)
      updated++
    } catch (err) {
      console.error(`[babelcart/seed-dictionary] could not save '${key}':`, err)
    }
  }

  return e.json(200, {
    success: true,
    generated: items.length,
    inserted: created + updated, // kept for older admin builds
    created: created,
    updated: updated,
    unchanged: unchanged,
    langs: seedLangs(langs),
    existing: avoid.length + created,
    usage: res.usage || { input: 0, output: 0 },
    model: res.model || "",
  })
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/regional-variants   (superuser or users.is_admin)
//   { lang, langName, countries: [{code, name}], keys: [dictionary keys] }
//   →  { success, processed, updated, variants, usage, model }
// For up to 60 dictionary entries, asks Claude the word used in each
// country of `lang` when it differs from the entry's `lang` name, and
// stores it as translations["<lang>-<COUNTRY>"]. Never overwrites a variant
// that is already there (hand edits win), never touches other keys.
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/regional-variants", (e) => {
  const { callClaude, extractJson } = require(`${__hooks}/lib/claude.js`)
  const { regionalPrompt } = require(`${__hooks}/lib/prompts.js`)
  const { isAdmin } = require(`${__hooks}/lib/members.js`)

  if (!isAdmin(e)) throw new ForbiddenError("Admins only")

  const body = e.requestInfo().body || {}
  const lang = typeof body.lang === "string" && /^[a-z]{2,3}$/.test(body.lang) ? body.lang : ""
  const countries = (Array.isArray(body.countries) ? body.countries : [])
    .filter((c) => c && typeof c.code === "string" && /^[A-Z]{2}$/.test(c.code))
    .map((c) => ({ code: c.code, name: String(c.name || c.code).slice(0, 60) }))
    .slice(0, 30)
  const keys = (Array.isArray(body.keys) ? body.keys : []).filter((k) => typeof k === "string" && k.trim()).slice(0, 60)
  if (!lang || countries.length < 2 || !keys.length) throw new BadRequestError("Provide lang, 2+ countries and keys")
  const allowed = new Set(countries.map((c) => c.code))

  // The entries and their name in `lang`.
  const recs = []
  for (const k of keys) {
    let rec = null
    try { rec = $app.findFirstRecordByData("dictionary", "key", k) } catch (_) { /* gone */ }
    if (!rec) continue
    let tr = {}
    try { tr = JSON.parse(toString(rec.get("translations"))) || {} } catch (_) { /* empty */ }
    const base = String(tr[lang] || "").trim()
    if (base) recs.push({ rec, tr, key: k, base })
  }
  if (!recs.length) return e.json(200, { success: true, processed: 0, updated: 0, variants: 0, usage: { input: 0, output: 0 }, model: "" })

  const res = callClaude("regional-variants", "translate", 16000,
    regionalPrompt(lang, String(body.langName || lang).slice(0, 40), countries, recs.map((r) => ({ key: r.key, base: r.base }))), 180)
  if (res.dryRun) return e.json(200, { dry_run: true, request: res.dryRun })

  const found = extractJson("regional-variants", res.text, "object") || {}
  const today = new Date().toISOString().slice(0, 10)
  let updated = 0
  let variants = 0
  for (const r of recs) {
    const diffs = found[r.key]
    const merged = Object.assign({}, r.tr)
    let added = 0
    if (diffs && typeof diffs === "object") {
      for (const [cc, word] of Object.entries(diffs)) {
        const w = typeof word === "string" ? word.trim() : ""
        const code = `${lang}-${cc}`
        if (!allowed.has(cc) || !w || w.toLowerCase() === r.base.toLowerCase() || merged[code]) continue
        merged[code] = w
        added++
      }
    }
    // Checked, also when every country says the same (nothing to store).
    let checked = {}
    try { checked = JSON.parse(toString(r.rec.get("regional_checked"))) || {} } catch (_) { /* none yet */ }
    checked[lang] = today
    try {
      r.rec.set("regional_checked", checked)
      if (added) r.rec.set("translations", merged)
      $app.save(r.rec)
      if (added) { updated++; variants += added }
    } catch (err) {
      console.error(`[babelcart/regional-variants] could not save '${r.key}':`, err)
    }
  }

  return e.json(200, {
    success: true,
    processed: recs.length,
    updated: updated,
    variants: variants,
    usage: res.usage || { input: 0, output: 0 },
    model: res.model || "",
  })
}, $apis.requireAuth())

// ─────────────────────────────────────────────────────────────────────────
// POST /api/babelcart/phrase-used   { key }   (was RPC increment_store_phrase_usage)
// ─────────────────────────────────────────────────────────────────────────
routerAdd("POST", "/api/babelcart/phrase-used", (e) => {
  const body = e.requestInfo().body || {}
  const key = typeof body.key === "string" ? body.key.trim() : ""
  if (!key) throw new BadRequestError("Missing 'key'")

  // Atomic increment, like the old SQL function.
  const result = $app.db()
    .newQuery("UPDATE store_phrases SET usage_count = usage_count + 1, last_used_at = {:now} WHERE `key` = {:key}")
    .bind({ key: key, now: new DateTime().string() })
    .execute()
  if (result.rowsAffected() === 0) throw new NotFoundError("Phrase not found")

  return e.noContent(204)
}, $apis.requireAuth())
