// The service worker, written out at build time with the exact list of files in that build (spec §18.1).
// - The app shell (page, scripts, styles, icons) is kept on the phone, so the app opens with no signal.
// - Hashed files never change, so they come from the phone first; the page itself is fetched fresh when possible.
// - Requests to other addresses (the club's server, sign-in) are never cached or touched: scores and sessions only
//   ever live in the app's own storage, where the outbox manages them.
// - A new version installs quietly and waits; the app asks the golfer before switching, never mid-round.

export function swSource(version: string, files: readonly string[]): string {
  const shell = JSON.stringify(['./', ...files.filter((f) => !f.endsWith('.map')).map((f) => `./${f}`)]);
  return `// The Press service worker, build ${version}. Generated; do not edit.
const VERSION = ${JSON.stringify(version)};
const CACHE = 'press2-' + VERSION;
const SHELL = ${shell};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('press2-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // the server and sign-in: straight to the network, never cached
  if (req.mode === 'navigate' || url.pathname.endsWith('/index.html')) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); }
      return res;
    }).catch(() => caches.match('./', { cacheName: CACHE }).then((r) => r || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
`;
}
