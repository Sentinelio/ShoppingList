// BabelCart — PocketBase backend test suite.
//
//   node --experimental-eventsource pocketbase/tests/run.mjs [options]
//   (or: npm run test:pb -- [options])
//
// Options / env:
//   --url <url>          PocketBase URL (env PB_URL, default http://127.0.0.1:8092)
//   --admin-email <e>    superuser email (env PB_ADMIN_EMAIL) — needed to flag a test
//                        user as is_admin. If no password is given, it is asked
//                        for on the terminal without echoing it (recommended).
//   --admin-pass <p>     superuser password (env PB_ADMIN_PASS). Avoid it: npm
//                        prints the full command line, password included.
//   (default)            never reaches Claude: the Claude routes are only checked
//                        for auth (401) and input validation (400). Safe against
//                        the real server, costs no API calls.
//   --dry-run            also check the request each Claude route would send
//                        (model, prompt). Server must run with BABELCART_DRY_RUN=1
//                        (local test instance only).
//   --live               call Claude for real (server must have ANTHROPIC_API_KEY).
//   --receipt <path>     image for the live parse-receipt test (optional)
//   --keep               don't delete the test users/lists at the end
//
// Every run creates its own throwaway users (<uuid>@babelcart.test) and lists,
// so it is safe to repeat against the real server.

import PocketBase from "pocketbase";
import { randomUUID, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { extname } from "node:path";

// ── args ──────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const flag = (name) => argv.includes(`--${name}`);

const URL_ = arg("url", process.env.PB_URL ?? "http://127.0.0.1:8092");
const ADMIN_EMAIL = arg("admin-email", process.env.PB_ADMIN_EMAIL);
let ADMIN_PASS = arg("admin-pass", process.env.PB_ADMIN_PASS);
const LIVE = flag("live");
const DRY = flag("dry-run");
if (LIVE && DRY) {
  console.error("--live and --dry-run are mutually exclusive");
  process.exit(2);
}
const MODE = LIVE ? "LIVE Claude" : DRY ? "dry run" : "no Claude calls";
const RECEIPT = arg("receipt", undefined);
const KEEP = flag("keep");

if (typeof EventSource === "undefined") {
  console.error("Run with: node --experimental-eventsource pocketbase/tests/run.mjs");
  process.exit(2);
}

// Reads a line from the terminal without echoing it.
function promptHidden(question) {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    console.error("--admin-email without a password needs an interactive terminal (or set PB_ADMIN_PASS).");
    process.exit(2);
  }
  return new Promise((resolve) => {
    process.stdout.write(question);
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") { // Enter / Ctrl+D
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") { // Ctrl+C
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1); // Backspace
        else value += ch;
      }
    };
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.resume();
  });
}

