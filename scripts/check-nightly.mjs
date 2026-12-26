// Every night (task "BabelCart - revisión nocturna"): is everything all right?
// Only looks; it never changes the data. Warns on the screen only when
// something is wrong; the result of each night goes to Copias\revision.log.
//
//   node scripts/check-nightly.mjs [--quiet] [--data <pb_data>] [--backups J:\Backups\BabelCart]
//                                  [--url http://127.0.0.1:8090] [--no-public]
import { DatabaseSync } from "node:sqlite";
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
const backups = path.resolve(arg("backups", "J:\\Backups\\BabelCart"));
const local = arg("url", "http://127.0.0.1:8090");
const out = path.resolve(arg("out", path.join(root, "Copias")));
const quiet = process.argv.includes("--quiet");
const stateFile = path.join(out, "revision.json");

const problems = [];
const notes = [];
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

// ── Does it answer? Three tries: a passing cut is not news.
async function answers(name, url, test) {
  let why = "";
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 10_000));
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
      const text = await res.text();
      if (res.ok && test(text)) return text;
      why = `respuesta ${res.status}`;
    } catch (err) { why = String(err?.cause?.code ?? err?.name ?? err); }
  }
  problems.push(`${name} no responde bien (${why})`);
  return null;
}
await answers("El servidor", `${local}/api/health`, (t) => t.includes("healthy"));
await answers("La app en el servidor", `${local}/ShoppingList/`, (t) => t.includes("assets/index-"));
if (!process.argv.includes("--no-public")) {
  const env = /VITE_PB_URL=(https:\S+)/.exec(["", ".production", ".local"].map((s) => {
    try { return fs.readFileSync(path.join(root, ".env" + s), "utf8"); } catch { return ""; }
  }).join("\n"));
  if (env) await answers("El servidor desde internet", `${env[1]}/api/health`, (t) => t.includes("healthy"));
  await answers("La app en GitHub", "https://sentinelio.github.io/ShoppingList/", (t) => t.includes("assets/index-"));
}

// ── The data.
const counts = {};
const db = new DatabaseSync(path.join(data, "data.db"), { readOnly: true });
try {
  db.exec("PRAGMA busy_timeout = 10000");
  const ok = db.prepare("PRAGMA integrity_check").get().integrity_check;
  if (ok !== "ok") problems.push(`La base de datos está dañada: ${ok}`);
  const n = (sql) => db.prepare(sql).get().n;
  for (const t of ["users", "lists", "list_members", "items", "purchases", "dictionary", "pending_products"]) {
    try { counts[t] = n(`SELECT count(*) n FROM "${t}"`); } catch { problems.push(`Falta la tabla ${t}`); }
  }
  const lost = [];
  for (const c of db.prepare("SELECT id, name, fields FROM _collections WHERE type != 'view'").all()) {
    for (const f of JSON.parse(c.fields).filter((x) => x.type === "file")) {
      for (const r of db.prepare(`SELECT id, "${f.name}" v FROM "${c.name}" WHERE "${f.name}" NOT IN ('', '[]')`).all()) {
        for (const name of String(r.v).startsWith("[") ? JSON.parse(r.v) : [r.v]) {
          if (!fs.existsSync(path.join(data, "storage", c.id, r.id, name))) lost.push(`${c.name}/${r.id}`);
        }
      }
    }
  }
  if (lost.length) problems.push(`Faltan ${lost.length} ficheros de fotos (${lost.slice(0, 3).join(", ")})`);
  const orphans = n("SELECT count(*) n FROM items WHERE list_id NOT IN (SELECT id FROM lists)")
    + n("SELECT count(*) n FROM lists WHERE id NOT IN (SELECT list_id FROM list_members WHERE status = 'active')");
  if (orphans) notes.push(`${orphans} listas o productos sin dueño`);
  // Someone ticked something but the purchase wasn't written.
  const unlogged = n(`SELECT count(*) n FROM items WHERE checked = 1 AND checked_at > datetime('now', '-1 day')
    AND id NOT IN (SELECT item_id FROM purchases)`);
  if (unlogged) problems.push(`${unlogged} productos comprados ayer sin su compra apuntada`);
  if (counts.pending_products) notes.push(`${counts.pending_products} palabras por traducir`);
} finally { db.close(); }

