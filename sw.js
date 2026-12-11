/* TotK RU cooking calculator — offline cache */
const CACHE = 'totk-calc-d29b61d55f';
const CACHE_PREFIX = 'totk-calc-';
const ICON_MANIFEST = './item-icons/manifest.json';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

async function storeInCache(request, response) {
  if (!response || !response.ok) return false;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone());
    return true;
  } catch (err) {
    console.warn('[sw] cache write skipped:', err && err.message);
    return false;
  }
}

// Optional item art is cached in chunks; one missing image must not block the app.
async function addAllSettled(cache, paths, chunkSize) {
  let ok = 0;
  let failed = 0;
  for (let i = 0; i < paths.length; i += chunkSize) {
    const chunk = paths.slice(i, i + chunkSize);
    const results = await Promise.allSettled(chunk.map((p) => cache.add(p)));
    results.forEach((r) => {
      if (r.status === 'fulfilled') ok += 1;
      else failed += 1;
    });
  }
  if (failed) console.warn('[sw] precache: ok=' + ok + ' failed=' + failed);
  return { ok, failed };
}

async function precacheIcons(cache) {
  try {
    const res = await fetch(ICON_MANIFEST, { cache: 'reload' });
    if (!res || !res.ok) return;
    const ids = await res.json();
    if (!Array.isArray(ids)) return;
    const paths = [ICON_MANIFEST].concat(
      ids
        .map((id) => String(id).trim())
        .filter(Boolean)
        .map((id) => './item-icons/' + id + '.webp')
    );
    await addAllSettled(cache, paths, 10);
  } catch (err) {
    // Манифеста или картинок ещё нет — устанавливаемся без них.
    console.warn('[sw] item-icons precache skipped:', err && err.message);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Основные файлы обязательны: при сбое старый SW и его офлайн-кэш остаются.
    await cache.addAll(ASSETS);
    await precacheIcons(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          // удаляем только кэши этого приложения (префикс totk-calc-),
          // кэши других приложений на origin не трогаем
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Навигация: network-first, чтобы после обновления PWA сразу отдавалась
  // свежая страница; кэш — офлайн-фолбэк.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const clean = new URL(request.url);
            clean.search = '';
            event.waitUntil(storeInCache(new Request(clean.href), response));
          }
          return response;
        })
        .catch(() => caches.match(request, { ignoreSearch: true }))
        .then((cached) => {
          if (cached) return cached;
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;

      return fetch(request).then((response) => {
        if (response && response.ok) event.waitUntil(storeInCache(request, response));
        return response;
      }).catch(() => {
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
