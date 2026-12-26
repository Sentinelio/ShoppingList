// Weekly copy (Sundays 3:30) of the live PocketBase data to another disk, with the service
// running. Scheduled task "BabelCart - copia nocturna".
//
//   node scripts/backup-nightly.mjs [--to J:\Backups\BabelCart] [--data <pb_data>] [--quiet]
//
// The databases are only read, through SQLite's online backup, so the copy is
// consistent even while people use the app. A copy counts only once its
// integrity, its records and its files are checked; until then it's called
// ".partial" and no older copy is removed.
// Kept: the last 30 copies, plus the first one of each of the last 12 months.
// If the people, lists or purchases drop sharply against the last good copy,
// the copy is kept but marked with SOSPECHOSA.txt, it warns every time and no
// old copy is removed. If the drop was right, delete that file.
// To restore: stop the service and put a copy's pb_data in Servidor\.
import { DatabaseSync, backup } from "node:sqlite";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const data = path.resolve(arg("data", path.join(root, "Servidor", "pb_data")));
const target = path.resolve(arg("to", "J:\\Backups\\BabelCart"));
const quiet = process.argv.includes("--quiet");

const KEEP_LAST = 30;
const KEEP_MONTHS = 12;
// Working notes that aren't in git.
const SUSPECT = "SOSPECHOSA.txt";
const NOTES = ["MEJORAS.md", "HANDOFF.md", "Pruebas/tickets", "Pruebas/audit3/INFORME.md"];

const now = new Date();
const two = (n) => String(n).padStart(2, "0");
const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const stamp = `${day} ${two(now.getHours())}:${two(now.getMinutes())}`;

const logTo = (dir, line) => {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, "copia.log"), `${stamp} ${line}\n`);
  } catch { /* the other log is still written */ }
};

function files(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, base) : [path.relative(base, p)];
  });
}

const quoted = (name) => `"${name.replaceAll('"', '""')}"`;

// Opened for writing: a read-only connection would leave -wal/-shm files next to the copy.
function check(file) {
  const db = new DatabaseSync(file);
  try {
    const result = db.prepare("PRAGMA integrity_check").get().integrity_check;
    if (result !== "ok") throw new Error(`${path.basename(file)}: ${result}`);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
    let rows = 0;
    for (const t of tables) rows += db.prepare(`SELECT count(*) n FROM ${quoted(t.name)}`).get().n;
    return { tables: tables.length, rows };
  } finally {
    db.close();
  }
}

// Every file named by a record must be in the copy.
function missingFiles(dbFile, storage, readOnly) {
  const db = new DatabaseSync(dbFile, { readOnly });
  const missing = [];
  try {
    for (const c of db.prepare("SELECT id, name, fields FROM _collections WHERE type != 'view'").all()) {
      for (const f of JSON.parse(c.fields).filter((x) => x.type === "file")) {
        const rows = db.prepare(`SELECT id, ${quoted(f.name)} v FROM ${quoted(c.name)} WHERE ${quoted(f.name)} NOT IN ('', '[]')`).all();
        for (const r of rows) {
          const names = String(r.v).startsWith("[") ? JSON.parse(r.v) : [r.v];
          for (const n of names) if (!fs.existsSync(path.join(storage, c.id, r.id, n))) missing.push(path.join(c.id, r.id, n));
        }
      }
    }
  } finally {
    db.close();
  }
  return missing;
}

const copies = () => fs.readdirSync(target).filter((n) => /^\d{4}-\d\d-\d\d$/.test(n)).sort();

// What a copy that broke off left behind (they'd fill the disk). A ".old"
// without its new copy is that day's good one: it gets its name back.
function tidy() {
  for (const n of fs.readdirSync(target)) {
    const p = path.join(target, n);
    if (/^\d{4}-\d\d-\d\d\.partial$/.test(n)) fs.rmSync(p, { recursive: true, force: true });
    else if (/^\d{4}-\d\d-\d\d\.old$/.test(n)) {
      if (fs.existsSync(p.slice(0, -4))) fs.rmSync(p, { recursive: true, force: true });
      else fs.renameSync(p, p.slice(0, -4));
    }
  }
}

function copyFiles(from, to) {
  for (const f of files(from)) {
    fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true });
    try {
      fs.copyFileSync(path.join(from, f), path.join(to, f));
    } catch (err) {
      if (fs.existsSync(path.join(from, f))) throw err; // else: deleted meanwhile
    }
  }
}

function countRows(file) {
  const db = new DatabaseSync(file);
  try {
    const n = {};
    for (const t of ["users", "lists", "list_members", "purchases"]) {
      try { n[t] = db.prepare(`SELECT count(*) n FROM ${quoted(t)}`).get().n; } catch { n[t] = 0; }
    }
    return n;
  } finally {
    db.close();
  }
}

