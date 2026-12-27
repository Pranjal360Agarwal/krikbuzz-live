/* Krikbuzz Live service worker: offline scorecard + wicket notifications */
const VERSION = 'krikbuzz-v1'
const STATIC_CACHE = `${VERSION}-static`
const DATA_CACHE = `${VERSION}-data`
const CORE_ASSETS = ['/', '/icon.svg', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  )
})

function isCacheableApi(pathname) {
  // Match snapshots, ball replays and leaderboards only — never auth or mutations
  return (
    /^\/api\/matches\/[^/]+(\/(balls|leaderboard))?$/.test(pathname) ||
    pathname === '/api/matches' ||
    pathname === '/api/health'
  )
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname === '/ws') return
  if (url.pathname.startsWith('/_next/webpack-hmr') || url.pathname.startsWith('/__nextjs')) return

  // API reads: network-first, fall back to the last cached snapshot when offline
  if (url.pathname.startsWith('/api/')) {
    const cacheable = isCacheableApi(url.pathname)
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (cacheable && response.ok) {
            const copy = response.clone()
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(async () => {
          const cached = await caches.match(request)
          if (cached) return cached
          return new Response(
            JSON.stringify({ error: 'You are offline and no cached data is available.', code: 'offline' }),
            { status: 503, headers: { 'content-type': 'application/json' } },
          )
        }),
    )
    return
  }

  // Hashed build assets and icons: cache-first with background refresh
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icon') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/apple-icon.png'
  ) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request)
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone())
            return response
          })
          .catch(() => cached)
        return cached || network
      }),
    )
    return
  }

  // Navigations: network-first so a new deploy is picked up immediately, cached shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(async () => {
          const cached = (await caches.match(request)) || (await caches.match('/'))
          return (
            cached ||
            new Response('You are offline and this page has not been saved yet.', {
              status: 503,
              headers: { 'content-type': 'text/plain' },
            })
          )
        }),
    )
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus()
      }
      if (self.clients.openWindow) return self.clients.openWindow('/')
      return undefined
    }),
  )
})
