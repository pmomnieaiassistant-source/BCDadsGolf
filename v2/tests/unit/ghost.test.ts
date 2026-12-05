import { describe, expect, it } from 'vitest';
import { harbor, harborHoles } from '../../src/domain/fixtures/courses';
import { candidates, checkGhostStrokes, chooseGhost, describeDraw, drawWeights, eligiblePool, ghostLabel, GhostError, pickWeighted, policyFor, type PastRound } from '../../src/domain/ghost/ghost';
import { applyCommand } from '../../src/data/local';
import { gameResult, grossFor, participantSummary, startRound } from '../../src/domain/round/round';
import { catalog } from '../../src/domain/games/registry';

const T = '2027-05-01T12:00:00Z';
const card = (f: (par: number, i: number) => number | null) => Object.fromEntries(harborHoles.map((h, i) => [h.id, f(h.par, i)]));
const past = (id: string, over: Partial<PastRound> = {}): PastRound => ({
  id, ownerId: 'kev', ownerName: 'Kev', playDate: '2025-07-17', layoutId: 'harbor', tee: harbor.tee, holes: harborHoles,
  indexAtPlay: 9.8, gross: card((p) => p), statsCoverage: 0.2, source: 'app', shareable: true, ...over,
});
const ids = harborHoles.map((h) => h.id);

describe('ghost pool and draw', () => {
  const rounds = [
    past('a', { playDate: '2025-07-17' }),
    past('b', { playDate: '2025-08-02', statsCoverage: 0.9 }),
    past('c', { playDate: '2025-09-10', layoutId: 'pine' }),
    past('d', { playDate: '2025-09-12', source: 'total_only', gross: {} }),
    past('e', { playDate: '2025-09-20', gross: card((p, i) => (i === 4 ? null : p)) }),
    past('f', { playDate: '2025-09-21', shareable: false }),
  ];
  it('explains every exclusion', () => {
    const { eligible, excluded } = eligiblePool(rounds, { requester: 'me', owner: 'kev', layoutId: 'harbor', holeIds: ids });
    expect(eligible.map((r) => r.id).sort()).toEqual(['a', 'b']);
    expect(Object.fromEntries(excluded.map((x) => [x.id, x.reason]))).toEqual({
      c: 'Played on a different course or tees.', d: 'Only a total was recorded, not each hole.', e: 'Some of these holes have no score.', f: 'Not shared by its owner.',
    });
    // a front-nine round only needs the front nine scored
    expect(eligiblePool(rounds, { requester: 'me', owner: 'kev', layoutId: 'harbor', holeIds: ids.slice(0, 4) }).eligible.map((r) => r.id)).toContain('e');
  });
  it('the same seed always picks the same round (no reroll); best-recorded uses stats, not scores', () => {
    const pool = eligiblePool(rounds, { requester: 'kev', owner: 'kev', layoutId: 'harbor', holeIds: ids }).eligible;
    const one = chooseGhost(pool, { kind: 'random_recent', n: 5 }, 'seed-42', harborHoles);
    expect(chooseGhost(pool, { kind: 'random_recent', n: 5 }, 'seed-42', harborHoles).roundId).toBe(one.roundId);
    expect(one.candidates.sort()).toEqual(['a', 'b', 'f']); // his own unshared round counts for him; e has a hole missing
    expect(chooseGhost(pool, { kind: 'random_best_recorded', n: 1 }, 'x', harborHoles).roundId).toBe('b');
    expect(Object.isFrozen(one) && Object.isFrozen(one.gross)).toBe(true);
    expect(() => chooseGhost(pool, { kind: 'specific', roundId: 'c' }, 'x', harborHoles)).toThrow(GhostError);
    expect(ghostLabel(one.roundId === 'a' ? one : { ownerName: 'Kev', playDate: '2025-07-17' })).toBe('Kev · Jul 17, 2025');
  });
});

