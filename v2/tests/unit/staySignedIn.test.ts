// Staying signed in on a phone: the session survives a busy server, no signal, a turned-down pass, and the move from
// Safari to the Home Screen app on an iPhone. Fake network and fake browser storage only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { restRpc, RpcError } from '../../src/data/rpc';
import { localStore, memoryStore, SupabaseAuth } from '../../src/data/supabaseAuth';
import { iPhoneBrowser } from '../../src/screens/Auth';

type Reply = { status: number; body?: unknown } | 'offline';
function net(reply: (url: string, auth: string) => Reply) {
  const calls: Array<{ url: string; auth: string }> = [];
  const f = (async (url: string, init: RequestInit) => {
    const auth = (init.headers as Record<string, string>).authorization ?? '';
    calls.push({ url, auth });
    const r = reply(url, auth);
    if (r === 'offline') throw new TypeError('Failed to fetch');
    return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const rpcStub = { call: async () => { throw new Error('unused'); } };
function wire(reply: (url: string, auth: string) => Reply, session = { access_token: 'a1', refresh_token: 'r1', expires_at: 2_000_000 }) {
  const n = net(reply);
  const store = memoryStore(); store.set(session);
  const auth = new SupabaseAuth({ url: 'https://db.example.test', publishableKey: 'pk', store, rpc: rpcStub, redirectTo: 'https://app.example.test/', fetch: n.f, nowSec: () => 1_000_000 });
  const rpc = restRpc({ url: 'https://db.example.test', publishableKey: 'pk', schema: 'press', token: (fresh) => auth.token(fresh), fetch: n.f });
  return { auth, rpc, store, calls: n.calls };
}

describe('the pass is renewed instead of signing the golfer out', () => {
  it('a turned-down pass (phone clock off) is renewed once and the call goes through', async () => {
    const w = wire((url, auth) => url.includes('refresh_token') ? { status: 200, body: { access_token: 'a2', refresh_token: 'r2', expires_in: 3600 } } : auth === 'Bearer a1' ? { status: 401, body: { code: 'PGRST301', message: 'JWT expired' } } : { status: 200, body: 'ok' });
    expect(await w.rpc.call('me')).toBe('ok');
    expect(w.calls.map((c) => c.auth)).toEqual(['Bearer a1', '', 'Bearer a2']);
    expect(w.store.get()).toMatchObject({ access_token: 'a2', refresh_token: 'r2' });
  });

  it('no signal for the renewal: the call waits to be sent, and the phone stays signed in', async () => {
    const w = wire((url) => url.includes('refresh_token') ? 'offline' : { status: 401 });
    const e = (await w.rpc.call('me').catch((x: unknown) => x)) as RpcError;
    expect([e.code, e.retry]).toEqual(['network', true]);
    expect(w.store.get()).not.toBeNull();
  });

  it('a busy sign-in service keeps the session too', async () => {
    const w = wire((url) => url.includes('refresh_token') ? { status: 503 } : { status: 401 });
    expect(((await w.rpc.call('me').catch((x: unknown) => x)) as RpcError).code).toBe('network');
    expect(w.store.get()).not.toBeNull();
    expect(await w.auth.token(true)).toBe('a1');
  });

  it('only a session the sign-in service refuses means signed out', async () => {
    const w = wire((url) => url.includes('refresh_token') ? { status: 400, body: { error_code: 'refresh_token_not_found' } } : { status: 401 });
    expect(((await w.rpc.call('me').catch((x: unknown) => x)) as RpcError).code).toBe('signed_out');
    expect(w.store.get()).toBeNull();
  });

  it('another window that already renewed the pass wins over a refusal', async () => {
    const w = wire(() => ({ status: 400 }), { access_token: 'a1', refresh_token: 'r1', expires_at: 1_000_010 });
    const pending = w.auth.token();
    w.store.set({ access_token: 'b2', refresh_token: 'rb2', expires_at: 1_003_600 });
    expect(await pending).toBe('b2');
    expect(w.store.get()).toMatchObject({ refresh_token: 'rb2' });
  });
});

describe('Safari to the Home Screen app on an iPhone', () => {
  afterEach(() => vi.unstubAllGlobals());
  // A phone's storage and cookie jar. The Home Screen app gets a copy of Safari's cookies, not its storage.
  function phone(cookies = new Map<string, string>()) {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) });
    const written: string[] = [];
    vi.stubGlobal('document', {
      get cookie() { return [...cookies].map(([k, v]) => `${k}=${v}`).join('; '); },
      set cookie(line: string) {
        written.push(line);
        const [pair] = line.split(';'); const i = pair!.indexOf('=');
        if (/Max-Age=0/.test(line)) cookies.delete(pair!.slice(0, i)); else cookies.set(pair!.slice(0, i), pair!.slice(i + 1));
      },
    });
    vi.stubGlobal('location', { protocol: 'https:' });
    return { cookies, items, written };
  }

  it('signing in in Safari carries over to the Home Screen app; signing out there clears it', () => {
    const safari = phone();
    const s = { access_token: 'a', refresh_token: 'r', expires_at: 9 };
    localStore().set(s);
    expect(safari.written[0]).toMatch(/^press2_session=.+; Path=\/; Max-Age=604800; SameSite=Strict; Secure$/);

    const home = phone(new Map(safari.cookies)); // added to the Home Screen: cookies copied, storage empty
    expect(home.items.size).toBe(0);
    expect(localStore().get()).toEqual(s);
    expect(home.items.get('press2.session')).toBe(JSON.stringify(s)); // kept in its own storage from now on

    localStore().set(null);
    expect(localStore().get()).toBeNull();
    expect(home.cookies.size).toBe(0);
  });

  it('a damaged cookie is ignored', () => {
    phone(new Map([['press2_session', '%7Bnot-json']]));
    expect(localStore().get()).toBeNull();
  });
});

describe('the iPhone tip on the sign-in screen', () => {
  const ua = { iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1', ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', android: 'Mozilla/5.0 (Linux; Android 15) Chrome/130 Mobile' };
  it('shows only in Safari on an iPhone or iPad, not in the Home Screen app or on other phones', () => {
    expect(iPhoneBrowser({ userAgent: ua.iphone, maxTouchPoints: 5 }, () => false)).toBe(true);
    expect(iPhoneBrowser({ userAgent: ua.ipad, maxTouchPoints: 5 }, () => false)).toBe(true);
    expect(iPhoneBrowser({ userAgent: ua.iphone, maxTouchPoints: 5, standalone: true }, () => false)).toBe(false);
    expect(iPhoneBrowser({ userAgent: ua.iphone, maxTouchPoints: 5 }, () => true)).toBe(false);
    expect(iPhoneBrowser({ userAgent: ua.ipad, maxTouchPoints: 0 }, () => false)).toBe(false);
    expect(iPhoneBrowser({ userAgent: ua.android, maxTouchPoints: 5 }, () => false)).toBe(false);
  });
});
