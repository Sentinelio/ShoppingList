/// <reference path="../pb_data/types.d.ts" />

// Deleting an account no longer deletes what that person bought from the
// history and statistics of lists shared with others: the purchase stays,
// without a buyer. user_id stops being required and stops cascading; no row
// changes and the rules stay the same.

migrate((app) => {
  const c = app.findCollectionByNameOrId("purchases");
  const user = c.fields.getByName("user_id");
  user.required = false;
  user.cascadeDelete = false;
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("purchases");
  const user = c.fields.getByName("user_id");
  user.cascadeDelete = true;
  app.save(c);
});