describe('a round with a ghost', () => {
  const ghost = chooseGhost([past('a', { gross: card((p, i) => (i === 0 ? p - 1 : p + 1)) })], { kind: 'specific', roundId: 'a' }, 's', harborHoles);
  const r0 = () => startRound({
    id: 'r', createdBy: 'me', createdAt: T, playDate: '2027-05-01', timeZone: 'UTC', layout: harbor, scope: 'all',
    players: [{ id: 'p1', kind: 'member', name: 'Me', memberId: 'me', index: 9.8 }, { id: 'g', kind: 'ghost', name: 'Kev', index: 9.8, ghost }],
    games: [{ id: 'm', formatId: 'match', playerIds: ['p1', 'g'] }],
  });
  it('keeps the historical handicap, is read-only, and shows each hole only after I score it', () => {
    let r = r0();
    expect(r.participants[1]).toMatchObject({ kind: 'ghost', canScore: false, index: 9.8 });
    expect(grossFor(r).g!['harbor-h1']).toBeNull();
    expect(() => applyCommand(r, 'me', { type: 'score', requestId: 'x', participantId: 'g', holeId: 'harbor-h1', patch: { gross: 3 }, at: T })).toThrow('cannot change');
    r = applyCommand(r, 'me', { type: 'score', requestId: 's1', participantId: 'p1', holeId: 'harbor-h1', patch: { gross: 4 }, at: T });
    expect(grossFor(r).g!['harbor-h1']).toBe(3);
    expect(grossFor(r).g!['harbor-h2']).toBeNull();
    expect(participantSummary(r, 'g')).toMatchObject({ played: 1, gross: 3 });
    expect(gameResult(r, r.games[0]!).headline).toBe('Kev 1 up through 1');
    expect(ghost.gross['harbor-h1']).toBe(3); // the source never changes
  });
  it('refuses a ghost with today’s handicap, a partial card, or no live golfer; Wolf is not offered', () => {
    const base = { id: 'r', createdBy: 'me', createdAt: T, playDate: '2027-05-01', timeZone: 'UTC', layout: harbor, scope: 'all' as const };
    expect(() => startRound({ ...base, players: [{ id: 'p1', kind: 'member', name: 'Me', memberId: 'me', index: 9 }, { id: 'g', kind: 'ghost', name: 'Kev', index: 5.0, ghost }] })).toThrow('handicap it had on the day');
    expect(() => startRound({ ...base, players: [{ id: 'g', kind: 'ghost', name: 'Kev', index: 9.8, ghost }] })).toThrow('someone to play against');
    expect(() => startRound({ ...base, players: [{ id: 'p1', kind: 'member', name: 'Me', memberId: 'me', index: 9 }, { id: 'g', kind: 'ghost', name: 'Kev', index: 9.8 }] })).toThrow('Choose which past round');
    const r = r0();
    const list = catalog({ holes: r.holes, players: [{ id: 'a', name: 'A', kind: 'member', courseHandicap: 1 }, { id: 'b', name: 'B', kind: 'member', courseHandicap: 1 }, { id: 'g', name: 'G', kind: 'ghost', courseHandicap: 1 }], mode: { asynchronous: false, crossCourse: false } });
    expect(list.find((x) => x.format.id === 'wolf')!.reasons[0]).toContain('ghost');
  });
});

