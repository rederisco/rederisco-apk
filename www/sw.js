/**
 * RedeRisco - Service Worker leve para PWA instalável e cache básico
 */
const CACHE_NAME = "rederisco-static-v3";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./formatRules.js",
  "./geoValidator.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./logo-rederisco.png",
  "./logo-geotec.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Só intercepta recursos do mesmo domínio (não toca em tiles Esri/OSM nem Apps Script)
  if (url.origin !== self.location.origin) return;

  // Estratégia Network-First com fallback para cache (garante atualizações rápidas + offline básico)
  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === "basic") {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return networkRes;
      })
      .catch(() => caches.match(req))
  );
});
