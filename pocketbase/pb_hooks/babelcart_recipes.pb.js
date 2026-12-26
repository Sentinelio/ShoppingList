/// <reference path="../pb_data/types.d.ts" />

// BabelCart — recipes into a list (lib/recipes.js, migration 1792540021).
// All under /api/babelcart/recipes/. Each change goes in one transaction, so
// two people adding recipes at once still add up.
// Each handler runs isolated: shared code is loaded with require() inside it.

// { url } → { name, servings, lang, lines }: what the page says, as it says it.
routerAdd("POST", "/api/babelcart/recipes/read", (e) => {
  const r = require(`${__hooks}/lib/recipes.js`)
  const { clientIp } = require(`${__hooks}/lib/photo_review.js`)
  const url = r.text((e.requestInfo().body || {}).url, 2000)
  if (!url) throw new BadRequestError("recipe_link")
  if (r.overDaily($app, "recipe_reads", e.auth.id, r.DAILY_READS)) throw new TooManyRequestsError("recipe_daily_limit")
  const page = r.inTurn($app, e.auth.id, clientIp(e), () => r.readPage(r.fetchPage(url)))
  if (!page) throw new BadRequestError("recipe_none")
  return e.json(200, page)
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// { id, list_id, name, url, servings, wanted, ingredients } → the recipe.
// `id` is made by the app: sent again after a lost answer, it isn't added twice.
routerAdd("POST", "/api/babelcart/recipes/add", (e) => {
  const r = require(`${__hooks}/lib/recipes.js`)
  const { publicUrl } = require(`${__hooks}/lib/photo_review.js`)
  const body = e.requestInfo().body || {}
  const id = String(body.id || "")
  if (!/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("recipe_id")
  const name = r.text(body.name, 200)
  if (!name) throw new BadRequestError("recipe_name")
  const ingredients = r.cleanIngredients(body.ingredients)
  let list
  try { list = $app.findRecordById("lists", String(body.list_id || "")) } catch (_) { throw new NotFoundError("list") }
  if (list.getStringSlice("active_members").indexOf(e.auth.id) < 0) throw new NotFoundError("list")
  try {
    const before = $app.findRecordById("recipes", id)
    if (before.getString("list_id") !== list.id) throw new BadRequestError("recipe_id")
    return e.json(200, before)
  } catch (err) {
    if (err instanceof BadRequestError) throw err
  }
  if (r.overDaily($app, "recipe_adds", e.auth.id, r.DAILY_ADDS)) throw new TooManyRequestsError("recipe_daily_limit")
  let made
  $app.runInTransaction((tx) => {
    if (tx.countRecords("recipes", $dbx.hashExp({ list_id: list.id })) >= r.MAX_RECIPES) throw new BadRequestError("recipe_too_many")
    made = new Record(tx.findCollectionByNameOrId("recipes"))
    made.set("id", id)
    made.set("list_id", list.id)
    made.set("added_by", e.auth.id)
    made.set("name", name)
    made.set("url", publicUrl(r.text(body.url, 2000)))
    made.set("servings", r.people(body.servings))
    made.set("wanted", r.people(body.wanted))
    made.set("ingredients", ingredients)
    tx.save(made)
    r.putIn(tx, made, e.auth)
  })
  return e.json(200, made)
}, $apis.requireAuth("users"), $apis.bodyLimit(512 * 1024))

// { id, wanted } → the recipe, for that many.
routerAdd("POST", "/api/babelcart/recipes/servings", (e) => {
  const r = require(`${__hooks}/lib/recipes.js`)
  const body = e.requestInfo().body || {}
  const wanted = r.people(body.wanted)
  if (!wanted) throw new BadRequestError("recipe_servings")
  let recipe
  $app.runInTransaction((tx) => {
    try { recipe = tx.findRecordById("recipes", String(body.id || "")) } catch (_) { throw new NotFoundError("recipe") }
    if (tx.findRecordById("lists", recipe.getString("list_id")).getStringSlice("active_members").indexOf(e.auth.id) < 0) throw new NotFoundError("recipe")
    if (!recipe.getFloat("servings")) throw new BadRequestError("recipe_servings")
    recipe.set("wanted", wanted)
    tx.save(recipe)
    r.resize(tx, recipe)
  })
  return e.json(200, recipe)
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// { id } → {}: out of the list, with only what it asked for.
routerAdd("POST", "/api/babelcart/recipes/remove", (e) => {
  const r = require(`${__hooks}/lib/recipes.js`)
  const id = String((e.requestInfo().body || {}).id || "")
  $app.runInTransaction((tx) => {
    let recipe
    try { recipe = tx.findRecordById("recipes", id) } catch (_) { throw new NotFoundError("recipe") }
    if (tx.findRecordById("lists", recipe.getString("list_id")).getStringSlice("active_members").indexOf(e.auth.id) < 0) throw new NotFoundError("recipe")
    r.takeOut(tx, recipe)
    tx.delete(recipe)
  })
  return e.json(200, {})
}, $apis.requireAuth("users"), $apis.bodyLimit(8192))

// What each recipe asks for is only written here, not by the phones.
onRecordCreateRequest((e) => {
  e.record.set("recipes", null)
  e.next()
}, "items")

onRecordUpdateRequest((e) => {
  const before = e.record.original()
  e.record.set("recipes", before.get("recipes"))
  require(`${__hooks}/lib/recipes.js`).followChange(e.record, before)
  e.next()
}, "items")
