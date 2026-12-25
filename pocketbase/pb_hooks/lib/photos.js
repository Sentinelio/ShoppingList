// Item photos (collection item_photos) that no item and no purchase uses
// any more: deleted once they are older than `days` (a photo just uploaded
// may not be saved into its item yet). Their files go with the record.
//
// A photo is stored in items/purchases as the URL the app gets from
// pb.files.getURL(): /api/files/<collection ID>/<record id>/<file>. The
// collection part can be its id or its name, so only the record id (unique,
// 15 characters) is looked for.
function cleanOrphanPhotos(app, days) {
  const cutoff = new Date(Date.now() - days * 864e5).toISOString().replace("T", " ")
  const old = app.findRecordsByFilter("item_photos", "created_at < {:cutoff}", "created_at", 0, 0, { cutoff: cutoff })
  let deleted = 0
  for (const p of old) {
    const id = p.id
    const row = new DynamicModel({ n: 0 })
    app.db()
      .newQuery("SELECT (SELECT count(*) FROM items WHERE photo LIKE {:pat}) + (SELECT count(*) FROM purchases WHERE photo LIKE {:pat}) AS n")
      .bind({ pat: "%/" + id + "/%" })
      .one(row)
    if (row.n > 0) continue
    app.delete(p)
    deleted++
  }
  return deleted
}

module.exports = { cleanOrphanPhotos }
