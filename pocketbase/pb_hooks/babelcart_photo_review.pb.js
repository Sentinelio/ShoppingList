/// <reference path="../pb_data/types.d.ts" />

// Photo review: see lib/photo_review.js. The three ways a photo can get in
// (upload, link, receipt) go through it.
// Each handler runs isolated: shared code is loaded with require() inside it.

// ── Uploaded photos ────────────────────────────────────────────────────────
// getUnsavedFiles = exactly what will be stored (a request can also bring
// files as "file+" / "+file").
onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  const files = e.record.getUnsavedFiles("file")
  if (!files.length) return e.next() // the "required" check answers
  const R = require(`${__hooks}/lib/photo_review.js`)
  const uid = R.userId(e)
  if (!uid) return e.next() // the create rule answers
  R.checkMayAdd(e)
  if (files.length > 1) throw new BadRequestError("One photo at a time")
  if (files[0].size > R.MAX_BYTES) throw new BadRequestError("photo_too_big")
  const bytes = R.readUpload(files[0])
  if (!R.mediaType(bytes)) throw new BadRequestError("photo_unreadable")
  const { verdict, sha } = R.reviewBytes(bytes)
  if (verdict === "unreadable") throw new BadRequestError("photo_unreadable")
  if (verdict && verdict !== "shopping") throw new BadRequestError(R.report($app, uid, verdict, "upload", R.clientIp(e), sha))
  e.record.set("review", verdict ? "ok" : "pending")
  e.next()
}, "item_photos")

// Not served until it has been accepted.
onFileDownloadRequest((e) => {
  if (e.record.getString("review") === "pending") throw new NotFoundError("")
  e.next()
}, "item_photos", "receipts")

cronAdd("babelcart_photo_review", "* * * * *", () => {
  const { reviewPending } = require(`${__hooks}/lib/photo_review.js`)
  try { reviewPending($app) } catch (err) { console.error("[babelcart/photo-review] pending:", err) }
})

// ── Photos given as a link ─────────────────────────────────────────────────
// Answers with the picture itself: the app shrinks it and uploads it like any
// other photo, which is when it's looked at.
routerAdd("POST", "/api/babelcart/photo-link", (e) => {
  const R = require(`${__hooks}/lib/photo_review.js`)
  const url = String((e.requestInfo().body || {}).url || "")
  if (!url) throw new BadRequestError("Provide 'url'")
  R.checkMayAdd(e)
  const f = R.fetchLink(url)
  try {
    e.response.header().set("Content-Type", f.type)
    e.response.header().set("X-Content-Type-Options", "nosniff")
    e.response.header().set("Cache-Control", "no-store")
    return e.fileFS($os.dirFS(f.dir), f.name)
  } finally {
    $os.removeAll(f.dir)
  }
}, $apis.requireAuth("users"))

onRecordCreateRequest((e) => {
  const url = e.record.getString("photo")
  if (url && e.auth && !e.hasSuperuserAuth()) require(`${__hooks}/lib/photo_review.js`).checkOwn(e, url)
  e.next()
}, "items")

onRecordUpdateRequest((e) => {
  const url = e.record.getString("photo")
  if (url && url !== e.record.original().getString("photo") && !e.hasSuperuserAuth()) {
    require(`${__hooks}/lib/photo_review.js`).checkOwn(e, url)
  }
  e.next()
}, "items")

// ── Receipt photos ─────────────────────────────────────────────────────────
// The receipt's data matters more than its picture: one that isn't accepted
// is left out and the receipt is saved without it.
onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth()) return e.next()
  e.record.set("review", "")
  const files = e.record.getUnsavedFiles("photo")
  const R = require(`${__hooks}/lib/photo_review.js`)
  const uid = R.userId(e)
  if (files.length && uid) {
    let verdict = "unreadable"
    let sha = ""
    try {
      R.checkMayAdd(e)
      if (files.length === 1 && files[0].size <= R.MAX_BYTES) {
        const bytes = R.readUpload(files[0])
        if (R.mediaType(bytes)) ({ verdict, sha } = R.reviewBytes(bytes))
      }
    } catch (err) {
      console.warn("[babelcart/photo-review] receipt photo left out:", err)
    }
    if (!verdict) e.record.set("review", "pending")
    else if (verdict === "shopping") e.record.set("review", "ok")
    else {
      e.record.set("photo", "")
      if (verdict !== "unreadable") R.report($app, uid, verdict, "receipt", R.clientIp(e), sha)
    }
  }
  e.next()
}, "receipts")

onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    if (e.record.getUnsavedFiles("photo").length) throw new BadRequestError("A receipt's photo can't be changed")
    e.record.set("review", e.record.original().getString("review"))
  }
  e.next()
}, "receipts")

// ── users.avatar ───────────────────────────────────────────────────────────
// PocketBase's own field, which the app doesn't use (avatars are a letter on
// a colour): not a way in for unreviewed pictures.
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.record.getUnsavedFiles("avatar").length) throw new BadRequestError("photo_not_allowed")
  e.next()
}, "users")

onRecordUpdateRequest((e) => {
  if (!e.hasSuperuserAuth() && e.record.getUnsavedFiles("avatar").length) throw new BadRequestError("photo_not_allowed")
  e.next()
}, "users")

// GET /api/babelcart/photo-review   (admins)
//   →  { incidents: [...], off: [{ id, name, tag }], pending }
routerAdd("GET", "/api/babelcart/photo-review", (e) => {
  const { isAdmin } = require(`${__hooks}/lib/members.js`)
  const { readJson } = require(`${__hooks}/lib/notify.js`)
  if (!isAdmin(e)) throw new ForbiddenError("Admins only")
  const incidents = $app.findRecordsByFilter("photo_incidents", "id != ''", "-created_at", 200, 0).map((r) => {
    const raw = r.get("lists")
    let lists = []
    try { lists = JSON.parse(toString(raw)) || [] } catch (_) { /* none */ }
    return {
      id: r.id, user_id: r.getString("user_id"), user_name: r.getString("user_name"), user_tag: r.getString("user_tag"),
      verdict: r.getString("verdict"), source: r.getString("source"), ip: r.getString("ip"),
      lists: lists, created_at: r.getString("created_at").replace(" ", "T"),
    }
  })
  const off = $app.findRecordsByFilter("photo_blocks", "id != ''", "-created_at", 0, 0).map((b) => {
    const id = b.getString("user_id")
    try {
      const u = $app.findRecordById("users", id)
      return { id: id, name: u.getString("name"), tag: u.getString("tag") }
    } catch (_) {
      return null // the account is gone
    }
  }).filter(Boolean)
  const pending = $app.findRecordsByFilter("item_photos", "review = 'pending'", "", 0, 0).length +
    $app.findRecordsByFilter("receipts", "review = 'pending'", "", 0, 0).length
  return e.json(200, { incidents: incidents, off: off, pending: pending })
}, $apis.requireAuth())

// POST /api/babelcart/photo-uploads   (admins)   { user: id or tag, off }
routerAdd("POST", "/api/babelcart/photo-uploads", (e) => {
  const { isAdmin } = require(`${__hooks}/lib/members.js`)
  if (!isAdmin(e)) throw new ForbiddenError("Admins only")
  const body = e.requestInfo().body || {}
  const key = String(body.user || "").trim()
  if (!key || typeof body.off !== "boolean") throw new BadRequestError("Provide 'user' and 'off'")
  let user
  try {
    user = $app.findFirstRecordByFilter("users", "id = {:k} || tag = {:t}", { k: key, t: key.toUpperCase() })
  } catch (_) {
    throw new NotFoundError("No such user")
  }
  require(`${__hooks}/lib/photo_review.js`).setBlocked($app, user.id, body.off)
  return e.json(200, { id: user.id, name: user.getString("name"), off: body.off })
}, $apis.requireAuth())
