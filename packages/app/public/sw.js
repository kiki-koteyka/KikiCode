// KikiCode: retire the old upstream Workbox service worker and its precache.
//
// Existing browser profiles still controlled by an older Workbox worker fetch
// this script on the next registration/update check (the old app called
// navigator.serviceWorker.register("/sw.js")). The new worker activates
// immediately, drops the old precached app shells and unregisters itself; it
// installs no fetch handler, so subsequent navigations go straight to the
// local KikiCode server and get the current build. New pages never register a
// service worker at all.
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim().catch(() => undefined)
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key.startsWith("workbox-")).map((key) => caches.delete(key)))
      await self.registration.unregister()
    })(),
  )
})
