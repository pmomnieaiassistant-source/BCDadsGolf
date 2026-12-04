// The REST door and the sign-in adapter, against a fake network. No real service is contacted.
import { describe, expect, it } from 'vitest';
import { RESET_SENT, SIGN_IN_FAILED } from '../../src/data/auth';
import { restRpc, RpcError, type Rpc } from '../../src/data/rpc';
import { memoryStore, sessionFromHash, SupabaseAuth } from '../../src/data/supabaseAuth';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function fakeFetch(reply: (c: Call) => { status: number; body?: unknown } | 'offline') {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const c = { url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const r = reply(c);
    if (r === 'offline') throw new TypeError('Failed to fetch');
    return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('restRpc', () => {
  const make = (reply: Parameters<typeof fakeFetch>[0], token: string | null = 'user-token') => {
    const net = fakeFetch(reply);
    return { rpc: restRpc({ url: 'https://db.example.test/', publishableKey: 'pk_test', schema: 'press', token: async (fresh) => (fresh ? null : token), fetch: net.f }), calls: net.calls };
  };

  it('posts named arguments to the function, as the member, in the press schema', async () => {
    const { rpc, calls } = make(() => ({ status: 200, body: 7 }));
    expect(await rpc.call('set_score', { p_round: 'r', p_patch: { gross: 4 } })).toBe(7);
    expect(calls[0]).toMatchObject({ url: 'https://db.example.test/rest/v1/rpc/set_score', method: 'POST', body: { p_round: 'r', p_patch: { gross: 4 } } });
    expect(calls[0]!.headers).toMatchObject({ apikey: 'pk_test', authorization: 'Bearer user-token', 'content-profile': 'press', 'accept-profile': 'press' });
  });

  it('turns failures into plain words and says whether to try again', async () => {
    const cases: Array<[Parameters<typeof fakeFetch>[0], string, boolean, RegExp]> = [
      [() => 'offline', 'network', true, /No signal/],
      [() => ({ status: 503 }), 'server', true, /try again/i],
      [() => ({ status: 400, body: { code: 'P0001', message: 'This round is finished. Reopen it to change a score.' } }), 'invalid', false, /finished/],
      [() => ({ status: 409, body: { code: '40001', message: 'This card changed on another device. Refresh and try again.' } }), 'conflict', false, /another device/],
      [() => ({ status: 403, body: { code: '42501', message: 'permission denied for table rounds' } }), 'forbidden', false, /^You cannot do that\.$/],
      [() => ({ status: 401, body: { code: 'PGRST301', message: 'JWT expired' } }), 'signed_out', false, /sign in/],
    ];
    for (const [reply, code, retry, msg] of cases) {
      const e = (await make(reply).rpc.call("x").catch((x: unknown) => x)) as RpcError;
      expect(e).toBeInstanceOf(RpcError);
      expect([e.code, e.retry]).toEqual([code, retry]);
      expect(e.message).toMatch(msg);
    }
  });

  it('refuses odd function names before sending anything', async () => {
    const { rpc, calls } = make(() => ({ status: 200 }));
    await expect(rpc.call('x;drop')).rejects.toThrow('Unknown action');
    expect(calls).toHaveLength(0);
  });
});

describe('SupabaseAuth', () => {
  const rpc: Rpc & { log: unknown[] } = { log: [], async call<T>(fn: string, args?: Record<string, unknown>) { this.log.push([fn, args]); if (fn === 'invitation_status') return [{ email: args?.p_token === 'good' ? 'pat@example.test' : null, state: args?.p_token === 'good' ? 'valid' : 'invalid' }] as T; if (fn === 'redeem_invitation' && args?.p_token === 'unverified') throw new RpcError('invalid', 'Confirm your email address first.', false); return 'member-id' as T; } };
  const setup = (reply: Parameters<typeof fakeFetch>[0], now = 1_000_000) => {
    const net = fakeFetch(reply);
    const store = memoryStore();
    rpc.log = [];
    return { auth: new SupabaseAuth({ url: 'https://db.example.test', publishableKey: 'pk_test', store, rpc, redirectTo: 'https://app.example.test/#/', fetch: net.f, nowSec: () => now }), store, calls: net.calls };
  };
  const session = { access_token: 'a1', refresh_token: 'r1', expires_in: 3600 };

  it('sign in keeps the session; a wrong password says only that the pair does not match', async () => {
    const ok = setup((c) => (c.body as { password: string }).password === 'correct horse battery' ? { status: 200, body: session } : { status: 400, body: { error: 'invalid_grant', error_description: 'Invalid login credentials' } });
    expect(await ok.auth.signIn(' Pat@Example.test ', 'wrong')).toEqual({ ok: false, message: SIGN_IN_FAILED });
    expect(ok.store.get()).toBeNull();
    expect(await ok.auth.signIn('Pat@Example.test', 'correct horse battery')).toEqual({ ok: true });
    expect(ok.calls[1]!.body).toEqual({ email: 'pat@example.test', password: 'correct horse battery' });
    expect(ok.store.get()).toEqual({ access_token: 'a1', refresh_token: 'r1', expires_at: 1_003_600 });
    expect(await ok.auth.token()).toBe('a1');
  });

  it('refreshes the token a minute before it runs out; a dead refresh signs the phone out', async () => {
    let n = 0;
    const s = setup((c) => c.url.includes('refresh_token') ? (++n === 1 ? { status: 200, body: { access_token: 'a2', refresh_token: 'r2', expires_in: 3600 } } : { status: 400 }) : { status: 200, body: session }, 1_000_000);
    s.store.set({ access_token: 'a1', refresh_token: 'r1', expires_at: 1_000_030 });
    const [x, y] = await Promise.all([s.auth.token(), s.auth.token()]);
    expect([x, y]).toEqual(['a2', 'a2']);
    expect(s.calls.filter((c) => c.url.includes('refresh_token'))).toHaveLength(1); // one refresh for both callers
    s.store.set({ access_token: 'a2', refresh_token: 'r2', expires_at: 1_000_010 });
    expect(await s.auth.token()).toBeNull();
    expect(s.store.get()).toBeNull();
  });

  it('password reset gives the same answer whether or not the email exists, even offline', async () => {
    for (const reply of [() => ({ status: 200 }), () => ({ status: 404 }), () => 'offline' as const]) {
      expect(await setup(reply).auth.requestReset('who@example.test')).toEqual({ ok: true });
    }
    expect(RESET_SENT).toMatch(/If that email belongs to a member/);
  });

  it('accepting an invitation: set a password with the link’s session, then join with a name', async () => {
    const s = setup(() => ({ status: 200, body: {} }));
    expect(await s.auth.invitation('good')).toEqual({ state: 'valid', email: 'pat@example.test' });
    expect(await s.auth.invitation('bad')).toEqual({ state: 'invalid' });
    expect(await s.auth.acceptInvitation('good', 'Pat', 'correct horse battery')).toMatchObject({ ok: false, message: /Open the link/ });
    s.store.set({ access_token: 'inv', refresh_token: 'r', expires_at: 2_000_000 });
    expect(await s.auth.acceptInvitation('good', 'Pat', 'short')).toMatchObject({ ok: false, message: /at least 12/ });
    expect(await s.auth.acceptInvitation('good', ' Pat ', 'correct horse battery')).toEqual({ ok: true });
    expect(s.calls.at(-1)).toMatchObject({ url: 'https://db.example.test/auth/v1/user', method: 'PUT', body: { password: 'correct horse battery' } });
    expect(rpc.log.at(-1)).toEqual(['redeem_invitation', { p_token: 'good', p_display_name: 'Pat' }]);
    expect(await s.auth.acceptInvitation('unverified', 'Pat', 'correct horse battery')).toMatchObject({ ok: false, verifyEmail: true });
  });

  it('sign out clears this phone even with no signal', async () => {
    const s = setup(() => 'offline');
    s.store.set({ access_token: 'a', refresh_token: 'r', expires_at: 2_000_000 });
    await s.auth.signOut(true);
    expect(s.store.get()).toBeNull();
    expect(s.calls[0]!.url).toContain('logout?scope=global');
  });
});

describe('links from emails', () => {
  it('takes the session out of the address and sends the golfer to the right screen', () => {
    expect(sessionFromHash('#/play', 100)).toBeNull();
    expect(sessionFromHash('#access_token=a&refresh_token=r&expires_in=600&type=recovery', 100)).toEqual({ session: { access_token: 'a', refresh_token: 'r', expires_at: 700 }, kind: 'recovery', next: '#/auth/new-password' });
    expect(sessionFromHash('#access_token=a&refresh_token=r&expires_at=900&type=invite', 100)).toMatchObject({ kind: 'invite', session: { expires_at: 900 } });
    expect(sessionFromHash('#error=access_denied&error_code=otp_expired', 100)).toEqual({ error: 'This link has expired or was already used.', next: '#/auth/link-invalid' });
  });
});

describe('server start-up', async () => {
  const { serverConfig, takeLinkFromAddress } = await import('../../src/app/ServerApp');
  it('runs on the phone alone unless given an https address and a publishable key; refuses a secret key', () => {
    expect(serverConfig({})).toBeNull();
    expect(serverConfig({ VITE_PRESS_URL: 'http://db.example.test', VITE_PRESS_KEY: 'pk' })).toBeNull();
    expect(serverConfig({ VITE_PRESS_URL: 'https://db.example.test', VITE_PRESS_KEY: 'sb_publishable_x' })).toEqual({ url: 'https://db.example.test', publishableKey: 'sb_publishable_x' });
    expect(() => serverConfig({ VITE_PRESS_URL: 'https://db.example.test', VITE_PRESS_KEY: 'sb_secret_x' })).toThrow('secret key');
  });
  it('an invitation link keeps its token and lands on the join screen; the session is stored, not left in the address', () => {
    const store = memoryStore();
    const tok = 'ab'.repeat(32);
    expect(takeLinkFromAddress({ hash: '#access_token=a&refresh_token=r&expires_in=60&type=invite', search: `?invite=${tok}`, pathname: '/' }, store, 10)).toBe(`#/auth/invite/${tok}`);
    expect(store.get()).toEqual({ access_token: 'a', refresh_token: 'r', expires_at: 70 });
    expect(takeLinkFromAddress({ hash: '#access_token=a&refresh_token=r&type=invite', search: '?invite=<script>', pathname: '/' }, memoryStore(), 10)).toBe('#/play');
    expect(takeLinkFromAddress({ hash: '#/play/new', search: '', pathname: '/' }, memoryStore(), 10)).toBeNull();
  });
});
