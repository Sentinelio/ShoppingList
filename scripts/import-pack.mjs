// Imports a catalog pack into the dictionary of a server on this computer,
// with the same rules as Admin → Catalog → Import.
//   node --no-warnings scripts/import-pack.mjs <pack.json> merge|overwrite [server folder] [--apply]
// Without --apply it only says what it would do.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { parseCatalogFile, planImport } from "../src/lib/catalogIO.ts";

const args = process.argv.slice(2).filter(a => a !== "--apply");
const apply = process.argv.includes("--apply");
const [pack, mode, folder = "Servidor"] = args;
if (!pack || !["merge", "overwrite"].includes(mode)) throw new Error("usage: import-pack.mjs <pack.json> merge|overwrite [server folder] [--apply]");
const server = path.resolve(folder);

const json = (text, none) => { try { return JSON.parse(text) ?? none; } catch { return none; } };
const planNow = () => {
  const db = new DatabaseSync(path.join(server, "pb_data", "data.db"), { readOnly: true });
  try {
    const rows = db.prepare("select * from dictionary").all()
      .map(r => ({ ...r, translations: json(r.translations, {}), aliases: json(r.aliases, null), is_brand: !!r.is_brand }));
    const parsed = parseCatalogFile(fs.readFileSync(pack, "utf8"), path.basename(pack));
    if (parsed.invalid.length) throw new Error(`${parsed.invalid.length} unreadable rows`);
    return planImport(parsed.entries, rows, mode);
  } finally { db.close(); }
};

const plan = planNow();
console.log(`${path.basename(pack)} (${mode}): ${plan.create.length} new, ${plan.update.length} changed, ${plan.unchanged} the same`);
if (apply && plan.create.length + plan.update.length) {
  const file = path.join(server, "catalog-plan.json");
  fs.writeFileSync(file, JSON.stringify({ create: plan.create, update: plan.update.map(u => ({ id: u.id, data: u.data })) }));
  try {
    console.log(execFileSync(path.join(server, "pocketbase.exe"), ["catalog-import", file, "--dir=" + path.join(server, "pb_data")], { cwd: server, encoding: "utf8" }).trim());
  } finally { fs.rmSync(file, { force: true }); }
  const left = planNow();
  if (left.create.length + left.update.length) { console.error(`NOT everything was imported: ${left.create.length} new and ${left.update.length} changes left`); process.exitCode = 1; }
  else console.log("Checked: everything in the pack is in the dictionary.");
}
