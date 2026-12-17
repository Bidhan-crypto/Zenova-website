const CACHE_NAME = 'zenova-shell-__BUILD_ID__';
const SHELL_URLS = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/zenova-192.png',
  '/icons/zenova-512.png',
  '/icons/zenova-maskable-192.png',
  '/icons/zenova-maskable-512.png',
  '/icons/apple-touch-icon.png',
  ...'__PRECACHE_ASSETS__'.split('|').filter(Boolean),
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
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
      try {
        const response = await fetch(request);
        if (response.ok && url.pathname === '/' && !url.search) {
          const cache = await caches.open(CACHE_NAME);
          try {
            await cache.put('/', response.clone());
          } catch (error) {
            console.warn('Zenova could not refresh its offline app shell:', error);
          }
        }
        return response;
      } catch {
        const cachedShell = url.pathname === '/' && !url.search
          ? await caches.match('/', { ignoreVary: true })
          : null;
        return cachedShell || await caches.match('/offline.html', { ignoreVary: true });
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
