// SafeNet service worker: offline app shell + bounded OpenStreetMap tile
// cache. Never cache API, auth or location data.
// Keep VERSION in sync with APP_VERSION (src/lib/version.ts) and
// package.json on every release: the versioned cache name purges the
// previous shell on activate, and any byte change here is what makes
// browsers detect the update in the first place.
const VERSION = '1.1.0';
const CACHE = `safenet-shell-v${VERSION}`;
// Keep in sync with TILE_CACHE_NAME / MAX_CACHED_TILES in src/lib/features.ts.
const TILE_CACHE = 'safenet-tiles-v1';
const MAX_CACHED_TILES = 800;
const SHELL = ['/', '/manifest.webmanifest', '/safenet-logo.svg', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  // Deliberately NO skipWaiting() here: a new version stays *waiting*
  // while the current one controls the page, so the app can show the
  // "SafeNet update available — Update now" banner and the user chooses
  // when to reload (never mid-incident). First install still activates
  // immediately because no older worker controls the page.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});
// The banner's "Update now" button posts this; activating + claiming
// clients fires controllerchange in the page, which reloads once.
self.addEventListener('message', (e) => {
  if (e.data && (e.data.type === 'SKIP_WAITING' || e.data === 'SKIP_WAITING')) {
    self.skipWaiting();
  }
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // Keep the tile cache across shell updates: downloaded offline maps
      // must survive an app update.
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE && k !== TILE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isTile = (url) =>
  /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname) && /^\/\d+\/\d+\/\d+\.png$/.test(url.pathname);

async function trimTiles(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_CACHED_TILES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Map tiles: cache-first (this is what makes downloaded areas work
  // offline), fill the cache from the network on a miss, evict oldest
  // beyond the cap. Cache key is normalised to the canonical tile host so
  // a/b/c subdomain requests hit the same entry the downloader saved.
  if (isTile(url)) {
    const key = `https://tile.openstreetmap.org${url.pathname}`;
    e.respondWith((async () => {
      const cache = await caches.open(TILE_CACHE);
      const cached = await cache.match(key);
      if (cached) return cached;
      const res = await fetch(e.request);
      if (res.ok) {
        await cache.put(key, res.clone());
        trimTiles(cache);
      }
      return res;
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/')));
    return;
  }
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request).then((r) => {
        if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return r;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
