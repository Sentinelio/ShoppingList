/// <reference path="../pb_data/types.d.ts" />

// Additive only.
// · recipes: the ones added to a list, with what each asks for (at `servings`)
//   and for how many it was added (`wanted`). Written only by the server
//   (pb_hooks/babelcart_recipes.pb.js); its members read them.
// · items.recipes: how much of the product each recipe asks for, so that
//   taking one out takes away only its part (pb_hooks/lib/recipes.js).
// · purchases.recipes: which ones it was bought for, to see it later.

migrate((app) => {
  const lists = app.findCollectionByNameOrId("lists");
  const users = app.findCollectionByNameOrId("users");
  const member = "@request.auth.id != '' && list_id.active_members.id ?= @request.auth.id";

  app.save(new Collection({
    type: "base",
    name: "recipes",
    listRule: member,
    viewRule: member,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "relation", name: "list_id", required: true, collectionId: lists.id, cascadeDelete: true, maxSelect: 1 },
      { type: "relation", name: "added_by", collectionId: users.id, cascadeDelete: false, maxSelect: 1 },
      { type: "text", name: "name", required: true, max: 200 },
      { type: "text", name: "url", max: 2000 },
      { type: "number", name: "servings", min: 0, max: 100 },
      { type: "number", name: "wanted", min: 0, max: 100 },
      { type: "json", name: "ingredients", maxSize: 400000 },
      { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE INDEX idx_recipes_list ON recipes (list_id)"],
  }));

  const items = app.findCollectionByNameOrId("items");
  items.fields.add(new JSONField({ name: "recipes", maxSize: 60000 }));
  app.save(items);

  const purchases = app.findCollectionByNameOrId("purchases");
  purchases.fields.add(new JSONField({ name: "recipes", maxSize: 60000 }));
  app.save(purchases);
}, (app) => {
  app.delete(app.findCollectionByNameOrId("recipes"));
  const items = app.findCollectionByNameOrId("items");
  items.fields.removeByName("recipes");
  app.save(items);
  const purchases = app.findCollectionByNameOrId("purchases");
  purchases.fields.removeByName("recipes");
  app.save(purchases);
});
