// Keeping each account's data on the phone apart (spec §18.3): one database per sign-in account, the old shared
// database adopted only by its owner, and the account read from the session token.
import { describe, expect, it } from 'vitest';
import { accountDb, adoptLegacy, MemoryKV } from '../../src/data/kv';
import { subjectOf } from '../../src/data/supabaseAuth';

const jwt = (payload: object) => `x.${btoa(JSON.stringify(payload)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.y`;
const A = '11111111-2222-4333-8444-555555555555';

describe('accounts on one phone', () => {
  it('reads the account id from the session token, and nothing else', () => {
    expect(subjectOf({ access_token: jwt({ sub: A, role: 'authenticated' }), refresh_token: 'r', expires_at: 1 })).toBe(A);
    expect(subjectOf({ access_token: jwt({ sub: 'not-an-id' }), refresh_token: 'r', expires_at: 1 })).toBeNull();
    expect(subjectOf({ access_token: 'garbage', refresh_token: 'r', expires_at: 1 })).toBeNull();
    expect(subjectOf(null)).toBeNull();
    expect(accountDb(A)).toBe(`press2-acct-${A}`);
  });
  it('the old shared database moves to its owner only', async () => {
    const legacy = new MemoryKV();
    await legacy.set('me', JSON.stringify({ id: 'm1', name: 'Ann' }));
    await legacy.set('sync:q:000000000001', '{"seq":1}');
    await legacy.set('round:r1', '{}');
    const other = new MemoryKV();
    expect(await adoptLegacy(legacy, other, 'm2')).toBe('not_mine');
    expect(await other.keys('')).toEqual([]);
    const mine = new MemoryKV();
    await mine.set('round:r1', '{"newer":true}');
    expect(await adoptLegacy(legacy, mine, 'm1')).toBe('adopted');
    expect(await mine.keys('')).toEqual(['me', 'round:r1', 'sync:q:000000000001']);
    expect(await mine.get('round:r1')).toBe('{"newer":true}'); // what the account already has is kept
    expect(await adoptLegacy(new MemoryKV(), mine, 'm1')).toBe('empty');
  });
});
