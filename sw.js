// Keeps the site itself in the browser, so that it opens without network. Comics and data never pass through here:
// volumes are kept by js/offline.js, and the requests to Google are left alone.
const CACHE = "shell";
const PATIENCE = 4000;  // ms given to the network before the kept copy is used
const FILES = ["./", "app.css", "guide.css", "manifest.webmanifest", "privacy.html", "terms.html", "icons/icon-180.png", "icons/icon-512.png", "js/app.js", "js/auth.js", "js/books.js", "js/cards.js",
  "js/catalog.js", "js/cbz.js", "js/config.js", "js/covers.js", "js/drive.js", "js/guide.js", "js/library.js", "js/logic.js", "js/offline.js", "js/outbox.js", "js/paths.js", "js/picker.js", "js/progress.js",
  "js/reader.js", "js/statistics.js", "js/store.js", "js/theme.js", "js/ui.js", "js/views.js"];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache:"no-cache"})))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(answer(e, url.origin+url.pathname.replace(/index\.html$/, "")));  // without what Google adds to the address
});

async function answer(e, key){
  const cache = await caches.open(CACHE), fresh = fetch(e.request).then(async r => {
    if (r.ok) await cache.put(key, r.clone());
    return r;
  });
  e.waitUntil(fresh.catch(() => {}));  // a late answer is kept for the next time
  const first = await Promise.race([fresh.catch(() => null), new Promise(r => setTimeout(r, PATIENCE, null))]);
  return first || await cache.match(key) || fresh;
}
