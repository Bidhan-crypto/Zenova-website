const CACHE_NAME = 'zenova-shell-__BUILD_ID__';
const SHELL_URLS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/zenova-48.png',
  '/icons/zenova-72.png',
  '/icons/zenova-96.png',
  '/icons/zenova-128.png',
  '/icons/zenova-144.png',
  '/icons/zenova-152.png',
  '/icons/zenova-192.png',
  '/icons/zenova-256.png',
  '/icons/zenova-384.png',
  '/icons/zenova-512.png',
  '/icons/zenova-maskable-192.png',
  '/icons/zenova-maskable-512.png',
  '/icons/apple-touch-icon.png',
  ...'__PRECACHE_ASSETS__'.split('|').filter(Boolean),
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Precache each URL independently so one missing optional asset never
    // aborts the whole service worker installation.
    await Promise.all(SHELL_URLS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch (error) {
        console.warn('Zenova could not precache', url, error);
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith('zenova-') && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName)),
      ))
      .then(() => self.clients.claim()),
  );
});

function isPrivateOrStreamingRequest(request, url) {
  return request.method !== 'GET'
    || url.origin !== self.location.origin
    || url.pathname === '/api'
    || url.pathname.startsWith('/api/')
    || request.headers.has('authorization')
    || request.headers.has('range')
    || request.destination === 'video'
    || request.destination === 'audio'
    || request.destination === 'media'
    || request.headers.get('accept')?.includes('video/');
}

function isStaticAssetRequest(request, url) {
  return !url.search
    && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))
    && ['script', 'style', 'image', 'font'].includes(request.destination);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isPrivateOrStreamingRequest(request, url)) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        const contentType = response.headers.get('content-type') || '';
        if (response.ok && contentType.includes('text/html')) {
          try {
            // Every SPA route serves the same app shell, so keep the latest
            // shell cached for offline and 404 fallback navigation.
            await cache.put('/', response.clone());
          } catch (error) {
            console.warn('Zenova could not refresh its offline app shell:', error);
          }
          return response;
        }
        if (response.status === 404) {
          // If a static host lacks the SPA rewrite, still boot the cached
          // app shell for client-side routes such as /admin/discovery.
          const cachedShell = await cache.match('/', { ignoreVary: true });
          if (cachedShell) return cachedShell;
        }
        return response;
      } catch {
        // Any SPA route can fall back to the cached app shell so internal
        // routes still boot offline instead of showing a blank page.
        const cachedShell = await cache.match('/', { ignoreVary: true });
        if (cachedShell) return cachedShell;
        const offline = await cache.match('/offline.html', { ignoreVary: true });
        return offline || new Response('Zenova is offline.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })());
    return;
  }

  if (!isStaticAssetRequest(request, url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cachedResponse = await cache.match(request, { ignoreVary: true });
    if (cachedResponse) return cachedResponse;

    const response = await fetch(request);
    const cacheControl = response.headers.get('cache-control') || '';
    if (
      response.ok
      && response.type === 'basic'
      && !/\b(private|no-store)\b/i.test(cacheControl)
    ) {
      await cache.put(request, response.clone());
    }
    return response;
  })());
});
