const scope = self.registration.scope
const prefix = 'kiln-log:' + scope + ':'
const current = prefix + '__VERSION__'
const files = __FILES__.map(path => new URL(path, scope).href)

// Cloudflare Pages 308-redirects /index.html to /. Caching that followed
// response stores a redirected response, and Safari refuses it for
// navigations ("Response served by service worker has redirections").
// Re-wrap redirected responses so the cached copy is a plain 200.
async function clean(response) {
  if (!response.redirected) return response
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

self.addEventListener('install', event => {
  // Take over immediately: the operator refreshes mid-firing and must get
  // the new version, not wait until every tab is closed.
  self.skipWaiting()
  event.waitUntil(caches.open(current).then(cache => Promise.all(
    files.map(async url => {
      const response = await fetch(new Request(url, { cache: 'reload' }))
      if (!response.ok) throw new Error('precache failed: ' + url)
      await cache.put(url, await clean(response))
    })
  )))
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
    .then(async response => response ? clean(response) : fetch(event.request)))
})
