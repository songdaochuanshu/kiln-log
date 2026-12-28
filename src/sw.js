const scope = self.registration.scope
const prefix = 'kiln-log:' + scope + ':'
const current = prefix + '__VERSION__'
const files = __FILES__.map(path => new URL(path, scope).href)

self.addEventListener('install', event => {
  event.waitUntil(caches.open(current).then(cache =>
    cache.addAll(files.map(url => new Request(url, { cache: 'reload' })))
  ))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== current) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

// Only the controlling release can confirm its own precache is still complete.
self.addEventListener('message', event => {
  if (event.data !== 'check-kiln-cache') return
  event.waitUntil((async () => {
    const cache = await caches.open(current)
    const urls = new Set((await cache.keys()).map(request => request.url))
    const complete = urls.has(scope + 'index.html') && files.every(url => urls.has(url))
    event.source.postMessage({ type: 'kiln-cache', complete })
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (event.request.mode === 'navigate') {
    url.search = ''
    url.hash = ''
  }
  const path = url.href === scope ? scope + 'index.html' : url.href
  if (!files.includes(path)) return
  event.respondWith(caches.match(path, { cacheName: current })
    .catch(() => undefined)
    .then(response => response || fetch(event.request)))
})
