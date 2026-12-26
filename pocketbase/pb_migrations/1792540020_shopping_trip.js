/// <reference path="../pb_data/types.d.ts" />

// Additive only.
// · items.substitute / substitute_tr: what to take when there isn't any, as
//   written and in the languages the dictionary knows. purchases remember it
//   for the next time the product is added, like photo and brand.
// · items.claimed_by / claimed_at: who said "I'll get it", and when. The
//   server sets the time and lets go after 24 h
//   (pb_hooks/babelcart_claims.pb.js). It stops nobody from buying it.
// · aisles: the order each person walks the store in, per list. Personal.

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const lists = app.findCollectionByNameOrId("lists");

  const items = app.findCollectionByNameOrId("items");
  items.fields.add(new TextField({ name: "substitute", max: 200 }));
  items.fields.add(new JSONField({ name: "substitute_tr", maxSize: 20000 }));
  items.fields.add(new RelationField({ name: "claimed_by", collectionId: users.id, maxSelect: 1, cascadeDelete: false }));
  items.fields.add(new DateField({ name: "claimed_at" }));
  app.save(items);

  const purchases = app.findCollectionByNameOrId("purchases");
  purchases.fields.add(new TextField({ name: "substitute", max: 200 }));
  purchases.fields.add(new JSONField({ name: "substitute_tr", maxSize: 20000 }));
  app.save(purchases);

  const own = "@request.auth.id != '' && user_id = @request.auth.id";
  const mine = `${own} && list_id.active_members.id ?= @request.auth.id`;
  app.save(new Collection({
    type: "base",
    name: "aisles",
    listRule: own,
    viewRule: own,
    createRule: mine,
    updateRule: `${mine} && @request.body.list_id:isset = false && @request.body.user_id:isset = false`,
    deleteRule: own,
    fields: [
      { type: "relation", name: "list_id", required: true, collectionId: lists.id, cascadeDelete: true, maxSelect: 1 },
      { type: "relation", name: "user_id", required: true, collectionId: users.id, cascadeDelete: true, maxSelect: 1 },
      { type: "json", name: "categories", maxSize: 20000 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_aisles_list_user ON aisles (list_id, user_id)"],
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("aisles"));
  for (const [name, fields] of [["items", ["substitute", "substitute_tr", "claimed_by", "claimed_at"]], ["purchases", ["substitute", "substitute_tr"]]]) {
    const c = app.findCollectionByNameOrId(name);
    for (const f of fields) c.fields.removeByName(f);
    app.save(c);
  }
});
