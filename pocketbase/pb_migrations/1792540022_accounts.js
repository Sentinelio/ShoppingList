/// <reference path="../pb_data/types.d.ts" />

// Additive only. Accounts between the people of a list (pb_hooks/lib/accounts.js):
// · lists.split_costs: whether the list keeps them (its owners turn it on).
// · items.for_users: whom a product is for; nobody in it, for everyone.
// · purchases.for_users / expense: the same once bought, and in which shared
//   shopping it was counted.
// · expenses, debt_payments: read and written only through the server's
//   routes, which show each person their own part.
// Amounts are whole cents.

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const lists = app.findCollectionByNameOrId("lists");
  lists.fields.add(new BoolField({ name: "split_costs" }));
  app.save(lists);

  const items = app.findCollectionByNameOrId("items");
  items.fields.add(new RelationField({ name: "for_users", collectionId: users.id, maxSelect: 50, cascadeDelete: false }));
  app.save(items);

  const purchases = app.findCollectionByNameOrId("purchases");
  purchases.fields.add(new JSONField({ name: "for_users", maxSize: 5000 }));
  purchases.fields.add(new TextField({ name: "expense", max: 15 }));
  app.save(purchases);

  const closed = { type: "base", listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };
  const list = { type: "relation", name: "list_id", required: true, collectionId: lists.id, cascadeDelete: true, maxSelect: 1 };
  const dates = [
    { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
    { type: "autodate", name: "updated_at", onCreate: true, onUpdate: true },
  ];
  // People are kept by id and name: a debt outlives the account.
  app.save(new Collection(Object.assign({}, closed, {
    name: "expenses",
    fields: [
      list,
      { type: "text", name: "payer", required: true, max: 15 },
      { type: "text", name: "author", required: true, max: 15 },
      { type: "text", name: "currency", required: true, max: 3 },
      { type: "number", name: "total", min: 1, onlyInt: true },
      { type: "json", name: "common", maxSize: 5000 },
      { type: "json", name: "personal", maxSize: 200000 },
      { type: "json", name: "refunds", maxSize: 20000 },
      { type: "json", name: "shares", maxSize: 400000 },
      { type: "json", name: "names", maxSize: 20000 },
    ].concat(dates),
    indexes: ["CREATE INDEX idx_expenses_list ON expenses (list_id)"],
  })));
  app.save(new Collection(Object.assign({}, closed, {
    name: "debt_payments",
    fields: [
      list,
      { type: "text", name: "debtor", required: true, max: 15 },
      { type: "text", name: "creditor", required: true, max: 15 },
      { type: "text", name: "author", required: true, max: 15 },
      { type: "text", name: "currency", required: true, max: 3 },
      { type: "number", name: "amount", min: 1, onlyInt: true },
      { type: "bool", name: "forgiven" },
      { type: "json", name: "names", maxSize: 2000 },
    ].concat(dates),
    indexes: ["CREATE INDEX idx_debt_payments_list ON debt_payments (list_id)"],
  })));
}, (app) => {
  for (const name of ["expenses", "debt_payments"]) app.delete(app.findCollectionByNameOrId(name));
  for (const [name, fields] of [["lists", ["split_costs"]], ["items", ["for_users"]], ["purchases", ["for_users", "expense"]]]) {
    const c = app.findCollectionByNameOrId(name);
    for (const f of fields) c.fields.removeByName(f);
    app.save(c);
  }
});