// ── tiny test harness ─────────────────────────────────────────────────────
let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push(name);
    console.log(`  ✗ ${name}\n      ${err?.message ?? err}`);
    if (err?.response && Object.keys(err.response).length) {
      console.log(`      ${JSON.stringify(err.response).slice(0, 400)}`);
    }
  }
}
function section(title) { console.log(`\n${title}`); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
async function rejects(promise, statuses, msg) {
  try {
    await promise;
  } catch (err) {
    if (statuses && !statuses.includes(err?.status)) {
      throw new Error(`${msg}: expected status ${statuses.join("/")}, got ${err?.status} (${err?.message})`);
    }
    return err;
  }
  throw new Error(`${msg}: request should have failed but succeeded`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Waits until `pred(events)` holds or times out.
async function waitFor(events, pred, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (pred(events)) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for realtime event (got ${events.map((e) => e.action).join(",") || "none"})`);
}

// ── helpers ───────────────────────────────────────────────────────────────
const created = { users: [], lists: [] };

// Same flow as the app: random email + long random password, then auth.
async function newUser(name, lang = "es") {
  const pb = new PocketBase(URL_);
  pb.autoCancellation(false);
  const email = `${randomUUID()}@babelcart.test`;
  const password = randomBytes(24).toString("base64url");
  const rec = await pb.collection("users").create({
    email, password, passwordConfirm: password, name, lang, country: "ES", avatar_color: "#f0883e",
  });
  await pb.collection("users").authWithPassword(email, password);
  created.users.push({ id: rec.id, email, password });
  return { pb, id: rec.id, name };
}

const memberRow = (pb, listId, userId) =>
  pb.collection("list_members").getFirstListItem(pb.filter("list_id = {:l} && user_id = {:u}", { l: listId, u: userId }));

// 1×1 PNG
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

// ── run ───────────────────────────────────────────────────────────────────
console.log(`BabelCart backend tests → ${URL_} (${MODE})`);

const su = new PocketBase(URL_);
su.autoCancellation(false);
if (ADMIN_EMAIL && !ADMIN_PASS) {
  ADMIN_PASS = await promptHidden(`Superuser password for ${ADMIN_EMAIL}: `);
}
if (ADMIN_EMAIL && ADMIN_PASS) {
  await su.collection("_superusers").authWithPassword(ADMIN_EMAIL, ADMIN_PASS);
}

const health = await fetch(`${URL_}/api/health`).then((r) => r.json());
assert(health.code === 200, "server not healthy");

const A = await newUser("Ana (owner)");
const B = await newUser("Bea (member)");
const C = await newUser("Carlos (outsider)");
const D = await newUser("Dani (pending)");

let list, item;

section("Users & admin flag");
await test("every new user gets a unique public ID (tag)", async () => {
  const TAG = /^[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{3}$/;
  const tags = [];
  for (const u of [A, B, C, D]) {
    const r = await u.pb.collection("users").getOne(u.id);
    assert(TAG.test(r.tag), `bad tag '${r.tag}'`);
    tags.push(r.tag);
  }
  eq(new Set(tags).size, tags.length, "tags unique");
});
await test("a tag sent on sign-up is ignored", async () => {
  const pb = new PocketBase(URL_);
  const email = `${randomUUID()}@babelcart.test`;
  const password = randomBytes(24).toString("base64url");
  const rec = await pb.collection("users").create({ email, password, passwordConfirm: password, name: "Tag forger", lang: "es", country: "ES", tag: "AAA-AAA" });
  created.users.push({ id: rec.id, email, password });
  assert(rec.tag && rec.tag !== "AAA-AAA", "client chose its own tag");
});
await test("nobody can change a tag", async () => {
  const before = (await A.pb.collection("users").getOne(A.id)).tag;
  await rejects(A.pb.collection("users").update(A.id, { tag: "ZZZ-ZZZ" }), [400, 403], "own tag change");
  if (su.authStore.isValid) await rejects(su.collection("users").update(A.id, { tag: "ZZZ-ZZZ" }), [400, 403], "superuser tag change");
  eq((await A.pb.collection("users").getOne(A.id)).tag, before, "tag unchanged");
});
await test("each user lists only themselves", async () => {
  const rows = await A.pb.collection("users").getFullList();
  eq(rows.map((r) => r.id), [A.id], "users list");
});
await test("any authed user can view a single profile", async () => {
  const b = await A.pb.collection("users").getOne(B.id);
  eq(b.name, B.name, "profile name");
});
await test("user can update own profile fields", async () => {
  const r = await A.pb.collection("users").update(A.id, { lang: "pl", last_seen_at: new Date().toISOString() });
  eq(r.lang, "pl", "lang");
});
await test("self-promotion to admin (update is_admin) is rejected", async () => {
  await rejects(A.pb.collection("users").update(A.id, { is_admin: true }), [400, 403, 404], "update is_admin");
  const me = await A.pb.collection("users").getOne(A.id);
  eq(me.is_admin, false, "is_admin after attempt");
});
await test("sign-up with is_admin=true is rejected", async () => {
  const pb = new PocketBase(URL_);
  const email = `${randomUUID()}@babelcart.test`;
  await rejects(
    pb.collection("users").create({ email, password: "x".repeat(20), passwordConfirm: "x".repeat(20), is_admin: true }),
    [400, 403],
    "create is_admin",
  );
});
await test("user cannot edit another user's profile", async () => {
  await rejects(A.pb.collection("users").update(B.id, { name: "hacked" }), [400, 403, 404], "update other");
});

section("Lists & membership");
await test("create list → creator becomes active owner (hook)", async () => {
  list = await A.pb.collection("lists").create({ name: "Test list", code: randomBytes(4).toString("hex").toUpperCase().slice(0, 6), created_by: A.id });
  created.lists.push(list.id);
  const fresh = await A.pb.collection("lists").getOne(list.id);
  eq(fresh.active_members, [A.id], "active_members");
  eq(fresh.owners, [A.id], "owners");
  eq(fresh.require_approval, true, "require_approval default");
  eq(fresh.who_can_approve, "owner", "who_can_approve default");
  eq(fresh.country, "ES", "country defaults to the creator's");
  const row = await memberRow(A.pb, list.id, A.id);
  eq([row.role, row.status], ["owner", "active"], "owner row");
});
await test("list country can be set on create and changed by a member", async () => {
  const l = await A.pb.collection("lists").create({ name: "PL list", code: "PL" + randomBytes(2).toString("hex").toUpperCase(), created_by: A.id, country: "PL" });
  try {
    eq(l.country, "PL", "explicit country");
    const r = await A.pb.collection("lists").update(l.id, { country: "DE" });
    eq(r.country, "DE", "updated country");
  } finally {
    await A.pb.collection("lists").delete(l.id); // keep created.lists indexes stable
  }
});
await test("create list with active_members in body is rejected", async () => {
  await rejects(
    A.pb.collection("lists").create({ name: "x", code: "ZZ" + randomBytes(2).toString("hex"), created_by: A.id, active_members: [A.id, C.id] }),
    [400, 403],
    "create with active_members",
  );
});
await test("create list on behalf of another user is rejected", async () => {
  await rejects(A.pb.collection("lists").create({ name: "x", code: "YY" + randomBytes(2).toString("hex"), created_by: B.id }), [400], "created_by other");
});
await test("owner cannot write active_members/owners directly", async () => {
  await rejects(A.pb.collection("lists").update(list.id, { active_members: [A.id, C.id] }), [400, 403, 404], "owner sets active_members");
  await rejects(A.pb.collection("lists").update(list.id, { "owners+": C.id }), [400, 403, 404], "owner adds owner");
});
await test("non-member cannot see the list", async () => {
  await rejects(C.pb.collection("lists").getOne(list.id), [404], "view list");
  const all = await C.pb.collection("lists").getFullList();
  assert(!all.some((l) => l.id === list.id), "list visible in listing");
});
await test("non-member cannot add themselves to active_members", async () => {
  await rejects(C.pb.collection("lists").update(list.id, { "active_members+": C.id }), [400, 403, 404], "active_members+");
  await rejects(C.pb.collection("lists").update(list.id, { active_members: [C.id] }), [400, 403, 404], "active_members=");
  const fresh = await A.pb.collection("lists").getOne(list.id);
  assert(!fresh.active_members.includes(C.id), "C ended up in active_members");
});
await test("non-member cannot create an active list_members row", async () => {
  await rejects(
    C.pb.collection("list_members").create({ list_id: list.id, user_id: C.id, role: "member", status: "active" }),
    [400, 403],
    "create list_members",
  );
  await rejects(
    C.pb.collection("list_members").create({ list_id: list.id, user_id: C.id, role: "member", status: "pending" }),
    [400, 403],
    "create pending list_members",
  );
});
await test("owner cannot create list_members rows either (server-only)", async () => {
  await rejects(
    A.pb.collection("list_members").create({ list_id: list.id, user_id: C.id, role: "member", status: "active" }),
    [400, 403],
    "owner create list_members",
  );
});

section("Join by code (with approval)");
await test("join with a wrong code → 404", async () => {
  await rejects(B.pb.send("/api/babelcart/join", { method: "POST", body: { code: "NOPE00" } }), [404], "bad code");
});
await test("join requires auth", async () => {
  const anon = new PocketBase(URL_);
  await rejects(anon.send("/api/babelcart/join", { method: "POST", body: { code: list.code } }), [401], "anon join");
});
await test("B joins → pending, sees request, can't read items", async () => {
  const res = await B.pb.send("/api/babelcart/join", { method: "POST", body: { code: list.code.toLowerCase() } });
  eq(res.status, "pending", "status");
  eq(res.list.id, list.id, "list id");
  assert(!("active_members" in res.list), "join response leaks member ids");
  const reqs = await B.pb.send("/api/babelcart/my-requests", { method: "GET" });
  eq(reqs.map((r) => [r.list_id, r.list_name]), [[list.id, "Test list"]], "my-requests");
  await rejects(B.pb.collection("lists").getOne(list.id), [404], "pending sees list");
  const fresh = await A.pb.collection("lists").getOne(list.id);
  assert(!fresh.active_members.includes(B.id), "pending in active_members");
});
await test("joining twice keeps a single pending row", async () => {
  const res = await B.pb.send("/api/babelcart/join", { method: "POST", body: { code: list.code } });
  eq(res.status, "pending", "status");
  const rows = await A.pb.collection("list_members").getFullList({ filter: A.pb.filter("list_id = {:l}", { l: list.id }) });
  eq(rows.length, 2, "member rows");
});
await test("pending user cannot approve themselves", async () => {
  const row = await memberRow(B.pb, list.id, B.id);
  await rejects(B.pb.collection("list_members").update(row.id, { status: "active" }), [400, 403, 404], "self-approve");
});
await test("owner approves B → B in active_members", async () => {
  const row = await memberRow(A.pb, list.id, B.id);
  await A.pb.collection("list_members").update(row.id, { status: "active" });
  const fresh = await B.pb.collection("lists").getOne(list.id);
  assert(fresh.active_members.includes(B.id), "B not active");
  assert(!fresh.owners.includes(B.id), "B became owner");
});

section("Approval / removal settings (007–009)");
await test("member (non-owner) can rename but not change settings", async () => {
  await B.pb.collection("lists").update(list.id, { name: "Renamed by B" });
  await rejects(B.pb.collection("lists").update(list.id, { require_approval: false }), [400, 403, 404], "member changes settings");
  await rejects(B.pb.collection("lists").update(list.id, { code: "HACKED" }), [400, 403, 404], "member changes code");
});
await test("D joins → pending; member B can't approve while who_can_approve=owner", async () => {
  const res = await D.pb.send("/api/babelcart/join", { method: "POST", body: { code: list.code } });
  eq(res.status, "pending", "status");
  const row = await memberRow(B.pb, list.id, D.id);
  await rejects(B.pb.collection("list_members").update(row.id, { status: "active" }), [400, 403, 404], "member approves");
});
await test("who_can_approve=any_member → B approves D", async () => {
  await A.pb.collection("lists").update(list.id, { who_can_approve: "any_member" });
  const row = await memberRow(B.pb, list.id, D.id);
  await B.pb.collection("list_members").update(row.id, { status: "active" });
  const fresh = await A.pb.collection("lists").getOne(list.id);
  assert(fresh.active_members.includes(D.id), "D not active");
});
await test("approver can't promote themselves to owner", async () => {
  const row = await memberRow(B.pb, list.id, B.id);
  await rejects(B.pb.collection("list_members").update(row.id, { role: "owner" }), [400, 403, 404], "self-promote");
});
await test("member B can't remove D while who_can_remove=owner", async () => {
  const row = await memberRow(B.pb, list.id, D.id);
  await rejects(B.pb.collection("list_members").delete(row.id), [400, 403, 404], "member removes");
});
await test("who_can_remove=any_member → B removes D → D loses access", async () => {
  await A.pb.collection("lists").update(list.id, { who_can_remove: "any_member" });
  const row = await memberRow(B.pb, list.id, D.id);
  await B.pb.collection("list_members").delete(row.id);
  await rejects(D.pb.collection("lists").getOne(list.id), [404], "D still sees list");
});
await test("require_approval=false → C joins directly as active", async () => {
  await A.pb.collection("lists").update(list.id, { require_approval: false });
  const res = await C.pb.send("/api/babelcart/join", { method: "POST", body: { code: list.code } });
  eq(res.status, "active", "status");
  const fresh = await C.pb.collection("lists").getOne(list.id);
  assert(fresh.active_members.includes(C.id), "C not active");
});
await test("C leaves (deletes own row) → loses access", async () => {
  const row = await memberRow(C.pb, list.id, C.id);
  await C.pb.collection("list_members").delete(row.id);
  await rejects(C.pb.collection("lists").getOne(list.id), [404], "C still sees list");
  await A.pb.collection("lists").update(list.id, { require_approval: true, who_can_approve: "owner", who_can_remove: "owner" });
});

section("Items, realtime, prices, comments, history");
const bEvents = [];
let unsubB = null;
await test("B subscribes to items of the list (realtime)", async () => {
  unsubB = await B.pb.collection("items").subscribe("*", (e) => bEvents.push(e), {
    filter: B.pb.filter("list_id = {:l}", { l: list.id }),
  });
});
const cEvents = [];
const unsubC = await C.pb.collection("items").subscribe("*", (e) => cEvents.push(e));
await test("A adds an item with translations → B gets it in realtime", async () => {
  item = await A.pb.collection("items").create({
    list_id: list.id, original: "leche", translations: { es: "leche", en: "milk", pl: "mleko" },
    category: "dairy", qty: "2", unit: "l", note: "", brand: "", checked: false,
    added_by: A.id, added_by_name: A.name,
  });
  await waitFor(bEvents, (ev) => ev.some((e) => e.action === "create" && e.record.id === item.id));
});
await test("item cannot be added on behalf of another user", async () => {
  await rejects(
    A.pb.collection("items").create({ list_id: list.id, original: "x", added_by: B.id }),
    [400],
    "added_by other",
  );
});
await test("B checks the item → realtime update", async () => {
  await B.pb.collection("items").update(item.id, { checked: true, checked_at: new Date().toISOString() });
  await waitFor(bEvents, (ev) => ev.some((e) => e.action === "update" && e.record.checked === true));
});
await test("item cannot be moved to another list", async () => {
  const other = await B.pb.collection("lists").create({ name: "B's", code: "B" + randomBytes(3).toString("hex").toUpperCase(), created_by: B.id });
  created.lists.push(other.id);
  await rejects(B.pb.collection("items").update(item.id, { list_id: other.id }), [400, 403, 404], "move item");
});
await test("non-member C can't read the item even knowing its id", async () => {
  await rejects(C.pb.collection("items").getOne(item.id), [404], "getOne");
  const rows = await C.pb.collection("items").getFullList({ filter: C.pb.filter("list_id = {:l}", { l: list.id }) });
  eq(rows.length, 0, "filtered list");
  await rejects(C.pb.collection("items").update(item.id, { original: "hacked" }), [400, 403, 404], "update");
  await rejects(C.pb.collection("items").delete(item.id), [400, 403, 404], "delete");
  await rejects(
    C.pb.collection("items").create({ list_id: list.id, original: "spam", added_by: C.id }),
    [400, 403],
    "create in foreign list",
  );
});
await test("non-member C got no realtime events for the list", async () => {
  await sleep(300);
  eq(cEvents.length, 0, "C events");
});
let price;
await test("B adds a price → mirrored into product_prices (hook)", async () => {
  price = await B.pb.collection("item_prices").create({
    item_id: item.id, store: "Lidl", price_value: 1.29, currency: "EUR", added_by: B.id, added_by_name: B.name,
  });
  if (!su.authStore.isValid) return;
  const rows = await su.collection("product_prices").getFullList({ filter: su.filter("source_item_price_id = {:id}", { id: price.id }) });
  eq(rows.length, 1, "product_prices rows");
  eq([rows[0].product_key, rows[0].price_value, rows[0].store], ["leche", 1.29, "Lidl"], "mirrored row");
});
await test("the price book, which has names, isn't readable by people", async () => {
  for (const u of [A, C]) eq((await u.pb.collection("product_prices").getFullList()).length, 0, "rows");
});
await test("product key includes the brand", async () => {
  await A.pb.collection("items").update(item.id, { brand: "  Łaciate  " });
  const p2 = await A.pb.collection("item_prices").create({ item_id: item.id, store: "Biedronka", price_value: 3.49, currency: "PLN", added_by: A.id, added_by_name: A.name });
  if (su.authStore.isValid) eq((await su.collection("product_prices").getFirstListItem(su.filter("source_item_price_id = {:id}", { id: p2.id }))).product_key, "leche|łaciate", "key with brand");
  await A.pb.collection("item_prices").delete(p2.id);
});
await test("a purchase without price is not mirrored", async () => {
  const p0 = await B.pb.collection("item_prices").create({ item_id: item.id, store: "", currency: "EUR", added_by: B.id, added_by_name: B.name });
  if (!su.authStore.isValid) return;
  const rows = await su.collection("product_prices").getFullList({ filter: su.filter("source_item_price_id = {:id}", { id: p0.id }) });
  eq(rows.length, 0, "rows");
});
await test("clients can't write product_prices directly", async () => {
  await rejects(
    A.pb.collection("product_prices").create({ product_key: "x", product_name: "x", price_value: 1 }),
    [400, 403],
    "create",
  );
});
await test("deleting the price removes the product_prices row (hook)", async () => {
  await B.pb.collection("item_prices").delete(price.id);
  if (!su.authStore.isValid) return;
  const rows = await su.collection("product_prices").getFullList({ filter: su.filter("source_item_price_id = {:id}", { id: price.id }) });
  eq(rows.length, 0, "rows after delete");
});
await test("non-member can't read or add prices", async () => {
  const rows = await C.pb.collection("item_prices").getFullList({ filter: C.pb.filter("item_id = {:i}", { i: item.id }) });
  eq(rows.length, 0, "rows");
  await rejects(C.pb.collection("item_prices").create({ item_id: item.id, price_value: 9 }), [400, 403], "create");
});
let comment;
await test("comment by B, realtime for A, only author/owner can delete", async () => {
  const aEvents = [];
  const unsub = await A.pb.collection("item_comments").subscribe("*", (e) => aEvents.push(e), {
    filter: A.pb.filter("item_id = {:i}", { i: item.id }),
  });
  comment = await B.pb.collection("item_comments").create({ item_id: item.id, text: "¿la sin lactosa?", added_by: B.id, added_by_name: B.name, added_by_lang: "es" });
  await waitFor(aEvents, (ev) => ev.some((e) => e.action === "create" && e.record.id === comment.id));
  await unsub();
  await rejects(C.pb.collection("item_comments").delete(comment.id), [400, 403, 404], "outsider delete");
  await A.pb.collection("item_comments").delete(comment.id); // owner
});
await test("history events: members add, nobody edits", async () => {
  const h = await A.pb.collection("item_history").create({ item_id: item.id, event_type: "created", description: "added", icon: "➕", by_user_id: A.id, by_user_name: A.name });
  await rejects(A.pb.collection("item_history").update(h.id, { description: "changed" }), [400, 403, 404], "update history");
  const rows = await C.pb.collection("item_history").getFullList({ filter: C.pb.filter("item_id = {:i}", { i: item.id }) });
  eq(rows.length, 0, "outsider history");
});

section("Receipts");
let receipt;
await test("member creates a receipt with a photo file; URL is served", async () => {
  const fd = new FormData();
  fd.append("list_id", list.id);
  fd.append("store", "Lidl");
  fd.append("currency", "EUR");
  fd.append("total", "1.29");
  fd.append("raw_json", JSON.stringify({ store: "Lidl", lines: [] }));
  fd.append("added_by", A.id);
  fd.append("added_by_name", A.name);
  fd.append("photo", new Blob([PNG], { type: "image/png" }), "ticket.png");
  receipt = await A.pb.collection("receipts").create(fd);
  assert(receipt.photo, "photo filename missing");
  const url = A.pb.files.getURL(receipt, receipt.photo);
  const r = await fetch(url);
  eq(r.status, 200, "photo GET status");
});
await test("receipt lines link to items of the same list only", async () => {
  await A.pb.collection("receipt_items").create({ receipt_id: receipt.id, matched_item_id: item.id, raw_name: "MLEKO 2L", qty: 1, total_price: 1.29 });
  const foreignItem = await B.pb.collection("items").create({ list_id: created.lists[1], original: "pan", added_by: B.id });
  await rejects(
    B.pb.collection("receipt_items").create({ receipt_id: receipt.id, matched_item_id: foreignItem.id, raw_name: "X" }),
    [400, 403],
    "cross-list match",
  );
});
await test("non-member can't see receipts or their lines", async () => {
  await rejects(C.pb.collection("receipts").getOne(receipt.id), [404], "receipt");
  const lines = await C.pb.collection("receipt_items").getFullList({ filter: C.pb.filter("receipt_id = {:r}", { r: receipt.id }) });
  eq(lines.length, 0, "lines");
  await rejects(C.pb.collection("receipts").create({ list_id: list.id, store: "x" }), [400, 403], "create");
});

section("Item photos");
await test("upload an item photo and read it by URL", async () => {
  const fd = new FormData();
  fd.append("uploaded_by", A.id);
  fd.append("file", new Blob([PNG], { type: "image/png" }), "milk.png");
  const rec = await A.pb.collection("item_photos").create(fd);
  const r = await fetch(A.pb.files.getURL(rec, rec.file));
  eq(r.status, 200, "photo GET status");
});

section("Public data & admin");
await test("dictionary / store_phrases / app_config are public to read", async () => {
  const anon = new PocketBase(URL_);
  const phrases = await anon.collection("store_phrases").getFullList({ sort: "sort_order" });
  assert(phrases.length >= 6, "seed phrases missing");
  eq(phrases[0].key, "looking", "first phrase");
  await anon.collection("dictionary").getList(1, 1);
  await anon.collection("app_config").getList(1, 1);
});
await test("normal users can't write dictionary / store_phrases / app_config", async () => {
  await rejects(A.pb.collection("dictionary").create({ key: "hack", translations: { en: "hack" } }), [400, 403], "dictionary");
  await rejects(A.pb.collection("store_phrases").create({ key: "hack", translations: {} }), [400, 403], "store_phrases");
  await rejects(A.pb.collection("app_config").create({ key: "themes", value: {} }), [400, 403], "app_config");
});
await test("phrase-used increments usage_count", async () => {
  const before = await A.pb.collection("store_phrases").getFirstListItem("key = 'thanks'");
  await A.pb.send("/api/babelcart/phrase-used", { method: "POST", body: { key: "thanks" } });
  const after = await A.pb.collection("store_phrases").getFirstListItem("key = 'thanks'");
  eq(after.usage_count, before.usage_count + 1, "usage_count");
  assert(after.last_used_at, "last_used_at not set");
  await rejects(A.pb.send("/api/babelcart/phrase-used", { method: "POST", body: { key: "nope" } }), [404], "unknown key");
});
await test("seed-dictionary is admin-only", async () => {
  await rejects(
    A.pb.send("/api/babelcart/seed-dictionary", { method: "POST", body: { count: 3, prompt: "dairy" } }),
    [403],
    "non-admin seed",
  );
});
if (su.authStore.isValid) {
  await test("is_admin (set by superuser) unlocks admin writes", async () => {
    await su.collection("users").update(D.id, { is_admin: true });
    await D.pb.collection("users").authRefresh();
    const k = `test-${randomBytes(3).toString("hex")}`;
    const row = await D.pb.collection("dictionary").create({ key: k, translations: { en: k }, category: "other" });
    await D.pb.collection("dictionary").delete(row.id);
    const all = await D.pb.collection("users").getList(1, 5);
    assert(all.totalItems > 1, "admin should list all users");
  });
  await test("admin can't edit their own is_admin either", async () => {
    await rejects(D.pb.collection("users").update(D.id, { is_admin: false }), [400, 403, 404], "admin self-edit");
  });
  if (DRY) {
    await test("seed-dictionary as admin reaches the Claude call", async () => {
      const r = await D.pb.send("/api/babelcart/seed-dictionary", { method: "POST", body: { count: 3, prompt: "dairy products", mode: "brands" } });
      eq(r.dry_run, true, "dry_run");
      assert(r.request.prompt.includes("brand-name dictionary"), "brands prompt");
    });
    await test("seed-dictionary asks for the languages it is given", async () => {
      const r = await D.pb.send("/api/babelcart/seed-dictionary", { method: "POST", body: { count: 3, prompt: "dairy products", langs: ["es", "nl", "en", "bad code!"] } });
      assert(r.request.prompt.includes("en, es, nl"), "langs in prompt: " + r.request.prompt.slice(0, 300));
      assert(!r.request.prompt.includes("bad code"), "invalid code filtered");
      eq(r.request.max_tokens, 16000, "max_tokens");
    });
  }
} else {
  console.log("  (skipped is_admin tests: pass --admin-email/--admin-pass)");
}

section(LIVE ? "Claude routes (LIVE)" : DRY ? "Claude routes (up to the Claude call)" : "Claude routes (auth + validation only)");
await test("routes require auth", async () => {
  const anon = new PocketBase(URL_);
  for (const p of ["translate", "translate-ui", "parse-receipt", "seed-dictionary", "phrase-used"]) {
    await rejects(anon.send(`/api/babelcart/${p}`, { method: "POST", body: {} }), [401], p);
  }
});
await test("routes validate their input (400)", async () => {
  await rejects(A.pb.send("/api/babelcart/translate", { method: "POST", body: { text: "" } }), [400], "translate");
  await rejects(A.pb.send("/api/babelcart/translate-ui", { method: "POST", body: { strings: { hello: "Hello" } } }), [403], "translate-ui, not an admin");
  if (su.authStore.isValid) await rejects(D.pb.send("/api/babelcart/translate-ui", { method: "POST", body: { strings: {} } }), [400], "translate-ui");
  await rejects(A.pb.send("/api/babelcart/parse-receipt", { method: "POST", body: {} }), [400], "parse-receipt");
});
await test("ticked twice at once, it is one purchase; ticked again after unticking, too", async () => {
  const list = await A.pb.collection("lists").create({ name: "Twice", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
  const item = await A.pb.collection("items").create({ list_id: list.id, original: "Milk", translations: { en: "Milk" }, category: "dairy", added_by: A.id });
  const tick = (checked) => A.pb.collection("items").update(item.id, { checked }, { requestKey: null });
  const log = async () => (await A.pb.collection("purchases").getFullList({ filter: A.pb.filter("item_id = {:i}", { i: item.id }), requestKey: null })).length;
  await Promise.all([1, 2, 3, 4, 5].map(() => tick(true)));
  eq(await log(), 1, "at once");
  await tick(false);
  eq(await log(), 0, "undone");
  await tick(true);
  eq(await log(), 1, "again");
  await A.pb.collection("lists").delete(list.id);
});
await test("what was done without a connection counts from when it was done, by the server's clock", async () => {
  const list = await A.pb.collection("lists").create({ name: "Offline", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
  const add = () => A.pb.collection("items").create({ list_id: list.id, original: "Milk", translations: { en: "Milk" }, category: "dairy", added_by: A.id });
  // `skew`: how wrong the phone's clock is; `ago`: minutes since the touch.
  const send = (id, checked, ago, skew = 0) => {
    const now = Date.now() + skew, touched = now - ago * 60e3;
    return A.pb.collection("items").update(id, { checked, checked_at: checked ? new Date(touched).toISOString() : null, touched_at: touched, sent_at: now }, { requestKey: null });
  };
  const at = (r) => Math.round((Date.now() - new Date(r.checked_at.replace(" ", "T"))) / 60e3);
  const log = async (id) => (await A.pb.collection("purchases").getFullList({ filter: A.pb.filter("item_id = {:i}", { i: id }), requestKey: null })).length;
  for (const skew of [0, -3 * 864e5, 5 * 365 * 864e5]) {
    const item = await add();
    eq(at(await send(item.id, true, 30, skew)), 30, `ticked half an hour ago, clock off by ${skew}`);
    eq((await send(item.id, false, 0, skew)).checked, false, "unticked now");
    eq(await log(item.id), 0, "and undone");
  }
  const item = await add();
  eq(at(await A.pb.collection("items").update(item.id, { checked: true, checked_at: new Date(Date.now() + 864e5).toISOString() })), 0, "never in the future");
  const late = await send(item.id, false, 40);
  eq([late.checked, await log(item.id)], [true, 1], "an old untick doesn't undo a later purchase");
  eq((await send(item.id, false, 0)).checked, false, "a new one does");
  await A.pb.collection("lists").delete(list.id);
});
await test("a price written before ticking goes to that purchase; next_trip keeps what was marked just now", async () => {
  const list = await A.pb.collection("lists").create({ name: "Trip", created_by: A.id, unavailable_policy: "next_trip", code: randomBytes(3).toString("hex").toUpperCase() });
  const add = (en) => A.pb.collection("items").create({ list_id: list.id, original: en, translations: { en }, category: "dairy", added_by: A.id });
  const price = (id, value) => A.pb.collection("item_prices").create({ item_id: id, store: "Lidl", price_value: value, currency: "PLN", added_by: A.id, added_by_name: "A" });
  const log = (id) => A.pb.collection("purchases").getFullList({ filter: A.pb.filter("item_id = {:i}", { i: id }), requestKey: null });
  const milk = await add("Milk"), old = await add("Tea"), now = await add("Salt");
  await price(milk.id, 4);
  eq((await log(milk.id)).length, 0, "nothing bought yet");
  await A.pb.collection("items").update(old.id, { unavailable: true, unavailable_at: new Date(Date.now() - 5 * 36e5).toISOString() });
  await A.pb.collection("items").update(now.id, { unavailable: true });
  await A.pb.collection("items").update(milk.id, { checked: true });
  eq((await log(milk.id)).map((p) => [p.price, p.currency]), [[4, "PLN"]], "with its price");
  await price(milk.id, 5);
  eq((await log(milk.id)).map((p) => p.price), [5], "corrected afterwards");
  // A price by the kilo counts by what was bought; a receipt's is what was paid.
  const onion = await add("Onion");
  await A.pb.collection("items").update(onion.id, { qty: "800", unit: "g" });
  await A.pb.collection("items").update(onion.id, { checked: true });
  const write = (x) => A.pb.collection("item_prices").create({ item_id: onion.id, store: "Lidl", currency: "PLN", added_by: A.id, added_by_name: "A", ...x });
  await write({ price_value: 8.5, qty: 1, unit: "kg" });
  eq((await log(onion.id)).map((p) => [p.price, p.qty, p.unit]), [[6.8, "800", "g"]], "by the kilo");
  await write({ price_value: 3, qty: 1, unit: "x" });
  eq((await log(onion.id)).map((p) => p.price), [3], "by the piece, bought by weight: as written");
  const kilo = await write({ price_value: 8.5, qty: 1, unit: "kg" });
  await A.pb.collection("item_prices").update(kilo.id, { price_value: 10 });
  eq((await log(onion.id)).map((p) => p.price), [8], "corrected by the kilo");
  await write({ price_value: 6.83, qty: 0.805, unit: "kg", unit_price: 8.49, bought_at: "2026-12-21 09:08:00.000Z" });
  eq((await log(onion.id)).map((p) => [p.price, p.qty, p.unit]), [[6.83, "0.805", "kg"]], "from a receipt");
  await write({ price_value: 5, qty: 1, unit: "kg", store: "Biedronka" });
  eq((await log(onion.id)).map((p) => p.price), [6.83], "another store's price doesn't change what was paid");
  const back = async (id) => (await A.pb.collection("items").getOne(id)).unavailable;
  eq([await back(old.id), await back(now.id)], [false, true], "yesterday's is back, today's stays");
  await A.pb.collection("lists").delete(list.id);
});
await test("a receipt: each line keeps its name, one purchase per product and receipt", async () => {
  const list = await A.pb.collection("lists").create({ name: "Receipts", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
  const add = (en) => A.pb.collection("items").create({ list_id: list.id, original: en, translations: { en }, category: "dairy", added_by: A.id });
  const log = (id) => A.pb.collection("purchases").getFullList({ filter: A.pb.filter("item_id = {:i}", { i: id }), sort: "bought_at", requestKey: null });
  const cheese = await add("Cheese"), milk = await add("Milk");
  await A.pb.collection("items").update(cheese.id, { checked: true });
  const lines = [["GOUDA", "gouda", 1, "x", 9.99, 9.99], ["CAMEMB", "camembert", 1, "x", 3.99, 3.99], ["OWCZY", "sheep's cheese", 0.158, "kg", 129.9, 20.52]];
  const raw = lines.map(([raw_name, en, qty, unit, unit_price, total_price]) => ({ raw_name, expanded_name: raw_name, translations: { en, es: "es " + en }, qty, unit, unit_price, total_price }));
  // As the app does it: tick, price, line; several at once.
  const save = async (store, at, rows) => {
    const r = await A.pb.collection("receipts").create({ list_id: list.id, store, receipt_date: at, currency: "PLN", total: 99, added_by: A.id, raw_json: { lines: raw } });
    await Promise.all(rows.map(async ([item, l, name]) => {
      const o = { requestKey: null };
      await A.pb.collection("items").update(item.id, { checked: true, checked_at: at }, o);
      const p = await A.pb.collection("item_prices").create({ item_id: item.id, store, price_value: l.total_price, qty: l.qty, unit: l.unit, unit_price: l.unit_price, bought_at: at, currency: "PLN", added_by: A.id, added_by_name: "A" }, o);
      await A.pb.collection("receipt_items").create({ receipt_id: r.id, matched_item_id: item.id, raw_name: l.raw_name, expanded_name: name ?? l.translations.es, qty: l.qty, unit: l.unit, unit_price: l.unit_price, total_price: l.total_price }, o);
      l.price = p.id;
    }));
    return r;
  };
  const at = new Date(Date.now() - 36e5).toISOString().replace("T", " ");
  const first = await save("Lidl", at, [[cheese, raw[0]], [cheese, raw[1], "My camembert"], [cheese, raw[2]], [milk, raw[0], "Milk 2 l"]]);
  let rows = await log(cheese.id);
  eq(rows.map((p) => [p.price, p.qty, p.unit, p.store, p.receipt, p.bought_at, p.currency]), [[34.5, "", "", "Lidl", first.id, at, "PLN"]], "all of it in one purchase");
  eq(rows[0].lines.map((l) => [l.p, l.q, l.u, l.n, l.tr.en ?? ""]).sort((a, b) => a[0] - b[0]),
    [[3.99, 1, "x", "My camembert", ""], [9.99, 1, "x", "es gouda", "gouda"], [20.52, 0.158, "kg", "es sheep's cheese", "sheep's cheese"]], "each with its name");
  await A.pb.collection("item_prices").update(raw[0].price, { price_value: 12 });
  // Many at once: none is lost.
  const many = await add("Herbs"), herbs = Array.from({ length: 12 }, (_, i) => ({ raw_name: `H${i}`, translations: { es: `h${i}` }, qty: 1, unit: "x", unit_price: i + 1, total_price: i + 1 }));
  await A.pb.collection("items").update(many.id, { checked: true });
  await save("Lidl", at, herbs.map((l) => [many, l]));
  eq((await log(many.id)).map((x) => [x.price, x.lines.length]), [[78, 12]], "twelve lines at once");
  const p = (await log(cheese.id))[0], m = (await log(milk.id))[0];
  // raw[0] was used for both: the last price saved is the one corrected.
  assert((p.price === 36.51) !== (m.price === 12), `corrected in one place: ${p.price} ${m.price}`);
  // Another shop the same day, still ticked: another purchase. Taken back, it goes.
  const second = await save("Netto", new Date(Date.now() - 18e5).toISOString().replace("T", " "), [[milk, raw[1]]]);
  eq((await log(milk.id)).map((x) => x.store), ["Lidl", "Netto"], "two receipts, two purchases");
  await A.pb.collection("receipts").delete(second.id);
  eq((await log(milk.id)).map((x) => x.store), ["Lidl"], "taken back");
  await A.pb.collection("receipts").delete(first.id);
  eq((await log(cheese.id)).map((x) => [x.price, x.receipt, x.lines]), [[0, "", null]], "what was ticked before stays, without price");
  await rejects(B.pb.collection("purchases").update(rows[0].id, { price: 1 }), [400, 403, 404], "nobody writes the log");
  await A.pb.collection("lists").delete(list.id);
});
await test("prices are shared by everybody: receipts only, no names, same country", async () => {
  const key = `zz${randomBytes(4).toString("hex")}`, lists = [];
  const make = async (u, country) => { const l = await u.pb.collection("lists").create({ name: "P", country, created_by: u.id, code: randomBytes(3).toString("hex").toUpperCase() }); lists.push([u, l.id]); return l; };
  const buy = async (u, list, price, { receipt = true, store = "Lidl", qty = 1, unit = "x", at = Date.now() - 864e5 } = {}) => {
    const o = { requestKey: null }, when = new Date(at).toISOString().replace("T", " ");
    const it = await u.pb.collection("items").create({ list_id: list.id, original: key, translations: { en: key }, category: "dairy", added_by: u.id }, o);
    const r = receipt && await u.pb.collection("receipts").create({ list_id: list.id, store, receipt_date: when, currency: "PLN", total: price, added_by: u.id, raw_json: { lines: [{ raw_name: "X", translations: { en: "gouda " + key }, total_price: price }] } }, o);
    if (receipt) await u.pb.collection("items").update(it.id, { checked: true, checked_at: when }, o);
    const p = await u.pb.collection("item_prices").create({ item_id: it.id, store, price_value: price, qty, unit, currency: "PLN", added_by: u.id, added_by_name: "Secret " + u.name, ...(receipt ? { bought_at: when } : {}) }, o);
    if (receipt) await u.pb.collection("receipt_items").create({ receipt_id: r.id, matched_item_id: it.id, raw_name: "X", expanded_name: "typed by hand", qty, unit, total_price: price }, o);
    return p;
  };
  const see = async (u, list) => (await u.pb.send("/api/babelcart/prices", { method: "POST", body: { list_id: list.id, key: key.toUpperCase() }, requestKey: null })).prices;
  const a = await make(A, "PL"), c = await make(C, "PL"), es = await make(C, "ES");
  const own = await buy(A, a, 5);
  await buy(A, a, 9, { receipt: false });
  // Someone outside: the one of the receipt, and nothing about who.
  const seen = await see(C, c);
  eq(seen.map((p) => p.price), [5], "only receipts");
  assert(!JSON.stringify(seen).includes("Secret") && !JSON.stringify(seen).includes(A.id) && !JSON.stringify(seen).includes("typed by hand"), "says whose it is: " + JSON.stringify(seen));
  eq([seen[0].who, seen[0].at.length, seen[0].person ?? null, seen[0].here], ["", 10, null, false], "only the day");
  await buy(A, a, 6, { store: "Netto", qty: 0.5, unit: "kg" });
  eq((await see(C, c)).filter((p) => p.store === "Netto").map((p) => [p.price, p.qty, p.unit]), [[12, 1, "kg"]], "by the kilo, not how much");
  await A.pb.collection("item_prices").delete((await A.pb.collection("item_prices").getFirstListItem(`product_key = "${key}" && store = "Netto"`)).id);
  // Mine: both, as mine. Another country: none. Someone else's list: no.
  eq((await see(A, a)).map((p) => [p.price, p.who]).sort(), [[5, "me"], [9, "me"]], "mine");
  eq((await see(C, es)).length, 0, "another country");
  await rejects(see(C, a), [404], "a list that isn't mine");
  // Once a week by person and shop; a receipt that doesn't exist doesn't count.
  await buy(A, a, 6, { at: Date.now() - 864e5 - 60000 });
  eq((await see(C, c)).length, 1, "once a week");
  const it = (await A.pb.collection("items").getFullList({ filter: `list_id = "${a.id}"`, requestKey: null }))[0];
  await A.pb.collection("item_prices").create({ item_id: it.id, store: "Fake", price_value: 0.01, qty: 1, unit: "x", currency: "PLN", bought_at: new Date().toISOString(), added_by: A.id, added_by_name: "A" });
  assert(!(await see(C, c)).some((p) => p.store === "Fake"), "without its receipt");
  // Deleted, it stops being shared.
  for (const p of await A.pb.collection("item_prices").getFullList({ filter: `product_key = "${key}"`, requestKey: null })) await A.pb.collection("item_prices").delete(p.id);
  assert(own.id && (await see(C, c)).length === 0, "deleted");
  await rejects(fetch(URL_ + "/api/babelcart/prices", { method: "POST" }).then((r) => { if (!r.ok) throw Object.assign(new Error("no"), { status: r.status }); }), [401], "without an account");
  for (const [u, id] of lists) await u.pb.collection("lists").delete(id);
});
await test("the official average: only in Poland, only for its products, nobody reads the table", async () => {
  const lists = [];
  const make = async (country) => { const l = await A.pb.collection("lists").create({ name: "O", country, created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() }); lists.push(l.id); return l; };
  const see = async (l, key) => (await A.pb.send("/api/babelcart/prices", { method: "POST", body: { list_id: l.id, key }, requestKey: null })).average;
  const pl = await make("PL"), es = await make("ES");
  if (su.authStore.isValid) {
    let row = (await su.collection("official_prices").getFullList({ sort: "-month", requestKey: null }))[0];
    if (!row) row = await su.collection("official_prices").create({ country: "PL", month: "2026-11", prices: { 5967473: 3.37, 5967467: 6.1 } });
    const c = await see(pl, "Carrot");
    eq([c.month, c.price, c.currency, c.qty, c.unit], [row.month, row.prices[5967473], "PLN", 1, "kg"], "carrot");
    const b = await see(pl, "butter");
    assert(b.qty === 200 && b.unit === "g" && b.note.es, "butter");
    await rejects(su.collection("official_prices").create({ country: "PL", month: row.month, prices: {} }), [400], "one row a month");
  }
  eq(await see(pl, "unicorn"), null, "a product it doesn't have");
  eq(await see(es, "carrot"), null, "another country");
  await rejects(A.pb.collection("official_prices").getList(1, 1), [403], "reads the table");
  for (const id of lists) await A.pb.collection("lists").delete(id);
});
await test("translate no longer calls the AI for people's products", async () => {
  await rejects(A.pb.send("/api/babelcart/translate", { method: "POST", body: { text: "lehe", langs: ["es"] } }), [503], "translate");
});
if (su.authStore.isValid) {
  const word = `Zzz${randomBytes(4).toString("hex")} Łuk 30 %`;
  const key = word.replace(" %", "%").toLowerCase();
  const short = randomBytes(2).toString("hex"); // 4 letters: only counts in its own language
  const names = { en: `${word} EN`, es: `${word} ES`, pl: word };
  const pendingRows = () => su.collection("pending_products").getFullList({ filter: su.filter("key = {:key}", { key }), requestKey: null });
  await test("a product without translation waits for it, then gets it everywhere", async () => {
    const list = await A.pb.collection("lists").create({ name: "Pending", country: "PL", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
    const add = (original, translations) => A.pb.collection("items").create({ list_id: list.id, original, translations, category: "other", added_by: A.id });
    // Bought, and no longer in the list.
    const gone = await add(word, { pl: word, en: word });
    await A.pb.collection("items").update(gone.id, { checked: true });
    await A.pb.collection("item_comments").create({ item_id: gone.id, text: "hi", added_by: A.id, added_by_name: "A" });
    await A.pb.collection("items").delete(gone.id);
    const item = await add(word, { pl: word, en: word });
    const other = await add(word, { es: word, en: word }); // the word on the packet, typed in Spanish
    const wrong = await add(short, { es: short, en: short });
    let rows = await pendingRows();
    eq(rows.map((r) => [r.lang, r.times]).sort(), [["es", 1], ["pl", 2]], "noted per language");
    assert(!JSON.stringify(rows).includes(A.id), "says who typed it");
    await rejects(A.pb.collection("pending_products").create({ key: "x", name: "x", lang: "es" }), [400, 403], "create");
    eq((await A.pb.collection("pending_products").getList(1, 5)).totalItems, 0, "readable by a normal user");

    const entry = await su.collection("dictionary").create({ key: `${key} en`, translations: { ...names, de: short }, aliases: { pl: [word] }, category: "dairy" });
    names.de = short;
    eq((await pendingRows()).length, 0, "both are done");
    rows = await su.collection("pending_products").getFullList({ filter: su.filter("key = {:short}", { short }) });
    eq(rows.length, 1, "a short word of another language is left alone");
    eq((await A.pb.collection("items").getOne(wrong.id)).translations.pl, undefined, "nor translated");
    const fresh = await A.pb.collection("items").getOne(item.id);
    eq([fresh.translations.es, fresh.translations.pl, fresh.category, fresh.original], [names.es, word, "dairy", word], "item in the list");
    eq((await A.pb.collection("items").getOne(other.id)).translations.es, names.es, "the one typed in Spanish");
    const bought = await A.pb.collection("purchases").getFullList({ filter: A.pb.filter("list_id = {:l}", { l: list.id }) });
    eq(bought.map((p) => [p.product_key, p.translations.es]), [[names.en.toLowerCase(), names.es]], "purchase");
    const comments = await A.pb.collection("item_comments").getFullList({ filter: A.pb.filter("list_id = {:l}", { l: list.id }) });
    eq(comments.map((c) => c.product_key), [names.en.toLowerCase()], "comment follows");
    // In a list of another country, a word that isn't of its language stays.
    const abroad = await A.pb.collection("lists").create({ name: "Pending DE", country: "DE", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
    const left = await A.pb.collection("items").create({ list_id: abroad.id, original: word, translations: { es: word, en: word }, added_by: A.id });
    eq(Object.keys(left.translations).length, 2, "in Germany");
    await A.pb.collection("lists").delete(abroad.id);
    for (const r of await pendingRows()) await su.collection("pending_products").delete(r.id);
    for (const r of rows) await su.collection("pending_products").delete(r.id);
    await su.collection("dictionary").delete(entry.id);
    await A.pb.collection("lists").delete(list.id);
  });
  await test("typed on a phone with an old dictionary: the server finds it", async () => {
    const list = await A.pb.collection("lists").create({ name: "Pending 3", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
    const entry = await su.collection("dictionary").create({ key: `${key} en`, translations: { ...names, pl: "x" + key }, aliases: { pl: [word] }, category: "dairy" });
    const item = await A.pb.collection("items").create({ list_id: list.id, original: word, translations: { pl: word, en: word }, added_by: A.id });
    const fresh = await A.pb.collection("items").getOne(item.id);
    eq([fresh.translations.es, fresh.translations.pl], [names.es, word], "translated on its own");
    eq((await pendingRows()).length, 0, "nothing left waiting");
    await su.collection("dictionary").delete(entry.id);
    await A.pb.collection("lists").delete(list.id);
  });
  await test("a translated product or a brand isn't noted", async () => {
    const list = await A.pb.collection("lists").create({ name: "Pending 2", created_by: A.id, code: randomBytes(3).toString("hex").toUpperCase() });
    await A.pb.collection("items").create({ list_id: list.id, original: word, translations: names, added_by: A.id });
    await A.pb.collection("items").create({ list_id: list.id, original: word, translations: { en: word, es: word, pl: word }, added_by: A.id });
    eq((await pendingRows()).length, 0, "noted");
    await A.pb.collection("lists").delete(list.id);
  });
}
if (DRY) {
  if (su.authStore.isValid) await test("translate builds the prompt for the translate model (admin's catalog)", async () => {
    const r = await D.pb.send("/api/babelcart/translate", { method: "POST", body: { text: "lehe", langs: ["es", "pl", "en"] } });
    eq(r.dry_run, true, "dry_run");
    eq(r.request.model, "claude-haiku-5-5", "model");
    assert(r.request.prompt.includes('A user wants to buy: "lehe"') && r.request.prompt.includes("es, pl, en"), "prompt");
  });
  if (su.authStore.isValid) await test("translate-ui builds the prompt for the UI model", async () => {
    const r = await D.pb.send("/api/babelcart/translate-ui", { method: "POST", body: { strings: { hello: "Hello" }, targetLang: "pl", targetLangName: "Polish" } });
    eq(r.request.model, "claude-haiku-5-5", "model");
    assert(r.request.prompt.includes("from English to Polish (pl)"), "prompt");
  });
  await test("parse-receipt prefers imageBase64 and uses the receipt model", async () => {
    const r = await A.pb.send("/api/babelcart/parse-receipt", {
      method: "POST",
      body: { imageBase64: PNG.toString("base64"), mediaType: "image/png", imageUrl: "https://example.com/x.jpg", targetLangs: ["es", "en"] },
    });
    eq(r.request.model, "claude-sonnet-5-5", "model");
    eq(r.request.images, ["base64"], "image source");
    assert(r.request.prompt.includes("Languages: es, en"), "prompt langs");
    const r2 = await A.pb.send("/api/babelcart/parse-receipt", { method: "POST", body: { imageUrl: "https://example.com/x.jpg" } });
    eq(r2.request.images, ["url"], "url source");
  });
} else if (LIVE) {
  if (su.authStore.isValid) await test("translate (live) returns {t,c} and saves to dictionary", async () => {
    const word = "zanahorias";
    const r = await D.pb.send("/api/babelcart/translate", { method: "POST", body: { text: word, langs: ["es", "en", "pl"] } });
    assert(r.t && r.t.en && r.t.pl, `bad translations: ${JSON.stringify(r)}`);
    assert(typeof r.c === "string", "category");
    const row = await A.pb.collection("dictionary").getFirstListItem(A.pb.filter("key = {:k}", { k: word }));
    assert(row.translations.en, "dictionary row missing translation");
    console.log(`      ${word} → ${JSON.stringify(r)}`);
  });
  await test("translate-ui (live)", async () => {
    const r = await A.pb.send("/api/babelcart/translate-ui", { method: "POST", body: { strings: { hello: "Hello", bye: "Goodbye" }, targetLang: "es", targetLangName: "Spanish" } });
    assert(r.translations?.hello && r.translations?.bye, `bad: ${JSON.stringify(r)}`);
    console.log(`      ${JSON.stringify(r.translations)}`);
  });
  if (RECEIPT) {
    await test("parse-receipt (live) with " + RECEIPT, async () => {
      const buf = readFileSync(RECEIPT);
      const ext = extname(RECEIPT).toLowerCase();
      const mediaType = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
      const r = await A.pb.send("/api/babelcart/parse-receipt", { method: "POST", body: { imageBase64: buf.toString("base64"), mediaType, targetLangs: ["es", "en"] } });
      assert(Array.isArray(r.lines) && r.lines.length > 0, `no lines: ${JSON.stringify(r).slice(0, 300)}`);
      console.log(`      ${r.store} · ${r.lines.length} lines · total ${r.total} ${r.currency}`);
    });
  } else {
    await test("parse-receipt (live) rejects a non-receipt image with 422", async () => {
      await rejects(
        A.pb.send("/api/babelcart/parse-receipt", { method: "POST", body: { imageBase64: PNG.toString("base64"), mediaType: "image/png" } }),
        [422, 502],
        "not a receipt",
      );
    });
  }
}

section("Archive (personal)");
const archive = (u, body) => u.pb.send("/api/babelcart/archive", { method: "POST", body });
await test("B archives the list → only B's membership row is archived", async () => {
  const r = await archive(B, { list_id: list.id, archived: true });
  eq(r.archived, true, "response");
  eq((await memberRow(B.pb, list.id, B.id)).archived, true, "B's row");
  eq((await memberRow(A.pb, list.id, A.id)).archived, false, "A's row untouched");
});
await test("an archived list stays visible to everyone, B included", async () => {
  await A.pb.collection("lists").getOne(list.id);
  await B.pb.collection("lists").getOne(list.id);
});
await test("archived can't be written through list_members updates (own or others')", async () => {
  const bRow = await memberRow(A.pb, list.id, B.id);
  await rejects(A.pb.collection("list_members").update(bRow.id, { archived: false }), [400, 403, 404], "owner unarchives B");
  const aRow = await memberRow(A.pb, list.id, A.id);
  await rejects(A.pb.collection("list_members").update(aRow.id, { archived: true }), [400, 403, 404], "owner sets own via update");
  eq((await memberRow(B.pb, list.id, B.id)).archived, true, "B still archived");
});
await test("archive route: non-member 404, bad input 400, requires auth", async () => {
  await rejects(archive(C, { list_id: list.id, archived: true }), [404], "outsider");
  await rejects(archive(B, { list_id: list.id, archived: "yes" }), [400], "non-bool");
  await rejects(archive(B, { archived: true }), [400], "missing list_id");
  await rejects(new PocketBase(URL_).send("/api/babelcart/archive", { method: "POST", body: { list_id: list.id, archived: true } }), [401], "anonymous");
});
await test("B unarchives the list", async () => {
  const r = await archive(B, { list_id: list.id, archived: false });
  eq(r.archived, false, "response");
  eq((await memberRow(B.pb, list.id, B.id)).archived, false, "B's row");
});

section("No hay (unavailable)");
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString().replace("T", " ");
let nhList, nhX, nhY;
await test("items start as not unavailable; lists default to keep", async () => {
  nhList = await A.pb.collection("lists").create({ name: "No hay", code: "NH" + randomBytes(2).toString("hex").toUpperCase(), created_by: A.id });
  created.lists.push(nhList.id);
  eq(nhList.unavailable_policy, "", "policy default (empty = keep)");
  nhX = await A.pb.collection("items").create({ list_id: nhList.id, original: "por", added_by: A.id });
  nhY = await A.pb.collection("items").create({ list_id: nhList.id, original: "pan", added_by: A.id });
  eq([nhX.unavailable, nhX.unavailable_at], [false, ""], "new item");
});
await test("marking No hay unchecks the item and stamps unavailable_at (hook)", async () => {
  await A.pb.collection("items").update(nhX.id, { checked: true, checked_at: new Date().toISOString() });
  const r = await A.pb.collection("items").update(nhX.id, { unavailable: true });
  eq([r.unavailable, r.checked, r.checked_at], [true, false, ""], "status after No hay");
  assert(r.unavailable_at, "unavailable_at set");
});
await test("checking a No hay item takes it out of No hay", async () => {
  const r = await A.pb.collection("items").update(nhX.id, { checked: true, checked_at: new Date().toISOString() });
  eq([r.checked, r.unavailable, r.unavailable_at], [true, false, ""], "bought after all");
});
await test("checks maintain lists.last_checked_at; clients can't write it", async () => {
  const l = await A.pb.collection("lists").getOne(nhList.id);
  assert(l.last_checked_at, "last_checked_at set by the check");
  await rejects(A.pb.collection("lists").update(nhList.id, { last_checked_at: hoursAgo(10) }), [400, 403], "client writes last_checked_at");
});
await test("policy keep: a new trip doesn't bring No hay items back", async () => {
  await A.pb.collection("items").update(nhX.id, { unavailable: true });
  await A.pb.collection("items").update(nhY.id, { checked: true, checked_at: new Date().toISOString() });
  eq((await A.pb.collection("items").getOne(nhX.id)).unavailable, true, "still No hay");
});
await test("policy next_trip: a check within 3 h keeps them", async () => {
  await A.pb.collection("lists").update(nhList.id, { unavailable_policy: "next_trip" });
  await A.pb.collection("items").update(nhY.id, { checked: false, checked_at: "" });
  await A.pb.collection("items").update(nhY.id, { checked: true, checked_at: new Date().toISOString() });
  eq((await A.pb.collection("items").getOne(nhX.id)).unavailable, true, "still No hay in the same trip");
});
if (ADMIN_EMAIL) {
  await test("policy next_trip: the first check after > 3 h brings them back", async () => {
    await su.collection("lists").update(nhList.id, { last_checked_at: hoursAgo(4) });
    await su.collection("items").update(nhX.id, { unavailable_at: hoursAgo(4) }); // marked in the trip before
    await A.pb.collection("items").update(nhY.id, { checked: false, checked_at: "" });
    await A.pb.collection("items").update(nhY.id, { checked: true, checked_at: new Date().toISOString() });
    const x = await A.pb.collection("items").getOne(nhX.id);
    eq([x.unavailable, x.checked], [false, false], "back to to-buy");
  });
  await test("policy next_day: items marked before today come back (release route)", async () => {
    await A.pb.collection("lists").update(nhList.id, { unavailable_policy: "next_day" });
    await A.pb.collection("items").update(nhX.id, { unavailable: true });
    await su.collection("items").update(nhX.id, { unavailable_at: hoursAgo(30) });
    const fresh = await A.pb.collection("items").create({ list_id: nhList.id, original: "sal", added_by: A.id });
    await A.pb.collection("items").update(fresh.id, { unavailable: true });
    const res = await su.send("/api/babelcart/release-unavailable", { method: "POST" });
    assert(res.released >= 1, "released count");
    eq((await A.pb.collection("items").getOne(nhX.id)).unavailable, false, "yesterday's item back");
    eq((await A.pb.collection("items").getOne(fresh.id)).unavailable, true, "today's item stays");
  });
}
await test("the release route is superuser-only", async () => {
  await rejects(A.pb.send("/api/babelcart/release-unavailable", { method: "POST" }), [403], "user calls release");
});

section("Notifications");
{
  const nl = await A.pb.collection("lists").create({ name: "Notify list", code: "NT" + randomBytes(2).toString("hex").toUpperCase(), created_by: A.id });
  created.lists.push(nl.id);
  const mine = (u, type) => u.pb.collection("notifications").getFullList({ filter: u.pb.filter("list_id = {:l} && type = {:t}", { l: nl.id, t: type }) });
  const tagOf = async (u) => (await u.pb.collection("users").getOne(u.id)).tag;

  await test("join request → the owner is told", async () => {
    await C.pb.send("/api/babelcart/join", { method: "POST", body: { code: nl.code } });
    const n = await mine(A, "join_request");
    eq(n.length, 1, "join_request count");
    eq(n[0].params.list, "Notify list", "list name");
    eq(n[0].params.who, C.name, "who");
  });
  await test("approved → the requester is told", async () => {
    const row = await memberRow(A.pb, nl.id, C.id);
    await A.pb.collection("list_members").update(row.id, { status: "active" });
    eq((await mine(C, "join_approved")).length, 1, "join_approved");
  });
  await test("items from one person are grouped into one notification", async () => {
    for (const name of ["pan", "leche", "huevos"]) {
      await C.pb.collection("items").create({ list_id: nl.id, original: name, added_by: C.id, added_by_name: C.name });
    }
    const n = await mine(A, "items_added");
    eq(n.length, 1, "grouped");
    eq(n[0].params.count, 3, "count");
    eq(n[0].params.names, ["pan", "leche", "huevos"], "names");
    eq((await mine(C, "items_added")).length, 0, "the author isn't told");
  });
  await test("a type turned off in the preferences isn't sent", async () => {
    await A.pb.collection("users").update(A.id, { notification_prefs: { items_added: false } });
    await C.pb.collection("items").create({ list_id: nl.id, original: "sal", added_by: C.id, added_by_name: C.name });
    eq((await mine(A, "items_added"))[0].params.count, 3, "still 3");
    await A.pb.collection("users").update(A.id, { notification_prefs: {} });
  });
  await test("users only see and change their own notifications, and never create them", async () => {
    const [n] = await mine(A, "join_request");
    await rejects(B.pb.collection("notifications").getOne(n.id), [404], "B reads A's");
    eq((await B.pb.collection("notifications").getFullList({ filter: B.pb.filter("user = {:u}", { u: A.id }) })).length, 0, "B lists A's");
    await rejects(A.pb.collection("notifications").create({ user: A.id, type: "admin_message", params: {} }), [400, 403], "create");
    await rejects(A.pb.collection("notifications").update(n.id, { type: "x" }), [400, 403, 404], "change type");
    const read = await A.pb.collection("notifications").update(n.id, { read_at: new Date().toISOString() });
    assert(read.read_at, "read_at set");
    await A.pb.collection("notifications").delete(n.id);
  });
  await test("a pending request turned down → the requester is told", async () => {
    await D.pb.send("/api/babelcart/join", { method: "POST", body: { code: nl.code } });
    const row = await memberRow(A.pb, nl.id, D.id);
    await A.pb.collection("list_members").delete(row.id);
    eq((await mine(D, "join_rejected")).length, 1, "join_rejected");
  });
  await test("list deleted → the other members are told", async () => {
    await A.pb.collection("lists").delete(nl.id);
    created.lists = created.lists.filter((id) => id !== nl.id);
    const n = await mine(C, "list_deleted");
    eq(n.length, 1, "list_deleted");
    eq(n[0].params.by, A.name, "by");
  });
  await test("admin messages: admins only, and they can't be turned off", async () => {
    await rejects(B.pb.send("/api/babelcart/notify", { method: "POST", body: { target: "all", title: "x" } }), [403], "user sends");
    if (!su.authStore.isValid) return;
    await B.pb.collection("users").update(B.id, { notification_prefs: { admin_message: false } });
    const dry = await su.send("/api/babelcart/notify", { method: "POST", body: { target: "users", tags: [await tagOf(B)], title: "Hola", dry: true } });
    eq(dry.recipients.length, 1, "dry run recipients");
    const res = await su.send("/api/babelcart/notify", { method: "POST", body: { target: "users", tags: [(await tagOf(B)).toLowerCase()], title: { en: "Hi", es: "Hola" }, body: "Test" } });
    eq(res.sent, 1, "sent");
    const n = await B.pb.collection("notifications").getFullList({ filter: 'type = "admin_message"' });
    eq(n.length, 1, "B got it despite the preference");
    eq(n[0].params.title.es, "Hola", "per-language title");
  });
}

section("Session transfer (one-time code)");
{
  const credsOf = (u) => created.users.find((c) => c.id === u.id);
  const anon = new PocketBase(URL_);
  await test("creating a code needs a session and this account's own credentials", async () => {
    const a = credsOf(A);
    await rejects(anon.send("/api/babelcart/transfer/create", { method: "POST", body: a }), [401], "anonymous");
    await rejects(A.pb.send("/api/babelcart/transfer/create", { method: "POST", body: { email: a.email, password: "wrong" } }), [400], "wrong password");
    await rejects(B.pb.send("/api/babelcart/transfer/create", { method: "POST", body: { email: a.email, password: a.password } }), [400], "someone else's credentials");
  });
  await test("a code gives back the credentials once", async () => {
    const a = credsOf(A);
    const { code } = await A.pb.send("/api/babelcart/transfer/create", { method: "POST", body: { email: a.email, password: a.password } });
    assert(/^[2-9A-HJ-NP-Z]{8}$/.test(code), `bad code '${code}'`);
    const got = await anon.send("/api/babelcart/transfer/redeem", { method: "POST", body: { code: code.toLowerCase() } });
    eq([got.email, got.password], [a.email, a.password], "credentials");
    await rejects(anon.send("/api/babelcart/transfer/redeem", { method: "POST", body: { code } }), [404], "second use");
  });
  await test("a new code replaces the pending one; nobody can read the table", async () => {
    const a = credsOf(A);
    const first = await A.pb.send("/api/babelcart/transfer/create", { method: "POST", body: { email: a.email, password: a.password } });
    const second = await A.pb.send("/api/babelcart/transfer/create", { method: "POST", body: { email: a.email, password: a.password } });
    await rejects(anon.send("/api/babelcart/transfer/redeem", { method: "POST", body: { code: first.code } }), [404], "replaced code");
    await rejects(A.pb.collection("session_transfers").getFullList(), [400, 403, 404], "list transfers");
    await anon.send("/api/babelcart/transfer/redeem", { method: "POST", body: { code: second.code } });
  });
  if (su.authStore.isValid) {
    await test("an expired code doesn't work (and is gone)", async () => {
      const a = credsOf(A);
      const { code } = await A.pb.send("/api/babelcart/transfer/create", { method: "POST", body: { email: a.email, password: a.password } });
      const row = await su.collection("session_transfers").getFirstListItem(su.filter("code = {:c}", { c: code }));
      await su.collection("session_transfers").update(row.id, { expires_at: "2020-01-01 00:00:00.000Z" });
      await rejects(anon.send("/api/babelcart/transfer/redeem", { method: "POST", body: { code } }), [400], "expired");
      await rejects(anon.send("/api/babelcart/transfer/redeem", { method: "POST", body: { code } }), [404], "deleted after");
    });
  }
}

section("Product memory");
{
  const code = () => Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
  const L = await A.pb.collection("lists").create({ name: "Memory", code: code(), created_by: A.id, country: "PL" });
  created.lists.push(L.id);
  await A.pb.collection("lists").update(L.id, { require_approval: false });
  await B.pb.send("/api/babelcart/join", { method: "POST", body: { code: L.code } });
  const add = (en, extra = {}) => A.pb.collection("items").create({ list_id: L.id, original: en, translations: { en }, category: "other", added_by: A.id, added_by_name: "Ana", ...extra });
  const bought = async (key) => A.pb.collection("purchases").getFullList({ filter: A.pb.filter("list_id = {:l} && product_key = {:k}", { l: L.id, k: key }), sort: "-bought_at" });
  const comments = async (key) => (await A.pb.collection("item_comments").getFullList({ filter: A.pb.filter("list_id = {:l} && product_key = {:k}", { l: L.id, k: key }) })).length;

  await test("renaming a product leaves the old product's memory alone", async () => {
    const first = await add("Milk", { brand: "OldBrand" });
    await A.pb.collection("item_comments").create({ item_id: first.id, text: "this one", added_by: A.id, added_by_name: "Ana" });
    await A.pb.collection("items").update(first.id, { checked: true, checked_at: new Date().toISOString() });
    await A.pb.collection("items").delete(first.id);
    const again = await add("Milk");
    eq(again.brand, "OldBrand", "brand remembered");
    await A.pb.collection("items").update(again.id, { original: "Rice", translations: { en: "Rice" }, brand: "" });
    eq([(await bought("milk")).length, await comments("milk")], [1, 1], "milk keeps its purchases and comments");
    eq([(await bought("rice")).length, await comments("rice")], [0, 0], "rice starts empty");
    await A.pb.collection("items").delete(again.id);
  });
  await test("renaming after ticking turns that purchase into the new product's", async () => {
    const it = await add("Tee");
    await A.pb.collection("items").update(it.id, { checked: true, checked_at: new Date().toISOString() });
    await A.pb.collection("items").update(it.id, { original: "Tea", translations: { en: "Tea" }, brand: "Leaf" });
    const [p] = await bought("tea");
    eq([p?.original, p?.translations?.en, p?.brand], ["Tea", "Tea", "Leaf"], "purchase");
  });
  await test("renaming a product bought before keeps its old purchase as it was", async () => {
    const it = await add("Butter");
    await A.pb.collection("items").update(it.id, { checked: true, checked_at: new Date().toISOString() });
    if (su.authStore.isValid) { // bought yesterday: unticking no longer undoes it
      const [p] = await bought("butter");
      await su.collection("purchases").update(p.id, { bought_at: new Date(Date.now() - 864e5).toISOString() });
    }
    await sleep(20);
    await A.pb.collection("item_comments").create({ item_id: it.id, text: "later", added_by: A.id, added_by_name: "Ana" });
    const [old] = await bought("butter");
    await A.pb.collection("items").update(it.id, { unavailable: false, note: "x" });
    await A.pb.collection("items").delete(it.id);
    const two = await add("Butter");
    await A.pb.collection("items").update(two.id, { original: "Jam", translations: { en: "Jam" } });
    eq((await bought("butter")).map((p) => [p.id, p.original]), [[old.id, "Butter"]], "butter's purchase");
    eq((await bought("jam")).length, 0, "jam wasn't bought");
  });
  await test("a late translation still carries all the memory over", async () => {
    const it = await add("Mleczko");
    await A.pb.collection("item_comments").create({ item_id: it.id, text: "x", added_by: A.id, added_by_name: "Ana" });
    await A.pb.collection("items").update(it.id, { translations: { en: "Condensed milk", pl: "Mleczko" } });
    eq([await comments("mleczko"), await comments("condensed milk")], [0, 1], "comments");
  });
  await test("a brand added or removed after ticking is what's remembered", async () => {
    const it = await add("Coffee");
    await A.pb.collection("items").update(it.id, { checked: true, checked_at: new Date().toISOString() });
    await A.pb.collection("items").update(it.id, { brand: "Beans" });
    eq((await bought("coffee"))[0].brand, "Beans", "added");
    await A.pb.collection("items").update(it.id, { brand: "" });
    eq((await bought("coffee"))[0].brand, "", "removed");
  });
  if (su.authStore.isValid) {
    await test("an admin who isn't a member stays unnamed in the list", async () => {
      await su.collection("users").update(C.id, { is_admin: true, admin_edit: true });
      try {
        const it = await add("Bread");
        await C.pb.collection("items").update(it.id, { checked: true, checked_at: new Date().toISOString() });
        const h = await C.pb.collection("item_history").create({ item_id: it.id, event_type: "purchased", icon: "x", description: "Carlos (outsider) bought it", by_user_id: C.id, by_user_name: "Carlos (outsider)" });
        eq([h.by_user_name, h.description], ["Admin", "Admin bought it"], "history");
        eq((await bought("bread"))[0].user_id, "", "buyer");
      } finally {
        await su.collection("users").update(C.id, { is_admin: false, admin_edit: false });
      }
    });
  }
  await test("deleting an account keeps its purchases in shared lists", async () => {
    const E = await newUser("Eva (leaves)");
    await E.pb.send("/api/babelcart/join", { method: "POST", body: { code: L.code } });
    const it = await add("Salt");
    await E.pb.collection("items").update(it.id, { checked: true, checked_at: new Date().toISOString() });
    eq((await bought("salt"))[0].user_id, E.id, "bought by Eva");
    await E.pb.collection("users").delete(E.id);
    const [p] = await bought("salt");
    eq(p?.user_id, "", "purchase kept, without a buyer");
    const guest = new PocketBase(URL_);
    for (const c of ["users", "lists", "list_members", "items", "item_photos", "item_prices", "item_comments", "item_history", "receipts", "receipt_items", "notifications", "purchases"]) {
      eq((await guest.collection(c).getList(1, 1)).totalItems, 0, `guest sees ${c}`);
    }
  });
  await test("a deleted list's purchases drop their photos", async () => {
    const f = new FormData();
    f.append("file", new Blob([PNG], { type: "image/png" }), "p.png");
    f.append("uploaded_by", A.id);
    const photo = await A.pb.collection("item_photos").create(f);
    const it = await add("Soap", { photo: A.pb.files.getURL(photo, photo.file) });
    await A.pb.collection("items").update(it.id, { checked: true, checked_at: new Date().toISOString() });
    const [p] = await bought("soap");
    assert(p.photo.includes(photo.id), "photo remembered");
    await A.pb.collection("lists").delete(L.id);
    created.lists = created.lists.filter((id) => id !== L.id);
    eq((await A.pb.collection("purchases").getOne(p.id)).photo, "", "photo");
  });
}

section("Photos: only reviewed ones get in");
await test("avatars and other sites' links are refused", async () => {
  const f = new FormData();
  f.append("avatar", new Blob([PNG], { type: "image/png" }), "a.png");
  await rejects(A.pb.collection("users").update(A.id, f), [400], "avatar");
  await rejects(A.pb.collection("items").create({ list_id: list.id, original: "x", photo: "https://example.com/a.jpg", added_by: A.id }), [400], "link");
  await rejects(A.pb.send("/api/babelcart/photo-link", { method: "POST", body: { url: "https://127.0.0.1/a.jpg" } }), [400], "private address");
});

section("Exchange rates");
await test("only the server says whose day's rates a price has, and it never changes", async () => {
  const it = await A.pb.collection("items").create({ list_id: list.id, original: "ser", translations: { en: "cheese" }, category: "dairy", added_by: A.id });
  const p = await A.pb.collection("item_prices").create({ item_id: it.id, store: "Lidl", price_value: 5, currency: "PLN", added_by: A.id, rate_day: "1999-01-01" });
  assert(p.rate_day !== "1999-01-01", "taken from the phone");
  const q = await A.pb.collection("item_prices").update(p.id, { rate_day: "1999-01-01" });
  assert(q.rate_day === p.rate_day, "changed later");
  await A.pb.collection("items").delete(it.id);
});
await test("nobody writes the rates, and only signed-in people read them", async () => {
  await rejects(A.pb.collection("exchange_rates").create({ day: "2001-01-01", rates: { PLN: 1 } }), [400, 403], "create");
  await A.pb.collection("exchange_rates").getList(1, 1);
  const guest = new PocketBase(URL_);
  const seen = await guest.collection("exchange_rates").getList(1, 1).catch(() => ({ totalItems: 0 }));
  assert(!seen.totalItems, "read by a guest");
});

section("Who is shopping");
await test("members see it, only for themselves, with the server's times", async () => {
  const s = await A.pb.collection("shopping").create({ list_id: list.id, user_id: A.id, until: "2099-01-01 00:00:00.000Z", started_at: "2001-01-01 00:00:00.000Z" });
  assert(s.until < "2098" && s.started_at > "2002", "times taken from the phone");
  await B.pb.collection("shopping").getOne(s.id);
  await rejects(C.pb.collection("shopping").getOne(s.id), [404], "outsider reads");
  await rejects(C.pb.collection("shopping").create({ list_id: list.id, user_id: C.id }), [400, 403], "outsider starts");
  await rejects(B.pb.collection("shopping").create({ list_id: list.id, user_id: A.id }), [400, 403], "for someone else");
  await rejects(A.pb.collection("shopping").create({ list_id: list.id, user_id: A.id }), [400], "twice");
  await rejects(B.pb.collection("shopping").update(s.id, { seen_at: "2030-01-01 00:00:00.000Z" }), [403, 404], "someone else's update");
  await rejects(A.pb.collection("shopping").update(s.id, { user_id: B.id }), [400, 403, 404], "given to someone else");
  await rejects(B.pb.collection("shopping").delete(s.id), [403, 404], "someone else's delete");
  const guest = new PocketBase(URL_);
  assert(!(await guest.collection("shopping").getList(1, 1).catch(() => ({ totalItems: 0 }))).totalItems, "read by a guest");
  const u = await A.pb.collection("shopping").update(s.id, { started_at: "2001-01-01 00:00:00.000Z" });
  assert(u.started_at === s.started_at, "start changed");
  await A.pb.collection("shopping").delete(s.id);
});

section("Substitutes, I'll get it, aisles");
await test("the first one to say \"I'll get it\" keeps it, with the server's time; anyone can buy it", async () => {
  const mk = (x = {}) => A.pb.collection("items").create({ list_id: list.id, original: "queso", translations: { en: "claimed cheese" }, category: "dairy", added_by: A.id, ...x });
  const it = await mk({ claimed_by: B.id });
  assert(!it.claimed_by, "claimed for someone else on creating");
  const items = (u) => u.pb.collection("items");
  assert(!(await items(A).update(it.id, { claimed_by: B.id })).claimed_by, "claimed for someone else");
  const b = await items(B).update(it.id, { claimed_by: B.id, claimed_at: "2001-01-01 00:00:00.000Z" });
  assert(b.claimed_by === B.id && b.claimed_at > "2002", "time taken from the phone");
  const a = await items(A).update(it.id, { claimed_by: A.id });
  assert(a.claimed_by === B.id && a.claimed_at === b.claimed_at, "taken from the first one");
  assert((await items(A).update(it.id, { claimed_by: "", claimed_at: "" })).claimed_by === B.id, "let go by someone else");
  const n = await items(A).update(it.id, { note: "x", claimed_at: "2001-01-01 00:00:00.000Z" });
  assert(n.claimed_by === B.id && n.claimed_at === b.claimed_at, "time changed");
  assert((await items(A).update(it.id, { checked: true })).checked, "someone else can't buy it");
  const free = await items(B).update(it.id, { claimed_by: "" });
  assert(!free.claimed_by && !free.claimed_at, "not let go");
  await rejects(C.pb.collection("items").update(it.id, { claimed_by: C.id }), [403, 404], "outsider");
  await items(A).delete(it.id);
});
await test("a product added again gets back what to take instead", async () => {
  const mk = () => A.pb.collection("items").create({ list_id: list.id, original: "nata", translations: { en: "remembered cream" }, category: "dairy", added_by: A.id });
  const one = await mk();
  await A.pb.collection("items").update(one.id, { substitute: "leche", substitute_tr: { es: "leche", pl: "mleko" } });
  await A.pb.collection("items").update(one.id, { checked: true });
  await A.pb.collection("items").update(one.id, { substitute: "yogur", substitute_tr: { es: "yogur", pl: "jogurt" } });
  const two = await mk();
  assert(two.substitute === "yogur" && two.substitute_tr?.pl === "jogurt", JSON.stringify([two.substitute, two.substitute_tr]));
  for (const i of [one, two]) await A.pb.collection("items").delete(i.id);
});
await test("each one's aisles are only theirs", async () => {
  const r = await A.pb.collection("aisles").create({ list_id: list.id, user_id: A.id, categories: ["dairy", "fruits"] });
  assert((await A.pb.collection("aisles").update(r.id, { categories: ["fruits"] })).categories.length === 1, "not updated");
  await rejects(B.pb.collection("aisles").getOne(r.id), [404], "read by another member");
  await rejects(B.pb.collection("aisles").update(r.id, { categories: [] }), [403, 404], "changed by another member");
  await rejects(B.pb.collection("aisles").create({ list_id: list.id, user_id: A.id, categories: [] }), [400, 403], "for someone else");
  await rejects(C.pb.collection("aisles").create({ list_id: list.id, user_id: C.id, categories: [] }), [400, 403], "outsider");
  await A.pb.collection("aisles").delete(r.id);
});

section("Recipes");
{
  const mine = await A.pb.collection("lists").create({ name: "Recipes", country: "ES", created_by: A.id, code: ("R" + randomUUID().replace(/-/g, "")).slice(0, 6).toUpperCase(), require_approval: false });
  await B.pb.send("/api/babelcart/join", { method: "POST", body: { code: mine.code } });
  const id = () => randomUUID().replace(/-/g, "").slice(0, 15);
  const ing = (es, en, qty = 0, unit = "", note = "") => ({ original: es, translations: { es, en }, category: "other", qty, unit, note });
  const call = (u, path, body) => u.pb.send("/api/babelcart/recipes/" + path, { method: "POST", body, requestKey: null });
  const add = (u, name, ingredients, x = {}) => call(u, "add", { id: id(), list_id: mine.id, name, servings: 4, wanted: 4, ingredients, ...x });
  const rows = async () => Object.fromEntries((await A.pb.collection("items").getFullList({ filter: `list_id="${mine.id}"`, requestKey: null })).map((i) => [i.original + (i.note ? "/" + i.note : ""), i]));
  const says = async (name) => { const i = (await rows())[name]; return i ? [i.qty + i.unit, ...(i.recipes?.more ?? []).map((m) => m.q + m.u)].join("+") : "none"; };
  const is = async (name, want) => { const got = await says(name); assert(got === want, `${name}: ${got}, not ${want}`); };
  let one, two;
  await test("several recipes add up, with what was there; pieces are rounded after adding", async () => {
    await A.pb.collection("items").create({ list_id: mine.id, original: "harina", translations: { es: "harina", en: "flour" }, qty: "1", unit: "kg", category: "grains", added_by: A.id });
    one = await add(A, "Bizcocho", [ing("harina", "flour", 250, "g"), ing("huevo", "egg", 3, "x"), ing("cebolla", "onion", 0.5, "x"), ing("patata", "potato", 500, "g"), ing("sal", "salt")]);
    two = await add(B, "Tortilla", [ing("huevos", "eggs", 5, "x"), ing("cebolla", "onion", 0.5, "x"), ing("patatas", "potatoes", 3, "x"), ing("harina", "flour", 100, "g"), ing("cebolla", "onion", 1, "x", "roja")]);
    await is("harina", "1.35kg"); await is("huevo", "8"); await is("cebolla", "1"); await is("patata", "500g+3x"); await is("sal", ""); await is("cebolla/roja", "1");
    assert(Object.keys(await rows()).length === 6, "repeated products");
  });
  await test("sent twice, it is added once", async () => {
    const again = await call(A, "add", { id: one.id, list_id: mine.id, name: "Bizcocho", servings: 4, wanted: 4, ingredients: [ing("huevo", "egg", 3, "x")] });
    assert(again.id === one.id, "another one"); await is("huevo", "8");
  });
  await test("for more people, only its part grows", async () => {
    await call(B, "servings", { id: one.id, wanted: 6 });
    await is("huevo", "10"); await is("harina", "1.48kg"); await is("cebolla", "2"); await is("patata", "750g+3x");
    await call(B, "servings", { id: one.id, wanted: 4 }); await is("huevo", "8");
  });
  await test("a quantity changed by hand is kept; phones can't write the parts", async () => {
    const egg = (await rows()).huevo;
    const u = await A.pb.collection("items").update(egg.id, { qty: "12", recipes: null });
    assert(u.recipes?.parts?.length === 2, "parts lost");
    const x = await A.pb.collection("items").create({ list_id: mine.id, original: "falso", translations: { en: "fake" }, category: "other", added_by: A.id, recipes: { made: true, parts: [{ r: one.id, q: 1, u: "x" }] } });
    assert(!x.recipes, "parts taken from the phone"); await A.pb.collection("items").delete(x.id);
  });
  await test("taking one out takes only its part; bought and own things stay", async () => {
    await A.pb.collection("items").update((await rows()).sal.id, { checked: true });
    await call(A, "remove", { id: one.id });
    await is("huevo", "9"); await is("harina", "1.1kg"); await is("cebolla", "1"); await is("patata", "3x"); await is("sal", "");
    await call(B, "remove", { id: two.id });
    await is("huevo", "4"); await is("harina", "1kg"); await is("cebolla", "none"); await is("patata", "none"); await is("cebolla/roja", "none"); await is("sal", "");
    assert(!(await rows()).harina.recipes, "something left written");
  });
  await test("bought ones aren't added to", async () => {
    const r = await add(A, "Pan", [ing("sal", "salt", 10, "g")]);
    const all = await A.pb.collection("items").getFullList({ filter: `list_id="${mine.id}" && original="sal"` });
    assert(all.length === 2 && all.some((i) => !i.checked && i.qty === "10"), JSON.stringify(all.map((i) => [i.qty, i.checked])));
    await call(A, "remove", { id: r.id });
  });
  await test("two people at once: nothing is lost", async () => {
    const made = await Promise.all([A, B, A, B, A, B].map((u, i) => add(u, "R" + i, [ing("leche", "milk", 100, "ml")])));
    await is("leche", "600ml");
    await Promise.all(made.map((r) => call(A, "remove", { id: r.id }))); await is("leche", "none");
  });
  await test("twice in one recipe is one line; bought ones follow if they go back; own things aren't deleted", async () => {
    const r = await add(A, "Tarta", [ing("azúcar", "sugar", 100, "g"), ing("azúcar", "sugar", 50, "g"), ing("limón", "lemon", 2, "x"), ing("nata", "cream", 200, "ml"), ing("tomate", "tomato", 500, "g"), ing("tomate", "tomato", 3, "x")]);
    await is("azúcar", "150g"); await is("tomate", "500g+3x");
    const now = await rows(), items = A.pb.collection("items");
    await items.update(now.tomate.id, { qty: "600" }); await is("tomate", "600g+3x");
    await items.update(now.tomate.id, { qty: "4", unit: "x" }); await is("tomate", "4x");
    await items.update(now["limón"].id, { checked: true }); await items.update(now["azúcar"].id, { unavailable: true });
    await A.pb.collection("item_comments").create({ item_id: now.nata.id, text: "de la buena", added_by: A.id });
    const s = await add(B, "Otra", [ing("azúcar", "sugar", 50, "g")]);
    await is("azúcar", "200g"); assert(!(await rows())["azúcar"].unavailable, "still not available");
    await call(A, "remove", { id: r.id }); await call(A, "remove", { id: s.id });
    await is("azúcar", "none"); await is("nata", ""); await is("limón", "2");
    await items.update(now["limón"].id, { checked: false }); await is("limón", "");
    assert(!(await rows())["limón"].recipes, "for a recipe that isn't there");
    await is("tomate", "1x");
    for (const i of Object.values(await rows())) await items.delete(i.id);
  });
  await test("its purchase remembers which recipes it was for", async () => {
    const r = await add(A, "Flan", [ing("vainilla", "vanilla", 2, "x")], { url: "https://example.com/flan" });
    const it = (await rows()).vainilla;
    await A.pb.collection("items").update(it.id, { checked: true });
    await call(A, "remove", { id: r.id }); await A.pb.collection("items").delete(it.id);
    const p = await B.pb.collection("purchases").getFirstListItem(`item_id="${it.id}"`);
    assert(p.recipes?.length === 1 && p.recipes[0].n === "Flan" && p.recipes[0].q === 2 && p.recipes[0].url === "https://example.com/flan", JSON.stringify(p.recipes));
  });
  await test("only members, only through the server, and only what makes sense", async () => {
    const r = await add(A, "X", [ing("té", "tea", 1, "x")], { url: "javascript:alert(1)" });
    assert(r.url === "", "kept a link that isn't one");
    await rejects(add(C, "Y", [ing("té", "tea")]), [404], "outsider adds");
    await rejects(call(C, "servings", { id: r.id, wanted: 2 }), [404], "outsider servings");
    await rejects(call(C, "remove", { id: r.id }), [404], "outsider removes");
    await rejects(C.pb.collection("recipes").getOne(r.id), [404], "outsider reads");
    await B.pb.collection("recipes").getOne(r.id);
    for (const [what, p] of [["create", () => A.pb.collection("recipes").create({ list_id: mine.id, name: "z" })], ["update", () => A.pb.collection("recipes").update(r.id, { name: "z" })], ["delete", () => A.pb.collection("recipes").delete(r.id)]]) await rejects(p(), [400, 403, 404], what);
    await rejects(add(A, "", [ing("té", "tea")]), [400], "no name");
    await rejects(add(A, "Z", []), [400], "no ingredients");
    await rejects(add(A, "Z", Array(81).fill(ing("té", "tea"))), [400], "too many");
    await rejects(add(A, "Z", [{ original: "" }]), [400], "nameless");
    await rejects(add(A, "Z", "té"), [400], "not a list");
    await rejects(call(A, "servings", { id: r.id, wanted: 5000 }), [400], "servings");
    await rejects(new PocketBase(URL_).send("/api/babelcart/recipes/read", { method: "POST", body: { url: "https://example.com" } }), [401], "guest");
  });
  await test("only public https pages are read", async () => {
    for (const url of ["http://127.0.0.1:8090/", "https://localhost/", "https://192.168.1.1/", "https://[::1]/", "https://server-pc.tail3b4002.ts.net/", "https://a.internal/x", "file:///c:/windows/win.ini", "https://user:pw@example.com/", "https://example.com:8090/", "https://2130706433/", "https://127.0.0.1.nip.io/", "https://192.168.1.1.nip.io/", "https://-oC:/x", "x"])
      await rejects(call(A, "read", { url }), [400], url);
  });
  await A.pb.collection("lists").delete(mine.id);
}

section("Accounts");
{
  const l = await A.pb.collection("lists").create({ name: "Flat", country: "PL", created_by: A.id, code: ("C" + randomUUID().replace(/-/g, "")).slice(0, 6).toUpperCase(), require_approval: false });
  for (const u of [B, D]) await u.pb.send("/api/babelcart/join", { method: "POST", body: { code: l.code } });
  const id = () => randomUUID().replace(/-/g, "").slice(0, 15);
  const call = (u, path, body = {}) => u.pb.send("/api/babelcart/accounts/" + path, { method: "POST", body: { list_id: l.id, ...body }, requestKey: null });
  const shop = (u, x = {}) => { const b = { id: id(), payer: u.id, currency: "PLN", total: 10000, common: [A.id, B.id, D.id], personal: [], refunds: [], ...x }; return call(u, "save", b).then(() => b); };
  const owes = async (u, other, cur = "PLN") => (await call(u, "view")).balances.find((b) => b.user === other.id && b.currency === cur)?.amount ?? 0;
  const is = async (u, other, want, cur) => { const a = await owes(u, other, cur), b = await owes(other, u, cur); assert(a === want && a + b === 0, `${a} and ${b}, not ${want}`); };
  let one;
  await test("only an owner turns them on, and the others are told", async () => {
    await rejects(shop(A), [400], "off");
    await rejects(B.pb.collection("lists").update(l.id, { split_costs: true }), [403], "member");
    await A.pb.collection("lists").update(l.id, { split_costs: true });
    const n = await B.pb.collection("notifications").getList(1, 5, { filter: `type="accounts_on" && list_id="${l.id}"` });
    assert(n.items.length === 1, "not told");
  });
  await test("personal things to their people, the rest in equal parts, odd cents to the payer", async () => {
    // 120.00 - 18.00 - 10.01 = 91.99 among three.
    one = await shop(A, { total: 12000, personal: [{ name: "Shampoo", users: [B.id], amount: 1800 }, { name: "Wine", users: [A.id, D.id], amount: 1001 }] });
    await is(A, B, 3066 + 1800); await is(A, D, 3066 + 500); await is(B, D, 0);
    const { mine } = (await call(A, "view")).expenses[0];
    assert(mine.sum === 12000 - 4866 - 3566, JSON.stringify(mine));
    const n = await B.pb.collection("notifications").getList(1, 1, { filter: `type="expense_added" && list_id="${l.id}"` });
    assert(n.items[0]?.params.amount === 4866, "not told how much");
  });
  await test("each one sees only their own part", async () => {
    const v = await call(B, "view"), s = JSON.stringify(v);
    assert(v.expenses.length === 1 && v.expenses[0].mine.sum === 4866 && !("total" in v.expenses[0]) && !("shares" in v.expenses[0]) && !/Wine|3566/.test(s), s);
    await rejects(call(C, "view"), [404], "outsider");
    for (const c of ["expenses", "debt_payments"]) {
      await rejects(A.pb.collection(c).getList(1, 1), [403], c); await rejects(A.pb.collection(c).create({ list_id: l.id }), [403], c);
    }
  });
  await test("sent twice counts once; what I owe them is taken off", async () => {
    await call(A, "save", one); await is(A, B, 4866);
    const n = await B.pb.collection("notifications").getList(1, 9, { filter: `type~"expense" && list_id="${l.id}"` });
    assert(n.totalItems === 1, "told twice");
    await rejects(call(B, "save", one), [404], "someone else's id");
    await shop(B, { total: 2400 }); await is(A, B, 4866 - 800); await is(B, D, 800);
  });
  await test("another currency has its own account", async () => {
    await shop(A, { currency: "EUR", total: 900 }); await is(A, B, 300, "EUR"); await is(A, B, 4066);
  });
  await test("only whoever wrote it corrects it, with refunds", async () => {
    await rejects(call(B, "save", { ...one, edit: true }), [403], "someone else's");
    await rejects(call(B, "delete", { id: one.id }), [403], "someone else's delete");
    one = { ...one, refunds: [{ amount: 1800, item: 0 }, { amount: 300, item: -1 }] };
    await call(A, "save", { ...one, edit: true }); await is(A, B, 2966 - 800); await is(A, D, 2966 + 500);
  });
  await test("only whoever is owed says it is paid, by the amount they see; and undoes it", async () => {
    await rejects(call(B, "settle", { user: A.id, currency: "PLN", amount: -2166 }), [403], "the one who owes");
    await rejects(call(A, "settle", { user: B.id, currency: "PLN", amount: 1 }), [400], "old amount");
    const both = await Promise.allSettled([1, 2].map(() => call(A, "settle", { user: B.id, currency: "PLN", amount: 2166 })));
    assert(both.filter((r) => r.status === "fulfilled").length === 1, "paid twice"); await is(A, B, 0);
    const p = (await call(B, "view")).payments[0]; assert(p.gave && p.amount === 2166 && !p.mine, JSON.stringify(p));
    await rejects(call(B, "unsettle", { id: p.id }), [404], "someone else's undo");
    await call(A, "unsettle", { id: p.id }); await is(A, B, 2166);
  });
  await test("only what makes sense", async () => {
    for (const [what, x] of [["negative", { total: -5 }], ["half cents", { total: 10.5 }], ["huge", { total: 1e12 }], ["text", { total: "100" }], ["currency", { currency: "zł" }], ["outsider", { common: [A.id, C.id] }], ["outsider pays", { payer: C.id }], ["more than the ticket", { personal: [{ name: "x", users: [B.id], amount: 10001 }] }], ["nobody", { common: [] }], ["for nobody", { personal: [{ name: "x", users: [], amount: 5 }] }], ["refund", { refunds: [{ amount: 5, item: 3 }] }], ["big refund", { refunds: [{ amount: 10001, item: -1 }] }]])
      await rejects(shop(A, x), [400], what);
    await rejects(shop(C), [404], "outsider");
  });
  await test("whom a product is for: only people of the list; and it is offered when bought", async () => {
    const items = A.pb.collection("items");
    const it = await items.create({ list_id: l.id, original: "peine", translations: { en: "comb" }, category: "hygiene", added_by: A.id, for_users: [D.id, C.id] });
    assert(it.for_users.join() === D.id, "outsider in it");
    await items.update(it.id, { checked: true });
    let v = await call(A, "view"); assert(v.pending.length === 1 && v.pending[0].users.join() === D.id && v.pending[0].buyer === A.id, JSON.stringify(v.pending));
    await items.update(it.id, { for_users: [B.id] }); v = await call(A, "view"); assert(v.pending[0].users.join() === B.id, "not followed");
    const e = await shop(A, { total: 500, common: [A.id], personal: [{ name: "peine", users: [B.id], amount: 500, purchase: v.pending[0].id }] });
    assert(!(await call(A, "view")).pending.length, "offered again");
    await call(A, "delete", { id: e.id }); assert((await call(A, "view")).pending.length === 1, "not offered after deleting");
  });
  await test("someone leaves: the debt stays, closed by whoever is left", async () => {
    await shop(D, { total: 9000 });
    const before = await owes(A, D); assert(before === 3466 - 3000, String(before));
    const m = await A.pb.collection("list_members").getFirstListItem(`list_id="${l.id}" && user_id="${D.id}"`);
    await A.pb.collection("list_members").delete(m.id);
    await rejects(call(D, "view"), [404], "left");
    const v = await call(A, "view"), b = v.balances.find((x) => x.user === D.id);
    assert(b && !b.here && b.name && b.amount === before, JSON.stringify(v.balances));
    await rejects(shop(A), [400], "still shared with them");
    await call(A, "settle", { user: D.id, currency: "PLN", amount: before, forgiven: true });
    assert((await call(A, "view")).payments[0].forgiven, "not forgiven");
    const mine = await owes(B, D); assert(mine === 800 - 3000, String(mine));
    await call(B, "settle", { user: D.id, currency: "PLN", amount: mine }); assert(await owes(B, D) === 0, "not closed");
  });
  await test("deleting the list says if something is open", async () => {
    assert((await call(A, "open")).open === true, "not open");
    await A.pb.collection("lists").delete(l.id);
  });
}

section("Deleting");
await test("non-owner can't delete the list", async () => {
  await rejects(B.pb.collection("lists").delete(list.id), [400, 403, 404], "member deletes list");
});
await test("owner deletes the list → items cascade away", async () => {
  await A.pb.collection("lists").delete(list.id);
  created.lists = created.lists.filter((id) => id !== list.id);
  await rejects(A.pb.collection("items").getOne(item.id), [404], "item survived");
  await waitFor(bEvents, (ev) => ev.some((e) => e.action === "delete" && e.record.id === item.id));
});

// ── cleanup ───────────────────────────────────────────────────────────────
if (unsubB) await unsubB();
await unsubC();
if (!KEEP) {
  for (const id of created.lists) {
    try { await A.pb.collection("lists").delete(id); } catch { /* not owner */ }
    try { await B.pb.collection("lists").delete(id); } catch { /* not owner */ }
  }
  for (const u of [A, B, C, D]) {
    try { await u.pb.collection("users").delete(u.id); } catch (err) { console.log(`  (could not delete user ${u.id}: ${err.message})`); }
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.log(failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);