// Against the night before: a sharp drop is news.
const before = json(stateFile);
for (const [t, was] of Object.entries(before?.counts ?? {})) {
  if (!["users", "lists", "list_members", "purchases", "dictionary"].includes(t)) continue;
  if (was >= 4 && counts[t] < was * 0.7) problems.push(`${t} ha bajado de ${was} a ${counts[t]}`);
}

// ── What went wrong today, from the server's own log.
const logs = path.join(data, "auxiliary.db");
if (fs.existsSync(logs)) {
  const lg = new DatabaseSync(logs, { readOnly: true });
  try {
    lg.exec("PRAGMA busy_timeout = 10000");
    const rows = lg.prepare(`SELECT message m, count(*) n FROM _logs WHERE created > strftime('%Y-%m-%d %H:%M:%fZ', 'now', '-1 day')
      AND (cast(json_extract(data, '$.status') AS integer) >= 500 OR (level >= 8 AND json_extract(data, '$.type') IS NOT 'request'))
      GROUP BY m ORDER BY n DESC`).all();
    const total = rows.reduce((s, r) => s + r.n, 0);
    if (total) problems.push(`${total} errores del servidor hoy: ${rows.slice(0, 3).map((r) => `${r.m} ×${r.n}`).join("; ").slice(0, 200)}`);
    const busy = lg.prepare(`SELECT count(*) n FROM _logs WHERE created > strftime('%Y-%m-%d %H:%M:%fZ', 'now', '-1 day')`).get().n;
    if (busy > 50_000) problems.push(`Actividad muy alta: ${busy} peticiones en un día (¿un bot?)`);
    const grew = (counts.users ?? 0) - (before?.counts?.users ?? counts.users ?? 0);
    if (grew > 100) problems.push(`${grew} cuentas nuevas en un día (¿un bot?)`);
  } finally { lg.close(); }
}

// ── The weekly copy, and room on the disks.
const DAY = 86400_000;
try {
  const last = fs.readdirSync(backups).filter((n) => /^\d{4}-\d\d-\d\d$/.test(n)).sort().at(-1);
  const age = last ? (Date.now() - new Date(last).getTime()) / DAY : Infinity;
  if (age > 9) problems.push(last ? `La última copia de seguridad es del ${last}` : "No hay ninguna copia de seguridad");
  else notes.push(`copia del ${last}`);
} catch { problems.push(`No se puede leer la carpeta de copias (${backups})`); }
for (const dir of [data, backups]) {
  try {
    const s = fs.statfsSync(dir), free = (s.bavail * s.bsize) / 2 ** 30;
    if (free < 10) problems.push(`Quedan solo ${free.toFixed(1)} GB en ${path.parse(dir).root}`);
  } catch { /* said above */ }
}

// ── Result.
const now = new Date();
const two = (n) => String(n).padStart(2, "0");
const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
const line = `${stamp} ${problems.length ? "PROBLEMAS: " + problems.join(" | ") : "OK"} · ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}${notes.length ? " · " + notes.join(", ") : ""}`;
fs.mkdirSync(out, { recursive: true });
fs.appendFileSync(path.join(out, "revision.log"), line + "\n");
fs.writeFileSync(stateFile, JSON.stringify({ at: stamp, counts }));
console.log(line);
if (problems.length) {
  if (!quiet) {
    try { execFileSync("msg.exe", ["*", "/TIME:86400", `BabelCart: la revisión de esta noche ha encontrado algo. ${problems.join(" | ").slice(0, 200)}`], { stdio: "ignore" }); } catch { /* nobody is logged in: the log has it */ }
  }
  process.exitCode = 1;
}
