// QuickCam service worker: precache the app shell for offline use.
var CACHE = "quickcam-v1";
var ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./shared.js",
  "./record/",
  "./record/index.html",
  "./record/record.js",
  "./record/manifest.webmanifest",
  "./settings/",
  "./settings/index.html",
  "./settings/settings.js",
  "./settings/manifest.webmanifest",
  "./icons/record-192.png",
  "./icons/record-512.png",
  "./icons/settings-192.png",
  "./icons/settings-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(ASSETS);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(event.request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put(event.request, copy);
          });
        }
        return response;
      }).catch(function () { return cached; });
      // Cache-first for instant startup; refresh in the background.
      return cached || network;
    })
  );
});
