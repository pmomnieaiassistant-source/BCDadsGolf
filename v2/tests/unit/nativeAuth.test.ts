import { afterEach, describe, expect, it } from 'vitest';
import { hasNativeAuth, validSession } from '../../src/data/nativeAuth';
import { SupabaseAuth, memoryStore, type Session } from '../../src/data/supabaseAuth';

const g = globalThis as unknown as { window?: unknown };
afterEach(() => { delete g.window; });
const S = (n: number, exp: number): Session => ({ access_token: `header.${'a'.repeat(30)}${n}.sig`, refresh_token: `r${n}`, expires_at: exp });
const rpc = { call: async () => { throw new Error('unused'); } };

describe('sign-in shared with the iPhone app', () => {
  it('is used only inside the iPhone app', () => {
    expect(hasNativeAuth()).toBe(false);
    g.window = { pressNative: { auth: true } };
    expect(hasNativeAuth()).toBe(false);
    g.window = { pressNative: { auth: true }, webkit: { messageHandlers: { pressAuth: { postMessage: async () => null } } } };
    expect(hasNativeAuth()).toBe(true);
  });

  it('accepts only a complete session from the native side', () => {
    expect(validSession(S(1, 100))).toBe(true);
    expect(validSession({ access_token: 'x', refresh_token: 'r', expires_at: 1 })).toBe(false);
    expect(validSession({ ...S(1, 100), expires_at: NaN })).toBe(false);
    expect(validSession(null)).toBe(false);
  });

  it('never renews the session itself when the native side does it', async () => {
    const store = memoryStore(); store.set(S(1, 1000));
    let fetched = 0, asked = 0;
    const auth = new SupabaseAuth({ url: 'https://x.supabase.co', publishableKey: 'k', store, rpc, redirectTo: 'https://a/', nowSec: () => 2000,
      fetch: (async () => { fetched++; return new Response('{}'); }) as typeof fetch,
      refresh: async () => { asked++; return S(2, 9000); } });
    expect(await auth.token()).toBe(S(2, 9000).access_token);
    expect(store.get()?.refresh_token).toBe('r2');
    expect([fetched, asked]).toEqual([0, 1]);
  });

  it('stays signed in when the native side cannot renew now, and signs out when it says so', async () => {
    const store = memoryStore(); store.set(S(1, 1000));
    let answer: Session | null | 'keep' = 'keep';
    const auth = new SupabaseAuth({ url: 'https://x', publishableKey: 'k', store, rpc, redirectTo: 'https://a/', nowSec: () => 2000, refresh: async () => answer });
    expect(await auth.token()).toBe(S(1, 1000).access_token);
    answer = null;
    expect(await auth.token()).toBeNull();
    expect(store.get()).toBeNull();
  });

  it('waits for the two sides to agree before the first token', async () => {
    const store = memoryStore(); store.set(S(1, 9999));
    let release!: () => void;
    const ready = new Promise<void>((r) => { release = r; });
    const auth = new SupabaseAuth({ url: 'https://x', publishableKey: 'k', store, rpc, redirectTo: 'https://a/', nowSec: () => 2000, refresh: async () => 'keep', ready });
    const t = auth.token();
    store.set(S(3, 9999)); // the native side's newer session arrives
    release();
    expect(await t).toBe(S(3, 9999).access_token);
  });
});
