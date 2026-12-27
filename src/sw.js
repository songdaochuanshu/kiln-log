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

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (event.request.mode === 'navigate') url.search = ''
  const path = url.href === scope ? scope + 'index.html' : url.href
  if (!files.includes(path)) return
  event.respondWith(caches.open(current).then(async cache =>
    (await cache.match(path)) || fetch(event.request)
  ))
})
