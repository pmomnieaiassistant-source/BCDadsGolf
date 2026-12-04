// The generated service worker, run against fake browser parts: what it keeps, what it never touches.
import { describe, expect, it } from 'vitest';
import { swSource } from '../../src/pwa/swSource';

function boot(files: string[]) {
  const handlers: Record<string, (e: any) => void> = {};
  const stores = new Map<string, Map<string, string>>();
  const caches = {
    open: async (n: string) => { const m = stores.get(n) ?? new Map(); stores.set(n, m); return { addAll: async (xs: string[]) => xs.forEach((x) => m.set(x, `cached ${x}`)), put: async (k: string, v: string) => m.set(k, v) }; },
    keys: async () => [...stores.keys()],
    delete: async (n: string) => stores.delete(n),
    match: async (k: string | { url: string }) => { const key = typeof k === 'string' ? k : './' + new URL(k.url).pathname.slice(1); for (const m of stores.values()) if (m.has(key)) return m.get(key); return undefined; },
  };
  let net = true;
  const fetchFn = async (r: { url: string }) => { if (!net) throw new TypeError('offline'); return { ok: true, clone: () => `fresh ${r.url}`, body: `fresh ${r.url}` }; };
  const self = { addEventListener: (t: string, f: (e: any) => void) => { handlers[t] = f; }, location: { origin: 'https://app.example.test' }, clients: { claim: async () => undefined }, skipWaiting: () => { (self as any).skipped = true; } };
  new Function('self', 'caches', 'fetch', 'URL', swSource('v1', files))(self, caches, fetchFn, URL);
  const run = async (type: string, e: any) => { let p: Promise<unknown> | undefined; handlers[type]!({ ...e, waitUntil: (x: Promise<unknown>) => { p = x; }, respondWith: (x: Promise<unknown>) => { p = x; } }); return p ? await p : 'not handled'; };
  return { run, stores, self, offline: () => { net = false; } };
}
const req = (url: string, extra: Record<string, unknown> = {}) => ({ request: { url, method: 'GET', mode: 'no-cors', ...extra } });

describe('service worker', () => {
  it('keeps the shell on install (never the source maps) and clears older versions on activate', async () => {
    const sw = boot(['assets/app-1.js', 'assets/app-1.js.map', 'assets/app-1.css']);
    await sw.run('install', {});
    expect([...sw.stores.get('press2-v1')!.keys()]).toEqual(['./', './assets/app-1.js', './assets/app-1.css']);
    sw.stores.set('press2-old', new Map()); sw.stores.set('other-app', new Map());
    await sw.run('activate', {});
    expect([...sw.stores.keys()].sort()).toEqual(['other-app', 'press2-v1']);
  });
  it('never touches the server, sign-in or any change', async () => {
    const sw = boot([]);
    expect(await sw.run('fetch', req('https://db.example.test/rest/v1/rpc/round_state'))).toBe('not handled');
    expect(await sw.run('fetch', req('https://app.example.test/x', { method: 'POST' }))).toBe('not handled');
  });
  it('opens with no signal from the copy on the phone', async () => {
    const sw = boot(['assets/app-1.js']);
    await sw.run('install', {});
    expect(await sw.run('fetch', req('https://app.example.test/', { mode: 'navigate' }))).toMatchObject({ body: 'fresh https://app.example.test/' });
    sw.offline();
    expect(await sw.run('fetch', req('https://app.example.test/', { mode: 'navigate' }))).toBe('fresh https://app.example.test/');
    expect(await sw.run('fetch', req('https://app.example.test/assets/app-1.js'))).toBe('cached ./assets/app-1.js');
  });
  it('switches to a new version only when the app asks', async () => {
    const sw = boot([]);
    await sw.run('message', { data: 'something else' });
    expect((sw.self as any).skipped).toBeUndefined();
    await sw.run('message', { data: 'SKIP_WAITING' });
    expect((sw.self as any).skipped).toBe(true);
  });
});