describe('more ways to choose a ghost (Phase 2)', () => {
  // Six rounds on the same card, oldest first; each is par everywhere plus `extra` strokes on the first hole.
  const plus = (extra: number) => card((p, i) => (i === 0 ? p + extra : p));
  const six = [
    past('r1', { playDate: '2026-04-01', gross: plus(0) }), // the best total, but too old for "the last 4"
    past('r2', { playDate: '2026-05-01', gross: plus(5) }),
    past('r3', { playDate: '2026-06-01', gross: plus(2) }),
    past('r4', { playDate: '2026-07-01', gross: plus(1) }),
    past('r5', { playDate: '2026-08-01', gross: plus(7) }),
    past('r6', { playDate: '2026-09-01', gross: plus(3) }),
  ];
  it('best recent: the n lowest totals for these holes among the most recent rounds', () => {
    // last 4 = r6 (+3), r5 (+7), r4 (+1), r3 (+2); best two = r4 then r3
    expect(candidates(six, { kind: 'random_best_scores', n: 2, of: 4 }, ids).map((r) => r.id)).toEqual(['r4', 'r3']);
    // over the whole set the oldest round is the best
    expect(candidates(six, { kind: 'random_best_scores', n: 1, of: 20 }, ids).map((r) => r.id)).toEqual(['r1']);
    // only the holes being played count: on hole 2 to 18 they are all level, so the most recent come first
    expect(candidates(six, { kind: 'random_best_scores', n: 2, of: 20 }, ids.slice(1)).map((r) => r.id)).toEqual(['r6', 'r5']);
    const g = chooseGhost(six, { kind: 'random_best_scores', n: 2, of: 4 }, 'seed', harborHoles);
    expect(['r4', 'r3']).toContain(g.roundId);
    expect(g.candidates).toEqual(['r4', 'r3']);
  });
  it('detail counts more: weight 1 + 3 x coverage, drawn with one seeded number', () => {
    const three = [past('x', { playDate: '2026-09-03', statsCoverage: 0 }), past('y', { playDate: '2026-09-02', statsCoverage: 0.5 }), past('z', { playDate: '2026-09-01', statsCoverage: 1 })];
    const c = candidates(three, { kind: 'weighted_recent', n: 3 });
    expect(c.map((r) => r.id)).toEqual(['x', 'y', 'z']);
    // weights 1, 2.5, 4 out of 7.5
    const w = drawWeights(c, { kind: 'weighted_recent', n: 3 });
    expect(w.map((x) => Math.round(x * 7.5 * 1000) / 1000)).toEqual([1, 2.5, 4]);
    expect([0, 0.13, 0.14, 0.46, 0.47, 0.99].map((u) => pickWeighted(w, u))).toEqual([0, 0, 1, 1, 2, 2]);
    // every other policy is an even draw
    expect(drawWeights(c, { kind: 'random_recent', n: 3 })).toEqual([1 / 3, 1 / 3, 1 / 3]);
    // the same seed still gives the same round
    const a = chooseGhost(three, { kind: 'weighted_recent', n: 3 }, 'k', harborHoles);
    expect(chooseGhost(three, { kind: 'weighted_recent', n: 3 }, 'k', harborHoles).roundId).toBe(a.roundId);
  });
  it('a pool size is kept between 1 and 50', () => {
    expect(candidates(six, { kind: 'random_recent', n: 0 }).length).toBe(1);
    expect(candidates(six, { kind: 'random_recent', n: 500 }).length).toBe(6);
    expect(policyFor('random_best_scores', 5)).toEqual({ kind: 'random_best_scores', n: 5, of: 20 });
    expect(policyFor('specific', 5, 'r2')).toEqual({ kind: 'specific', roundId: 'r2' });
  });
  it('says what the draw is made from before it is made', () => {
    expect(describeDraw({ kind: 'random_best_scores', n: 3, of: 20 }, 3)).toBe('One of the 3 best totals for these holes from the last 20 rounds, drawn once.');
    expect(describeDraw({ kind: 'random_recent', n: 5 }, 1)).toBe('The most recent round, drawn once.');
    expect(describeDraw({ kind: 'weighted_recent', n: 5 }, 0)).toBe('No round fits.');
  });
  it('extra strokes for the ghost go on its course handicap, frozen at tee off', () => {
    expect(checkGhostStrokes('')).toBe(0);
    expect(checkGhostStrokes('-4')).toBe(-4);
    expect(() => checkGhostStrokes(19)).toThrow(GhostError);
    expect(() => checkGhostStrokes(2.5)).toThrow('whole number');
    const g = chooseGhost(six, { kind: 'specific', roundId: 'r4' }, 's', harborHoles, 3);
    expect(g.strokes).toBe(3);
    expect(chooseGhost(six, { kind: 'specific', roundId: 'r4' }, 's', harborHoles).strokes).toBeUndefined();
    const base = { id: 'r', createdBy: 'me', createdAt: T, playDate: '2027-05-01', timeZone: 'UTC', layout: harbor, scope: 'all' as const };
    const players = (ghost: typeof g) => [{ id: 'p1', kind: 'member' as const, name: 'Me', memberId: 'me', index: 9.8 }, { id: 'g', kind: 'ghost' as const, name: 'Kev', index: 9.8, ghost }];
    // index 9.8 on Blue 71.2 / 130, par 72: 9.8 x 130 / 113 + (71.2 - 72) = 10.47 -> 10
    const r = startRound({ ...base, players: players(g) });
    expect(r.participants.map((p) => p.courseHandicap)).toEqual([10, 13]);
    const fewer = startRound({ ...base, players: players(chooseGhost(six, { kind: 'specific', roundId: 'r4' }, 's', harborHoles, -12)) });
    expect(fewer.participants[1]!.courseHandicap).toBe(-2);
  });
});
