// The whole app is downloaded once per version, then always opened from this
// cache: at once, without network, and also on a weak signal or a captive wifi.
// A delivery is seen by phones only if this number changes (with APP_VERSION).
const CACHE = 'scores-v60';
const ASSETS = ['./', 'index.html', 'dix-mille.html', 'yams.html', 'scoppa.html', 'flechettes.html', 'poker.html', 'joueurs.html', 'autre.html', 'style.css', 'en.js', 'i18n.js', 'common.js', 'install.js', 'stats.js', 'regles.js', 'roster.js', 'sync.js', 'fusion.js', 'joueurs.js', 'autre.js', 'camera-scan.js', 'decoder.js', 'vendor/qrcode.js', 'vendor/jsQR.js', 'vendor/zxing-reader.js', 'vendor/zxing-reader-3.1.6.wasm', 'counter.js', 'yams.js', 'scoppa.js', 'poker.js', 'manifest.webmanifest', 'manifest-en.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  // 'reload': never a file of the previous version left in the browser's cache.
  const files = ASSETS.map((url) => new Request(url, { cache: 'reload' }));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(respond(e.request));
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  try {
    return await fetch(request);
  } catch (err) {
    // Unknown address without network: the home page rather than an error.
    if (request.mode === 'navigate') return Response.redirect('./');
    throw err;
  }
}
