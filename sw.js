// The old app (V1) is gone. Phones that still have its offline helper load this once: it clears V1's saved
// copies and removes itself, so the address opens the new app at v2/app/ instead.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('press-v') || k.startsWith('bdg')) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
  })());
});