// "users 10 → 0", for what fell by more than 30% since the last good copy.
function drops(file) {
  let before = null;
  for (const n of copies().reverse()) {
    const db = path.join(target, n, "pb_data", "data.db");
    if (fs.existsSync(path.join(target, n, SUSPECT)) || !fs.existsSync(db)) continue;
    try { before = countRows(db); break; } catch { /* unreadable: compare with an earlier one */ }
  }
  if (!before) return [];
  const now = countRows(file);
  return Object.keys(now).filter((t) => before[t] >= 4 && now[t] < before[t] * 0.7).map((t) => `${t} ${before[t]} → ${now[t]}`);
}

function prune() {
  const all = copies();
  const keep = new Set(all.slice(-KEEP_LAST));
  const months = new Map();
  for (const n of all) if (!months.has(n.slice(0, 7))) months.set(n.slice(0, 7), n);
  for (const n of [...months.values()].slice(-KEEP_MONTHS)) keep.add(n);
  const old = all.filter((n) => !keep.has(n));
  for (const n of old) fs.rmSync(path.join(target, n), { recursive: true, force: true });
  return old.length;
}

async function run() {
  if (!fs.existsSync(path.join(data, "data.db"))) throw new Error(`no database in ${data}`);
  const final = path.join(target, day);
  const partial = final + ".partial";
  fs.mkdirSync(target, { recursive: true });
  tidy();
  const out = path.join(partial, "pb_data");
  fs.mkdirSync(out, { recursive: true });

  const report = [];
  for (const name of ["data.db", "auxiliary.db"]) {
    if (!fs.existsSync(path.join(data, name))) continue;
    const source = new DatabaseSync(path.join(data, name), { readOnly: true });
    try {
      await backup(source, path.join(out, name));
    } finally {
      source.close();
    }
    const c = check(path.join(out, name));
    report.push(`${name} ${c.tables} tablas/${c.rows} filas`);
  }

  // After the database, so the files of every record copied are already there.
  const storage = path.join(data, "storage");
  if (fs.existsSync(storage)) copyFiles(storage, path.join(out, "storage"));
  const missing = missingFiles(path.join(out, "data.db"), path.join(out, "storage"), false);
  // Missing in the original too: deleted during the copy, or lost from before.
  const lost = missing.filter((m) => fs.existsSync(path.join(storage, m)));
  if (lost.length) throw new Error(`${lost.length} files are not in the copy`);
  report.push(`${files(path.join(out, "storage")).length} ficheros`);
  const gone = missing.length ? missingFiles(path.join(data, "data.db"), storage, true).length : 0;
  if (gone) report.push(`AVISO: ${gone} ficheros faltan en el original`);
  const fell = drops(path.join(out, "data.db"));
  if (fell.length) fs.writeFileSync(path.join(partial, SUSPECT), `${stamp} ${fell.join(", ")}\n`);

  for (const n of NOTES) {
    const from = path.join(root, n);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(partial, "notas", n), { recursive: true });
  }

  // A suspicious copy never takes the place of today's good one.
  if (fell.length && fs.existsSync(final) && !fs.existsSync(path.join(final, SUSPECT))) {
    fs.rmSync(partial, { recursive: true, force: true });
    throw new Error(`los datos han bajado mucho (${fell.join(", ")}); se conserva la copia buena de hoy`);
  }
  // Run twice in a day: the new copy replaces the earlier one, never leaving none.
  const previous = final + ".old";
  fs.rmSync(previous, { recursive: true, force: true });
  if (fs.existsSync(final)) fs.renameSync(final, previous);
  fs.renameSync(partial, final);
  fs.rmSync(previous, { recursive: true, force: true });

  if (fell.length) throw new Error(`los datos han bajado mucho desde la última copia buena: ${fell.join(", ")}. La copia está hecha (${final}) y no se ha borrado ninguna antigua`);
  const removed = prune();
  const bytes = files(final).reduce((s, f) => s + fs.statSync(path.join(final, f)).size, 0);
  return `OK ${final}: ${report.join(", ")}, ${(bytes / 1048576).toFixed(1)} MB${removed ? `, ${removed} copias antiguas borradas` : ""}`;
}

const localLog = path.join(root, "Copias");
try {
  const line = await run();
  logTo(target, line);
  logTo(localLog, line);
  console.log(line);
} catch (err) {
  const line = `FALLO ${err?.message ?? err}`;
  logTo(localLog, line);
  console.error(line);
  if (!quiet) {
    try {
      execFileSync("msg.exe", ["*", "/TIME:86400", `BabelCart: la copia de seguridad ha fallado. ${line}`], { stdio: "ignore" });
    } catch { /* nobody is logged in: the log has it */ }
  }
  process.exitCode = 1;
}
