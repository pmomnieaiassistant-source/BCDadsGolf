// Scheduled rounds from tournaments and together-challenges (made-up golfers).
import { describe, expect, it } from 'vitest';
import { bySoonest, challengePlans, tourPlans } from '../../src/domain/competition/planned';
import type { Tournament } from '../../src/domain/competition/tournament';
import type { Terms } from '../../src/domain/competition/challenge';

const nm = (id: string) => ({ me: 'Alex Lab', b1: 'Ben Pine', b2: 'Cass Oak', a2: 'Dee Elm', b3: 'Eli Ash' }[id] ?? '?');
const t: Tournament = {
  id: 't1', name: 'Sample Cup', organizer: 'me', startDate: '2026-06-06', endDate: '2026-06-07', seen: [], history: [],
  teams: [{ name: 'Reds', captain: 'me', players: ['me', 'a2', 'guest-abcd1234'] }, { name: 'Blues', captain: 'b1', players: ['b1', 'b2', 'b3'] }],
  guests: [{ id: 'guest-abcd1234', name: 'Gus Visitor' }],
  sessions: [
    { id: 's1', name: 'Saturday four-ball', date: '2026-06-06', format: 'fourball', holes: 'all', points: 1, matches: [
      { id: 'm1', sides: [['me', 'guest-abcd1234'], ['b1', 'b2']], result: null },
      { id: 'm2', sides: [['a2', 'me'], ['b3', 'b1']], result: { winner: 0, label: '2 up', by: 'me', at: 'x' } }] },
    { id: 's2', name: 'Sunday foursomes', date: '2026-06-07', format: 'foursomes', holes: 'front', points: 1, matches: [{ id: 'm3', sides: [['b1', 'b2'], ['a2', 'me']], result: null, card: ['h', 0] }] },
    { id: 's3', name: 'Sunday singles', date: '2026-06-07', format: 'singles', holes: 'back', points: 1, allowancePct: 80, matches: [
      { id: 'm4', sides: [['a2'], ['b3']], result: null }, { id: 'm5', sides: [['me'], ['b3']], result: null, roundId: 'r1' }] },
  ],
};

describe('scheduled rounds', () => {
  it('tournament matches still to play, with the game that scores them', () => {
    const ps = tourPlans(t, 'me', nm);
    expect(ps.map((p) => p.key)).toEqual(['tour/t1/m1', 'tour/t1/m3']); // m2 has a result, m4 is not mine, m5 has a round
    const [fb, fs] = ps as [typeof ps[0], typeof ps[0]];
    expect(fb.detail).toBe('You & Gus Visitor v Ben Pine & Cass Oak · 18 holes · four-ball');
    expect(fb.golfers).toEqual([{ ref: 'me', kind: 'member', name: 'Alex Lab' }, { ref: 'guest-abcd1234', kind: 'guest', name: 'Gus Visitor' }, { ref: 'b1', kind: 'member', name: 'Ben Pine' }, { ref: 'b2', kind: 'member', name: 'Cass Oak' }]);
    expect(fb.game).toEqual({ formatId: 'fourball', allowancePct: 90, sides: [['me', 'guest-abcd1234'], ['b1', 'b2']] });
    expect(fs.game).toBeNull(); // one ball per pair: the match card
    expect(fs.detail).toBe('Dee Elm & You v Ben Pine & Cass Oak · front nine · foursomes, on the match card, 2 played');
    expect(fs.golfers[0]!.ref).toBe('me');
  });
  it('a singles session keeps its own allowance', () => {
    const ps = tourPlans(t, 'a2', nm);
    expect(ps.find((p) => p.key === 'tour/t1/m4')!.game).toEqual({ formatId: 'match', allowancePct: 80, sides: [['a2'], ['b3']] });
  });
  it('together-challenges with no round named; a fixed course is kept', () => {
    const terms = (o: Partial<Terms>): Terms => ({ version: 1, author: 'b1', holes: 'front', course: { kind: 'same', layoutId: 'L1' }, teePolicy: 'same', allowancePct: 90, timing: 'same_time', firstPoster: 'first_declared', tie: 'halved', spectators: 'scores', reuseRound: false, deadline: '2026-06-20T00:00:00Z', ...o });
    const base = { proposer: 'b1', opponent: 'me', status: 'accepted' as const, acceptedVersion: 1, declared: [] as string[] };
    const ps = challengePlans([
      { ...base, id: 'c1', versions: [terms({})] },
      { ...base, id: 'c2', versions: [terms({ timing: 'async', firstPoster: 'proposer' })] }, // different days
      { ...base, id: 'c3', versions: [terms({})], declared: ['b1'] }, // a round already named
      { ...base, id: 'c4', versions: [terms({})], status: 'offered' as const, acceptedVersion: null },
    ], 'me', nm);
    expect(ps).toHaveLength(1);
    expect(ps[0]).toMatchObject({ key: 'challenge/c1', scope: 'front', layoutId: 'L1', date: '2026-06-20', detail: 'You v Ben Pine · front nine · match play, 90% handicaps', game: { formatId: 'match', allowancePct: 90, sides: [['b1'], ['me']] } });
    expect([...ps, ...tourPlans(t, 'me', nm)].sort(bySoonest).map((p) => p.key)).toEqual(['tour/t1/m1', 'tour/t1/m3', 'challenge/c1']);
  });
});
