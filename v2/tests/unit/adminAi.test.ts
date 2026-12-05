// The owner's AI key test in the app: what the Club page is told for each answer the `ai` function can give.
import { describe, expect, it } from 'vitest';
import { remoteAdmin } from '../../src/data/admin';
import type { Rpc } from '../../src/data/rpc';

const rpc = { call: () => Promise.reject(new Error('not used')) } as unknown as Rpc;
const sent: Array<{ url: string; body: unknown; auth: string | null }> = [];
const port = (answer: () => Response | Promise<Response>) => remoteAdmin(rpc, {
  url: 'https://club.example.test/', publishableKey: 'sb_publishable_test', token: async () => 'tok',
  fetch: (async (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') }); return answer(); }) as unknown as typeof fetch,
});
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('owner AI key check (app side)', () => {
  it('asks the ai function for its status as the signed-in member', async () => {
    sent.length = 0;
    const s = await port(() => json(200, { tasks: [{ id: 'check', on: true, left: 4 }, { id: 'notes', on: false, left: 20 }] })).aiCheckStatus();
    expect(s).toEqual({ state: 'on', left: 4 });
    expect(sent[0]).toEqual({ url: 'https://club.example.test/functions/v1/ai', body: { action: 'status' }, auth: 'Bearer tok' });
  });
  it('reads off when the server has the key test switched off or does not list it', async () => {
    expect(await port(() => json(200, { tasks: [{ id: 'check', on: false, left: 5 }] })).aiCheckStatus()).toEqual({ state: 'off', left: 5 });
    expect(await port(() => json(200, { tasks: [] })).aiCheckStatus()).toEqual({ state: 'off', left: 0 });
  });
  it('reads unreachable when the function is not deployed or there is no signal', async () => {
    expect(await port(() => new Response('Not found', { status: 404 })).aiCheckStatus()).toEqual({ state: 'unreachable', left: 0 });
    expect(await port(() => { throw new TypeError('Failed to fetch'); }).aiCheckStatus()).toEqual({ state: 'unreachable', left: 0 });
  });
  it('sends one check run and passes the server’s plain refusal through', async () => {
    sent.length = 0;
    await port(() => json(200, { ok: true })).aiCheck();
    expect(sent[0]!.body).toEqual({ action: 'run', task: 'check', input: {} });
    await expect(port(() => json(409, { error: { code: 'state', message: 'This is switched off.' } })).aiCheck()).rejects.toThrow('This is switched off.');
    await expect(port(() => json(403, { error: { code: 'forbidden', message: 'Only the owner can do this.' } })).aiCheck()).rejects.toMatchObject({ code: 'forbidden' });
  });
});
