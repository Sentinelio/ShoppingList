/// <reference path="../pb_data/types.d.ts" />

// Additive only.
// · shopping: who is buying right now in each list. One row per person and
//   list, gone when they finish or 3 hours after the last sign of life
//   (pb_hooks/babelcart_shopping.pb.js, which also writes the times).
//   seen_at: they have seen what the others added up to then.

migrate((app) => {
  const active = "list_id.active_members.id ?= @request.auth.id";
  const mine = `@request.auth.id != '' && user_id = @request.auth.id && ${active}`;
  const read = `@request.auth.id != '' && (${active} || @request.auth.is_admin = true)`;
  const relation = (name, to) => ({ type: "relation", name, required: true, collectionId: app.findCollectionByNameOrId(to).id, cascadeDelete: true, maxSelect: 1 });
  app.save(new Collection({
    type: "base",
    name: "shopping",
    listRule: read,
    viewRule: read,
    createRule: mine,
    updateRule: `${mine} && @request.body.list_id:isset = false && @request.body.user_id:isset = false`,
    deleteRule: "@request.auth.id != '' && user_id = @request.auth.id",
    fields: [
      relation("list_id", "lists"),
      relation("user_id", "users"),
      { type: "date", name: "started_at" },
      { type: "date", name: "until" },
      { type: "date", name: "seen_at" },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_shopping_list_user ON shopping (list_id, user_id)"],
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("shopping"));
});
