// A guest's tournament link: the calls it makes (the token, never who the guest is), how the matches stand on the
// guest's phone, and how a guest on a team is matched to a golfer in the round a match is scored from.
import { describe, expect, it } from 'vitest';
import { liveFromRounds, remoteTourGuest, tourGuestUrl } from '../../src/data/guest';
import { labTourGuestPort } from '../../src/design-lab/guestLab';
import { suggestPlaces } from '../../src/screens/Tournaments';
import type { Rpc } from '../../src/data/rpc';

const T = 'b'.repeat(64);

describe('guest tournament links', () => {
  it('the link carries the token after #, apart from round links', () => {
    expect(tourGuestUrl(T, { origin: 'https://example.test', pathname: '/' })).toBe(`https://example.test/#/guest/t/${T}`);
  });

  it('sends only the token, the round and the score: never whose card', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const view = { pid: 'p2', until: '2027-01-01T00:00:00Z', round: { id: 'r', playDate: '2026-06-01T00:00:00' } };
    const rpc: Rpc = { call: async <X,>(fn: string, args: Record<string, unknown> = {}) => { calls.push([fn, args]); return view as X; } };
    const port = remoteTourGuest(rpc, T);
    await port.view();
    expect((await port.round('r').view()).round.playDate).toBe('2026-06-01');
    await port.round('r').score('h1', { gross: 5 }, 'req-1');
    expect(calls).toEqual([
      ['tour_guest_view', { p_token: T }],
      ['tour_guest_round', { p_token: T, p_round: 'r' }],
      ['tour_guest_set_score', { p_token: T, p_round: 'r', p_hole: 'h1', p_patch: { gross: 5 }, p_request: 'req-1' }],
    ]);
  });

  it('works out a match still being played from its round, and leaves finished and unlinked matches alone', async () => {
    const v = await labTourGuestPort('live').view();
    const live = liveFromRounds(v);
    expect(Object.keys(live)).toEqual(['m1']); // m2 has a result
    expect(live.m1!.state).toBe('live');
    expect(live.m1!.headline).toMatch(/through 6$/);
  });

  it('a sealed round shows nothing, and a round that cannot score the match says why', async () => {
    const v = await labTourGuestPort('live').view();
    expect(liveFromRounds({ ...v, rounds: { 'lab-round': { id: 'lab-round', sealed: true } } }).m1!.state).toBe('sealed');
    const noGuest = { ...v, tournament: { ...v.tournament, sessions: v.tournament.sessions.map((s) => ({ ...s, matches: s.matches.map((m) => ({ ...m, guestPids: null })) })) } };
    expect(liveFromRounds(noGuest).m1!.state).toBe('problem');
  });
});

describe('matching a tournament guest to a golfer in the round', () => {
  const round = [{ id: 'p1', name: 'Alex Fairway' }, { id: 'p2', name: 'Sam Bunker' }, { id: 'p3', name: 'Robin Green' }, { id: 'p4', name: 'Robin Hood' }];
  it('the same name first (ignoring case and spaces), then a first name only one golfer has', () => {
    expect(suggestPlaces([{ id: 'g1', name: ' sam  BUNKER ' }], round)).toEqual({ g1: 'p2' });
    expect(suggestPlaces([{ id: 'g1', name: 'Sam' }], round)).toEqual({ g1: 'p2' });
  });
  it('never guesses between two golfers, and never gives one golfer to two guests', () => {
    expect(suggestPlaces([{ id: 'g1', name: 'Robin' }], round)).toEqual({});
    expect(suggestPlaces([{ id: 'g1', name: 'Sam Bunker' }, { id: 'g2', name: 'Sam B' }], round)).toEqual({ g1: 'p2' });
  });
});
