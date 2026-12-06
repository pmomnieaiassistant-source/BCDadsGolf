// The guest's side of a scorecard link: only their own scores leave the phone, with what the phone saw before the
// change (so a change on top of another phone's newer score is a conflict), and nothing else can be sent.
import { describe, expect, it } from 'vitest';
import { GuestBackend, guestUrl, isGuestToken, remoteGuest, type GuestPort, type GuestView } from '../../src/data/guest';
import { labGuestPort } from '../../src/design-lab/guestLab';
import type { Rpc } from '../../src/data/rpc';

const T = 'a'.repeat(64);

describe('guest scorecard links', () => {
  it('a link is the app address with the token after #, so the web host never sees it', () => {
    expect(guestUrl(T, { origin: 'https://example.test', pathname: '/' })).toBe(`https://example.test/#/guest/${T}`);
    expect(isGuestToken(T)).toBe(true);
    for (const bad of [undefined, '', 'abc', 'A'.repeat(64), `${T}0`]) expect(isGuestToken(bad)).toBe(false);
  });

  it('sends the token and the score, and never whose card (the server takes that from the link)', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const view = { pid: 'p2', until: '2027-01-01T00:00:00Z', round: { id: 'r', playDate: '2026-06-01T00:00:00', scores: {}, participants: [] } } as unknown as GuestView;
    const rpc: Rpc = { call: async <X,>(fn: string, args: Record<string, unknown> = {}) => { calls.push([fn, args]); return view as X; } };
    const port = remoteGuest(rpc, T);
    expect((await port.view()).round.playDate).toBe('2026-06-01');
    await port.score('h1', { gross: 4 }, 'req-1', { gross: null });
    expect(calls).toEqual([
      ['guest_view', { p_token: T }],
      ['guest_set_score', { p_token: T, p_hole: 'h1', p_patch: { gross: 4 }, p_request: 'req-1', p_before: { gross: null } }],
    ]);
  });

  it('the round screen can enter only the guest\'s own scores; every other command is refused on the phone', async () => {
    const sent: unknown[] = [];
    const lab = labGuestPort('live');
    const port: GuestPort = { view: lab.view, score: async (...a) => { sent.push(a); return lab.score(...a); } };
    const api = new GuestBackend(port);
    const me = await api.me();
    expect(me.id).toBe('guest:p2');
    const r = (await api.round('lab-round'))!;
    const h7 = r.holes[6]!.id;
    const after = await api.command(r.id, { type: 'score', requestId: 'x1', participantId: 'p2', holeId: h7, patch: { gross: 5 }, at: '2026-06-01T15:00:00Z' });
    expect(after.scores.p2![h7]!.gross).toBe(5);
    expect(sent).toEqual([[h7, { gross: 5 }, 'x1', { gross: null }]]); // what the phone saw before: no score yet
    await expect(api.command(r.id, { type: 'score', requestId: 'x2', participantId: 'p1', holeId: h7, patch: { gross: 3 }, at: '2026-06-01T15:00:00Z' })).rejects.toThrow('only enter your own');
    await expect(api.command(r.id, { type: 'status', requestId: 'x3', status: 'finished', at: '2026-06-01T15:00:00Z' })).rejects.toThrow('only enter your own');
    await expect(api.command(r.id, { type: 'par', requestId: 'x4', holeId: h7, par: 5, at: '2026-06-01T15:00:00Z' })).rejects.toThrow('only enter your own');
    expect(sent).toHaveLength(1);
    expect(() => api.feed()).toThrow();
  });

  it('what a guest is shown holds no member ids', async () => {
    const v = await labGuestPort('live').view();
    expect(v.round.createdBy).toBe('');
    expect(v.round.participants.every((p) => p.memberId === null)).toBe(true);
  });
});
