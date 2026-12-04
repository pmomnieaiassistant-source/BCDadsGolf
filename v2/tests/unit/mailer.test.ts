import { describe, expect, it } from 'vitest';
import { supabaseMailer } from '../../server/invite';
import { takeLinkFromAddress } from '../../src/app/ServerApp';
import { memoryStore } from '../../src/data/supabaseAuth';

describe('invitation email', () => {
  const calls: Array<{ url: string; key: string | null; body: unknown }> = [];
  const fake = (statuses: number[]) => (async (url: string, init: RequestInit) => {
    calls.push({ url, key: new Headers(init.headers).get('apikey'), body: JSON.parse(String(init.body)) });
    return new Response('{}', { status: statuses.shift() ?? 500 });
  }) as unknown as typeof fetch;

  it('invites a new person with the platform key; someone with an account gets a sign-in email with the public key', async () => {
    calls.length = 0;
    const link = 'https://app.test/?invite=' + 'a'.repeat(64);
    expect(await supabaseMailer('https://db.test/', 'PLATFORM', 'PUBLIC', fake([200])).send('pat@example.test', link)).toBe('sent');
    expect(calls[0]).toEqual({ url: `https://db.test/auth/v1/invite?redirect_to=${encodeURIComponent(link)}`, key: 'PLATFORM', body: { email: 'pat@example.test' } });
    calls.length = 0;
    expect(await supabaseMailer('https://db.test', 'PLATFORM', 'PUBLIC', fake([422, 200])).send('pat@example.test', link)).toBe('sent');
    expect(calls[1]).toMatchObject({ url: expect.stringMatching(/\/auth\/v1\/otp\?redirect_to=/), key: 'PUBLIC', body: { email: 'pat@example.test', create_user: false } });
    expect(await supabaseMailer('https://db.test', 'PLATFORM', 'PUBLIC', fake([500])).send('pat@example.test', link)).toBe('failed');
  });

  it('the link from either email opens the accept screen with the invitation', () => {
    const t = 'b'.repeat(64);
    for (const type of ['invite', 'magiclink']) {
      const store = memoryStore();
      const next = takeLinkFromAddress({ hash: `#access_token=x&refresh_token=y&expires_in=3600&type=${type}`, search: `?invite=${t}`, pathname: '/' }, store, 1000);
      expect(next).toBe(`#/auth/invite/${t}`);
      expect(store.get()).not.toBeNull();
    }
    expect(takeLinkFromAddress({ hash: '#access_token=x&refresh_token=y&expires_in=3600&type=magiclink', search: '?invite=not-hex', pathname: '/' }, memoryStore(), 1000)).toBe('#/play');
  });
});
