/// <reference path="../pb_data/types.d.ts" />

// Additive only.
// · pending_products: products typed with a name the dictionary doesn't have,
//   waiting to be translated (pb_hooks/lib/pending.js). Admins read them and
//   can set one aside (ignored) or delete it; only the server adds them.
//   Starts with the untranslated purchases there already are.
// · dictionary.aliases: other names of an entry, by language ({"es": ["carne
//   picada"]}), so a synonym doesn't need an entry of its own.

migrate((app) => {
  const ADMIN = "@request.auth.is_admin = true";
  const dictionary = app.findCollectionByNameOrId("dictionary");
  if (!dictionary.fields.getByName("aliases")) {
    dictionary.fields.add(new JSONField({ name: "aliases", maxSize: 20000 }));
    app.save(dictionary);
  }
  app.save(new Collection({
    type: "base",
    name: "pending_products",
    listRule: ADMIN,
    viewRule: ADMIN,
    createRule: null,
    updateRule: ADMIN,
    deleteRule: ADMIN,
    fields: [
      { type: "text", name: "key", required: true },
      { type: "text", name: "name", required: true },
      { type: "text", name: "lang", required: true },
      { type: "number", name: "times" },
      { type: "bool", name: "ignored" },
      { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
      { type: "autodate", name: "updated_at", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_pending_products_key ON pending_products (`key`, lang)"],
  }));

  const { notePending, resolvePending, parse } = require(`${__hooks}/lib/pending.js`);
  for (const table of ["purchases", "items"]) {
    const rows = arrayOf(new DynamicModel({ original: "", translations: "" }));
    app.db().newQuery(`SELECT original, COALESCE(translations, '{}') AS translations FROM ${table} WHERE (SELECT count(*) FROM json_each(${table}.translations)) <= 2`).all(rows);
    for (const r of rows) notePending(app, r.original, parse(r.translations));
  }
  // The ones the dictionary has by now need no waiting.
  if (app.countRecords("pending_products")) {
    for (const entry of app.findAllRecords("dictionary")) resolvePending(app, entry);
  }
}, (app) => {
  app.delete(app.findCollectionByNameOrId("pending_products"));
  const dictionary = app.findCollectionByNameOrId("dictionary");
  dictionary.fields.removeByName("aliases");
  app.save(dictionary);
});
