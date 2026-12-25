/// <reference path="../pb_data/types.d.ts" />

// Photo review (pb_hooks/lib/photo_review.js). Additive only:
// · item_photos.review: "" (from before the review: shown as always), "ok",
//   or "pending" (Claude couldn't be reached: the file isn't served yet).
// · receipts.review: the same for a receipt's picture.
// · photo_blocks: users who can't add photos any more. A collection of its
//   own, with no access from the API: in the user's record, saving the
//   profile at the same moment could undo it.
// · photo_incidents: one row per photo that was refused. Never the photo.
//   Read by admins; written only by the server.

migrate((app) => {
  const photos = app.findCollectionByNameOrId("item_photos");
  if (!photos.fields.getByName("review")) {
    photos.fields.add(new TextField({ name: "review" }));
    app.save(photos);
  }
  const receipts = app.findCollectionByNameOrId("receipts");
  if (!receipts.fields.getByName("review")) {
    receipts.fields.add(new TextField({ name: "review" }));
    app.save(receipts);
  }
  app.save(new Collection({
    type: "base",
    name: "photo_blocks",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "user_id", required: true },
      { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_photo_blocks_user ON photo_blocks (user_id)"],
  }));
  const ADMIN = "@request.auth.is_admin = true";
  app.save(new Collection({
    type: "base",
    name: "photo_incidents",
    listRule: ADMIN,
    viewRule: ADMIN,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      // Plain text, not relations: the record must outlive the account.
      { type: "text", name: "user_id" },
      { type: "text", name: "user_name" },
      { type: "text", name: "user_tag" },
      { type: "text", name: "verdict", required: true },
      { type: "text", name: "source" },
      { type: "text", name: "ip" },
      // Fingerprint of the picture: the same one tried again counts once.
      { type: "text", name: "sha" },
      // Lists the user was in at that moment: { id, name, members: [{ id, name, tag }] }
      { type: "json", name: "lists" },
      { type: "autodate", name: "created_at", onCreate: true, onUpdate: false },
    ],
    indexes: ["CREATE INDEX idx_photo_incidents_user ON photo_incidents (user_id, created_at)"],
  }));
}, (app) => {
  app.delete(app.findCollectionByNameOrId("photo_incidents"));
  app.delete(app.findCollectionByNameOrId("photo_blocks"));
  const receipts = app.findCollectionByNameOrId("receipts");
  receipts.fields.removeByName("review");
  app.save(receipts);
  const photos = app.findCollectionByNameOrId("item_photos");
  photos.fields.removeByName("review");
  app.save(photos);
});
