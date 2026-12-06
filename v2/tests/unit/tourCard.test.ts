// The match card kept in a tournament: who won each hole, in order; the result follows the match engine. Hand-worked.
import { describe, expect, it } from 'vitest';
import * as T from '../../src/domain/competition/tournament';

const ORG = 'org', A1 = 'a1', A2 = 'a2', B1 = 'b1', B2 = 'b2', OUT = 'stranger';
const tour = (holes: T.Session['holes'] = 'all'): T.Tournament => ({
  id: 't', name: 'Sample Cup', organizer: ORG, startDate: '2026-06-01', endDate: '2026-06-02',
  teams: [{ name: 'Reds', captain: A1, players: [A1, A2] }, { name: 'Blues', captain: B1, players: [B1, B2] }],
  sessions: [{ id: 's', name: 'Saturday foursomes', date: '2026-06-01', format: 'foursomes', holes, points: 1, matches: [{ id: 'm', sides: [[A1, A2], [B1, B2]], result: null }] }],
  seen: [], history: [],
});
let n = 0;
const mark = (t: T.Tournament, hole: number, won: T.CardHole | null, by = A1) => T.cardHole(t, by, { requestId: `r${n++}`, matchId: 'm', hole, won, at: '2026-06-01T10:00:00Z' });
const m = (t: T.Tournament) => t.sessions[0]!.matches[0]!;

describe('the match card', () => {
  it('Reds win 1 and 2, then halves: 2 up with 2 to play is dormie; a half on 17 decides it, 2 & 1', () => {
    let t = tour();
    t = mark(t, 1, 0); t = mark(t, 2, 0);
    for (let h = 3; h <= 16; h++) t = mark(t, h, 'h');
    expect(m(t).result).toBeNull(); // 2 up with 2 to play: dormie, not decided
    t = mark(t, 17, 'h');
    expect(m(t).result).toMatchObject({ winner: 0, label: '2 & 1', by: 'card' });
    expect(() => mark(t, 18, 'h')).toThrow('already has a result');
  });
  it('a hole cannot be skipped; only the last can be cleared; a change keeps the order', () => {
    let t = mark(tour(), 1, 1);
    expect(() => mark(t, 3, 0)).toThrow('Mark hole 2 first');
    t = mark(t, 2, 'h');
    expect(() => mark(t, 1, null)).toThrow('Only the last hole');
    t = mark(t, 1, 0); // hole 1 was Blues', now Reds'
    expect(m(t).card).toEqual([0, 'h']);
    t = mark(t, 2, null);
    expect(m(t).card).toEqual([0]);
  });
  it('the back nine is numbered 10 to 18, and Blues 5 & 4 ends it on the 14th', () => {
    let t = tour('back');
    for (let h = 1; h <= 5; h++) t = mark(t, h, 1, B2);
    expect(m(t).result).toMatchObject({ winner: 1, label: '5 & 4' });
    expect(t.history.some((x) => x.what.includes('hole 14 to Blues'))).toBe(true);
  });
  it('only the golfers, a captain or the organiser; and not while a round is linked', () => {
    expect(() => mark(tour(), 1, 0, OUT)).toThrow('Only the golfers');
    const linked = { ...tour(), sessions: tour().sessions.map((s) => ({ ...s, format: 'singles' as const, matches: s.matches.map((x) => ({ ...x, roundId: 'r1' })) })) };
    expect(() => mark(linked, 1, 0)).toThrow('scored from a round');
  });
  it('a request sent twice counts once', () => {
    const t = tour();
    const once = T.cardHole(t, A1, { requestId: 'same', matchId: 'm', hole: 1, won: 0, at: 'x' });
    expect(T.cardHole(once, A1, { requestId: 'same', matchId: 'm', hole: 2, won: 0, at: 'x' })).toBe(once);
  });
});
