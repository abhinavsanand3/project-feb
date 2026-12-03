/* Service worker: instant loads + offline.
   App files: served from cache, refreshed in the background.
   Data file: always network first so new commits show up. */
const CACHE = "pf-v5";
const SHELL = [
  "./",
  "index.html",
  "assets/css/style.css",
  "assets/js/config.js",
  "assets/js/auth.js",
  "assets/js/store.js",
  "assets/js/fx.js",
  "assets/js/charts.js",
  "assets/js/app.js",
  "assets/img/favicon.svg",
  "manifest.webmanifest"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // never touch GitHub API calls
  if (url.hostname === "api.github.com") return;

  // data: network first, cache fallback
  if (url.pathname.endsWith("/progress.json")) {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(url.pathname, copy));
        return res;
      }).catch(() => caches.match(url.pathname))
    );
    return;
  }

  // everything else: stale-while-revalidate
  e.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res.ok || res.type === "opaque") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
