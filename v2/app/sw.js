// The Press moved to https://thepressgolf.vercel.app/. Phones that still have this address's offline helper
// load this once: it clears the saved copies and removes itself, so the address forwards to the new one.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
  })());
});
