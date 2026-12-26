/// <reference path="../pb_data/types.d.ts" />

// `pocketbase catalog-import <plan.json>`: applies a catalog pack from the
// server's own console (scripts/import-pack.mjs writes the plan, with the
// same rules as Admin → Catalog → Import). All or nothing. Entries are saved
// as usual, so the products waiting for them get translated.
$app.rootCmd.addCommand(new Command({
  use: "catalog-import",
  run: (cmd, args) => {
    const plan = JSON.parse(toString($os.readFile(args[0])))
    $app.runInTransaction((tx) => {
      for (const data of plan.create) {
        const row = new Record(tx.findCollectionByNameOrId("dictionary"))
        for (const k of Object.keys(data)) row.set(k, data[k])
        tx.save(row)
      }
      for (const u of plan.update) {
        const row = tx.findRecordById("dictionary", u.id)
        for (const k of Object.keys(u.data)) row.set(k, u.data[k])
        tx.save(row)
      }
    })
    console.log(`catalog-import: ${plan.create.length} new, ${plan.update.length} changed`)
  },
}))
