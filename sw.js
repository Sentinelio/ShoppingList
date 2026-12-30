// BabelCart's service worker: opens the app without a connection.
// Built by vite.config.ts, which fills in the version and the files.
//   · The page: from the network, as always; the kept copy only when there is
//     no connection, the server fails, or it takes more than 4 s.
//   · Its scripts, styles and fonts (their name changes with the content) and
//     the product icons: the kept copy first.
//   · The API and everything else: untouched.
// To switch it off, publish a sw.js that deletes the "babelcart-" caches and
// unregisters itself.
const SHELL = "babelcart-app-ee371268ec07";
const ICONS = "babelcart-icons-1";
const FILES = ["assets/AccountsSheet-_dcZdURW.js","assets/RecipesSheet-DvwQFBHc.js","assets/Sheet-VqDV4eD1.js","assets/WhoSheet-BSJet4TM.js","assets/de-wF6raVrL.js","assets/dm-sans-extra-wght-normal-C8QhzAqN.woff2","assets/dm-sans-latin-ext-wght-normal-B9sJhHgp.woff2","assets/dm-sans-latin-wght-normal-DZLx6dj7.woff2","assets/fr-ARe9tMyl.js","assets/index-BPy3Cd9V.css","assets/index-CK3k1UzK.js","assets/jsQR-BNC5uUb1.js","assets/nl-V7cvrCD9.js","assets/pocketbase-C4aN7jJB.js","assets/pt-BTgip_lJ.js","assets/react-DnideA7a.js","assets/react-dom-BiSfSI2t.js","assets/rolldown-runtime-DF2fYuay.js"];
const ENTRY = "assets/index-CK3k1UzK.js";
const base = new URL("./", self.location.href).pathname;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const page = await fetch("./", { cache: "reload" });
    // Published halfway: the page still asks for other files. Next time.
    if (!page.ok || page.redirected || !(await page.clone().text()).includes(ENTRY)) throw new Error("not published yet");
    const cache = await caches.open(SHELL);
    await cache.addAll(FILES);
    await cache.put("./", page);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("babelcart-") && k !== SHELL && k !== ICONS) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function page(request) {
  const kept = await (await caches.open(SHELL)).match("./");
  const net = fetch(request).then((r) => (r.status >= 500 && kept ? kept : r));
  if (!kept) return net;
  const late = new Promise((resolve) => setTimeout(() => resolve(kept), 4000));
  return Promise.race([net.catch(() => kept), late]);
}

async function file(request, name) {
  const cache = await caches.open(name);
  const kept = await cache.match(request, { ignoreVary: true });
  if (kept) return kept;
  const res = await fetch(request);
  if (res.status === 200 && !(res.headers.get("content-type") || "").includes("text/html")) {
    if (name === ICONS) cache.keys().then((all) => Promise.all(all.slice(0, Math.max(0, all.length - 400)).map((k) => cache.delete(k)))).catch(() => {});
    cache.put(request, res.clone()).catch(() => {}); // no room: it still works
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(base)) return;
  const path = url.pathname.slice(base.length);
  if (request.mode === "navigate") {
    if (path === "" || path === "index.html") event.respondWith(page(request));
  } else if (path.startsWith("assets/")) event.respondWith(file(request, SHELL));
  else if (path.startsWith("fluent/") || /^(icon-\d+|favicon)\./.test(path)) event.respondWith(file(request, ICONS));
});
