const CACHE_NAME = 'b737-max-copa-pwa-v3';

function cleanResponse(resp) {
  if (!resp || !resp.redirected) return Promise.resolve(resp);
  return resp.arrayBuffer().then(buf => new Response(buf, {
    status: resp.status,
    statusText: resp.statusText,
    headers: resp.headers
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const scopeUrl = self.registration.scope;
    const files = ['index.html', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

    for (const file of files) {
      try {
        const url = new URL(file, scopeUrl).href;
        const resp = await fetch(url, { cache: 'reload' });
        if (resp && resp.ok) {
          const clean = await cleanResponse(resp);
          await cache.put(url, clean.clone());
          // Also map root scope URL ('./') directly to index.html
          if (file === 'index.html') {
            await cache.put(scopeUrl, clean.clone());
          }
        }
      } catch (err) {
        console.warn('Pre-cache skip:', file, err);
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const scopeUrl = self.registration.scope;
  const indexUrl = new URL('index.html', scopeUrl).href;

  // For ALL page navigations (opening from Home Screen or Safari), ALWAYS return cached index.html cleanly!
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = (await cache.match(req, { ignoreSearch: true })) || (await cache.match(indexUrl)) || (await cache.match(scopeUrl));

      // Background refresh if online (never blocks Airplane Mode!)
      const bgUpdate = fetch(indexUrl, { cache: 'no-cache' }).then(async resp => {
        if (resp && resp.ok) {
          const clean = await cleanResponse(resp);
          await cache.put(indexUrl, clean.clone());
          await cache.put(scopeUrl, clean.clone());
          return clean;
        }
        return null;
      }).catch(() => null);

      if (cached) {
        event.waitUntil(bgUpdate);
        return cached;
      }
      const net = await bgUpdate;
      return net || new Response('Offline cache not initialized yet. Open once with Wi-Fi.', { status: 503 });
    })());
    return;
  }

  // Other assets (icons, manifest, etc.)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const resp = await fetch(req);
      if (resp && resp.ok && resp.type === 'basic') {
        const clean = await cleanResponse(resp);
        await cache.put(req, clean.clone());
        return clean;
      }
      return resp;
    } catch (_) {
      return caches.match(indexUrl);
    }
  })());
});
