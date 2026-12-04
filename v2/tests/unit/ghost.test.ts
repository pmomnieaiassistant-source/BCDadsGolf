import { describe, expect, it } from 'vitest';
import { harbor, harborHoles } from '../../src/domain/fixtures/courses';
import { chooseGhost, eligiblePool, ghostLabel, GhostError, type PastRound } from '../../src/domain/ghost/ghost';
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
