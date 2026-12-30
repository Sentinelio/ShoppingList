/// <reference path="../pb_data/types.d.ts" />

// Prices shared between all the users go through /api/babelcart/prices
// (pb_hooks/babelcart_prices.pb.js), without saying whose they are. The old
// price book, which did say it and the app doesn't use, is only for admins.

const ADMIN = '@request.auth.id != "" && @request.auth.is_admin = true';

migrate((app) => {
  const book = app.findCollectionByNameOrId("product_prices");
  book.listRule = ADMIN;
  book.viewRule = ADMIN;
  app.save(book);

  const prices = app.findCollectionByNameOrId("item_prices");
  prices.indexes = prices.indexes.concat(["CREATE INDEX idx_item_prices_shared ON item_prices (product_key, created_at)"]);
  app.save(prices);
}, (app) => {
  const book = app.findCollectionByNameOrId("product_prices");
  book.listRule = '@request.auth.id != ""';
  book.viewRule = '@request.auth.id != ""';
  app.save(book);
  const prices = app.findCollectionByNameOrId("item_prices");
  prices.indexes = prices.indexes.filter((i) => i.indexOf("idx_item_prices_shared") < 0);
  app.save(prices);
});
