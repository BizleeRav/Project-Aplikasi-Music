const CACHE_NAME = 'aurasound-v156';
const IMAGE_CACHE = 'aurasound-images-v4';

// Core App Shell ONLY (excludes large promo images in /images/ and /download/)
const APP_SHELL_FILES = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon.svg',
  '/icons/icon-180.png',
  '/css/style.css',
  '/css/better-lyrics.css',
  '/css/mobile-redesign.css',
  '/css/aura-rewind.css',
  '/js/better-lyrics-core.js',
  '/js/audio-cache.js',
  '/js/offline-storage.js',
  '/js/audio-engine.js',
  '/js/yt-player.js',
  '/js/taste-engine.js',
  '/js/suno-studio.js',
  '/js/motion-lyrics.js',
  '/js/ambient-mode.js',
  '/js/aura-rewind.js',
  '/js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(
        APP_SHELL_FILES.map(path =>
          fetch(path, { cache: 'no-cache' })
            .then(res => (res && res.status === 200) ? cache.put(path, res) : null)
            .catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.map(key => {
          if (key !== CACHE_NAME && key !== IMAGE_CACHE) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Never intercept or cache API calls or native virtual offline streams
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__offline/')) {
    return;
  }

  // Cache images (YouTube thumbnails, google CDN, and local images) using Cache-First strategy
  if (url.hostname.includes('ytimg.com') || url.hostname.includes('googleusercontent.com') || url.pathname.startsWith('/images/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(cache => {
        return cache.match(event.request).then(cachedResponse => {
          if (cachedResponse) {
            return cachedResponse;
          }
          return fetch(event.request).then(networkResponse => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(event.request, networkResponse.clone());
              return networkResponse;
            }
            if (url.hostname.includes('ytimg.com') && url.pathname.includes('/vi_webp/') && (!networkResponse || networkResponse.status === 404)) {
              const fallbackUrl = event.request.url.replace('/vi_webp/', '/vi/').replace('.webp', '.jpg');
              return fetch(fallbackUrl).then(fbRes => {
                if (fbRes && fbRes.status === 200) {
                  cache.put(event.request, fbRes.clone());
                }
                return fbRes;
              }).catch(() => networkResponse);
            }
            return networkResponse;
          }).catch(() => cachedResponse || Response.error());
        });
      })
    );
    return;
  }

  // App navigation (HTML): Network-First + cache fallback to /index.html
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200) {
            const copy = response.clone();
            const copyIndex = response.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, copy).catch(() => {});
              cache.put('/index.html', copyIndex).catch(() => {});
            });
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request)
            .then(r => r || caches.match('/index.html'))
            .then(r => r || caches.match('/'))
        )
    );
    return;
  }

  // Core static app shell assets (/css/*, /js/*, /manifest.json): Network-First + cache under both full URL and pathname
  const isSameOrigin = url.origin === self.location.origin;
  const isShellAsset = isSameOrigin && (
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/js/') ||
    url.pathname === '/manifest.json'
  );

  if (isShellAsset) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200) {
            const copyExact = response.clone();
            const copyPath = response.clone();
            caches.open(CACHE_NAME).then(cache => {
              cache.put(event.request, copyExact).catch(() => {});
              cache.put(url.pathname, copyPath).catch(() => {});
            });
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request)
            .then(r => r || caches.match(url.pathname))
        )
    );
    return;
  }

  // Default: Network-first with cache fallback
  event.respondWith(
    fetch(event.request)
      .then(response => response)
      .catch(() => caches.match(event.request))
  );
});
