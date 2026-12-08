/// <reference lib="webworker" />
const worker = globalThis as unknown as ServiceWorkerGlobalScope
const scope = worker.registration.scope
const prefix = 'miku-ledger:' + scope + ':'
const cacheName = prefix + '__BUILD_VERSION__'
const files: string[] = /* __BUILD_ASSETS__ */ []
const urls = new Set(files.map(file => new URL(file, scope).href))
const page = new URL('index.html', scope).href

worker.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })))
    await worker.skipWaiting()
  })())
})

worker.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
    await worker.clients.claim()
  })())
})

worker.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const requested = new URL(event.request.url)
  if (event.request.mode === 'navigate') requested.search = ''
  const url = requested.href
  const navigation = event.request.mode === 'navigate' && (url === scope || url === page)
  if (!navigation && !urls.has(url)) return
  event.respondWith((async () => {
    const cached = await (await caches.open(cacheName)).match(navigation ? page : url)
    return cached || fetch(event.request)
  })())
})
