/**
 * RedeRisco - Service Worker leve para PWA instalável e cache básico (v4 endurecida)
 */
const CACHE_NAME = "rederisco-static-v15";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./whatsappCard.js",
  "./pmrr.js",
  "./researcher.js",
  "./formatRules.js",
  "./geoValidator.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./logo-rederisco.png",
  "./logo-geotec.png"
];

const ALLOWED_CACHE_EXT = /\.(?:html|css|js|json|kml|png|svg|webp|woff2?)$/i;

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
  // Só intercepta recursos do mesmo domínio (não toca em tiles Esri/OSM, Open-Meteo nem Apps Script)
  if (url.origin !== self.location.origin) return;

  const isRootPath = url.pathname.endsWith("/") || url.pathname === "";
  const isAllowedAsset = isRootPath || ALLOWED_CACHE_EXT.test(url.pathname);
  // Ignora query strings desconhecidas e extensões fora da allowlist (SEC-15)
  if (!isAllowedAsset || url.search) return;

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
