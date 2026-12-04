import { describe, expect, it } from 'vitest';
import { hungarian, pairLayouts } from '../../src/domain/competition/pairing';
import { planMatch, scoreMatch } from '../../src/domain/competition/crossCourse';
import { BYE, bracket, champion, recordGame, roundRobin, scheduleBalance, standings } from '../../src/domain/competition/schedule';
import { CommandError, commitChaseHole, newSession, sealFirstCard, viewFor } from '../../src/domain/competition/sealed';
import { harbor, meadow, pine } from '../../src/domain/fixtures/courses';
import { selectScope } from '../../src/domain/golf/layout';

const nine = (l: typeof harbor, scope: 'front' | 'back') => ({ ...l, holes: selectScope(l.holes, scope), tee: l.tee ? { ...l.tee } : null });

describe('hungarian assignment', () => {
  it('finds the true minimum on a small matrix', () => {
    const c = [[4n, 1n, 3n], [2n, 0n, 5n], [3n, 2n, 2n]];
    const a = hungarian(c);
    expect(a).toEqual([1, 0, 2]); // 1 + 2 + 2 = 5 is the minimum
  });
});

describe('cross-course pairing', () => {
  it('is a bijection, prefers same par, and needs no scores', () => {
    const r = pairLayouts(harbor, pine);
    expect(r.pairs).toHaveLength(18);
    expect(new Set(r.pairs.map((p) => p.b.id)).size).toBe(18);
    // Harbor has 4 par 3s, 10 par 4s, 4 par 5s; Pine has 4 par 3s, 11 par 4s, 3 par 5s -> at most 17 same-par pairs
    expect(r.samePar).toBe(17);
    expect(r.parMismatch).toBe(1);
    expect(r.warnings[0]).toContain('different par');
  });
  it('swapping sides gives the mirror image, not a different pairing', () => {
    const ab = pairLayouts(harbor, pine), ba = pairLayouts(pine, harbor);
    const m1 = new Set(ab.pairs.map((p) => `${p.a.id}~${p.b.id}`));
    const m2 = new Set(ba.pairs.map((p) => `${p.b.id}~${p.a.id}`));
    expect(m2).toEqual(m1);
    expect(ab.inputHash).toBe(ba.inputHash);
  });
  it('same layout pairs each hole with itself; nine-hole subsets pair within their nine', () => {
    expect(pairLayouts(harbor, harbor).pairs.every((p) => p.a.id === p.b.id)).toBe(true);
    const r = pairLayouts(nine(harbor, 'back'), meadow);
    expect(r.pairs).toHaveLength(9);
    expect(r.pairs.every((p) => p.a.number >= 10)).toBe(true);
    expect(() => pairLayouts(harbor, meadow)).toThrow('same number of holes');
  });
  it('is deterministic', () => {
    expect(JSON.stringify(pairLayouts(harbor, pine))).toBe(JSON.stringify(pairLayouts(harbor, pine)));
  });
});

describe('cross-course match', () => {
  it('compares net-to-par per pair with each side’s own strokes', () => {
    const plan = planMatch({ layout: nine(harbor, 'front'), index: 10, allowancePct: 100 }, { layout: meadow, index: 4, allowancePct: 100 });
    expect(plan.eligible).toBe(true);
    // Harbor front 9 on an 18 rating: 10 x 130/113 - 0.8 = 10.70 / 2 = 5.35 -> 5. Meadow: 2 x 118/113 - 0.9 = 1.19 -> 1
    expect([plan.handicapA, plan.handicapB]).toEqual([5, 1]);
    // Everyone makes par: A gets strokes on 5 holes, B on 1 -> A wins those 5 minus the one B's stroke halves... compute via engine
    const grossA = Object.fromEntries(plan.pairing.pairs.map((p) => [p.a.id, p.a.par]));
    const grossB = Object.fromEntries(plan.pairing.pairs.map((p) => [p.b.id, p.b.par]));
    const { rows, state } = scoreMatch(plan, grossA, grossB);
    for (const r of rows) expect(r.netToParA! + (plan.strokesA[r.a.id] ?? 0)).toBe(0);
    expect(state.played).toBeGreaterThan(0);
  });
  it('a side without a rating is not eligible for a net match (never guessed)', () => {
    const plan = planMatch({ layout: { ...meadow, tee: null }, index: 5, allowancePct: 100 }, { layout: nine(harbor, 'front'), index: 5, allowancePct: 100 });
    expect(plan.eligible).toBe(false);
    expect(plan.problems[0]).toContain('no rating');
  });
});

describe('sealed asynchronous match', () => {
  const SENTINEL = 97; // a score nobody would shoot: if it shows up in a view, something leaked
  const setup = () => {
    const plan = planMatch({ layout: nine(harbor, 'front'), index: 8, allowancePct: 100 }, { layout: meadow, index: 8, allowancePct: 100 });
    const m = newSession({ id: 'm1', members: { A: 'ann', B: 'bob' }, firstSide: 'B', plan });
    const card = Object.fromEntries(plan.pairing.pairs.map((p) => [p.b.id, SENTINEL]));
    return { plan, m: sealFirstCard(m, 'bob', card) };
  };
  it('nobody but the first golfer sees the sealed card before the chase', () => {
    const { m } = setup();
    for (const who of ['ann', 'stranger', null]) expect(JSON.stringify(viewFor(m, who))).not.toContain(String(SENTINEL));
    expect(viewFor(m, 'bob').cells.every((c) => c.kind === 'concealed' && c.own === SENTINEL)).toBe(true);
    expect(viewFor(m, 'ann').firstCardPosted).toBe(true);
  });
  it('one pair is revealed per commit, in order, and only after the chaser commits', () => {
    const { m } = setup();
    const first = viewFor(m, 'ann').nextHoleId!;
    expect(() => commitChaseHole(m, 'bob', { requestId: 'r0', expectedRevision: m.revision, holeId: first, gross: 4 })).toThrow(CommandError);
    const later = m.plan.pairing.pairs.map((p) => p.a.id).find((id) => id !== first)!;
    expect(() => commitChaseHole(m, 'ann', { requestId: 'r1', expectedRevision: m.revision, holeId: later, gross: 4 })).toThrow('in order');
    const m2 = commitChaseHole(m, 'ann', { requestId: 'r2', expectedRevision: m.revision, holeId: first, gross: 4 });
    const v = viewFor(m2, 'stranger');
    expect(v.cells.filter((c) => c.kind === 'released')).toHaveLength(1);
    expect(v.cells[0]).toMatchObject({ kind: 'released', aGross: 4, bGross: SENTINEL, winner: 'A' });
    // still nothing else leaks: the sentinel appears exactly once (the released pair)
    expect(JSON.stringify(v).split(String(SENTINEL)).length - 1).toBe(1);
  });
  it('retries are idempotent; stale revisions are refused; the match clinches and stops', () => {
    let { m } = setup();
    const id = viewFor(m, 'ann').nextHoleId!;
    const once = commitChaseHole(m, 'ann', { requestId: 'x', expectedRevision: m.revision, holeId: id, gross: 4 });
    expect(commitChaseHole(once, 'ann', { requestId: 'x', expectedRevision: m.revision, holeId: id, gross: 4 })).toBe(once);
    expect(() => commitChaseHole(once, 'ann', { requestId: 'y', expectedRevision: m.revision, holeId: viewFor(once, 'ann').nextHoleId!, gross: 4 })).toThrow('another device');
    m = once;
    let n = 0;
    while (m.status !== 'match_decided') {
      const next = viewFor(m, 'ann').nextHoleId!;
      m = commitChaseHole(m, 'ann', { requestId: `k${n++}`, expectedRevision: m.revision, holeId: next, gross: 3 });
    }
    // 97 every hole vs 3s: A wins every hole; 9 holes -> 5 & 4
    expect(m.result).toMatchObject({ winner: 'A', label: '5 & 4', played: 5 });
    expect(() => commitChaseHole(m, 'ann', { requestId: 'z', expectedRevision: m.revision, holeId: m.plan.pairing.pairs[8]!.a.id, gross: 3 })).toThrow('already decided');
    // the four unplayed sealed holes stay concealed for everyone but their owner
    expect(viewFor(m, 'stranger').cells.filter((c) => c.kind === 'concealed')).toHaveLength(4);
    expect(JSON.stringify(viewFor(m, 'ann')).split(String(SENTINEL)).length - 1).toBe(5);
  });
});

describe('season schedule, standings and playoffs', () => {
  it('round robin: everyone meets once per cycle; odd counts get byes, not wins', () => {
    const f = roundRobin(['p1', 'p2', 'p3', 'p4'], 3);
    const bal = scheduleBalance(f);
    expect(Object.values(bal.meetings)).toEqual([1, 1, 1, 1, 1, 1]);
    const odd = roundRobin(['p1', 'p2', 'p3', 'p4', 'p5'], 5);
    const ob = scheduleBalance(odd);
    expect(Object.values(ob.byes)).toEqual([1, 1, 1, 1, 1]);
    expect(Object.keys(ob.meetings)).toHaveLength(10);
    expect(odd.some((x) => x.a === BYE)).toBe(false);
  });
  it('ten weeks for four players repeats cycles with honest imbalance shown', () => {
    const bal = scheduleBalance(roundRobin(['p1', 'p2', 'p3', 'p4'], 10));
    expect(Object.values(bal.matches)).toEqual([10, 10, 10, 10]);
    const counts = Object.values(bal.meetings).sort();
    expect(counts.reduce((a, b) => a + b, 0)).toBe(20);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2); // 4 cycles of 3 weeks would be even; 10 weeks is not
  });
  it('standings: points, head-to-head, hole difference; unresolved ties stay tied', () => {
    const rows = standings(['a', 'b', 'c', 'd'], [
      { week: 1, a: 'a', b: 'b', outcome: 'A', holeDiff: 2 },
      { week: 1, a: 'c', b: 'd', outcome: 'halve', holeDiff: 0 },
      { week: 2, a: 'b', b: 'c', outcome: 'A', holeDiff: 1 },
    ], { win: 2, tie: 1, loss: 0 });
    expect(rows.map((r) => [r.player, r.points, r.rank])).toEqual([['a', 2, 1], ['b', 2, 2], ['d', 1, 3], ['c', 1, 4]]);
    // b beat... no: a beat b head to head, so a first. d (1 pt, 0 diff) above c (1 pt, -1 diff).
    const tie = standings(['x', 'y'], [], { win: 2, tie: 1, loss: 0 });
    expect(tie.map((r) => r.rank)).toEqual([1, 1]);
    expect(tie[0]!.tiedWith).toEqual(['y']);
  });
  it('bracket: 1v4, 2v3; a repeated game never advances twice; best of three', () => {
    let b = bracket(['s1', 's2', 's3', 's4']);
    expect(b[0]!.map((m) => [m.a, m.b])).toEqual([['s1', 's4'], ['s2', 's3']]);
    const seen = new Set<string>();
    b = recordGame(b, 'R1M1', 'A', 1, 'g1', seen);
    b = recordGame(b, 'R1M1', 'A', 1, 'g1', seen); // duplicate
    b = recordGame(b, 'R1M2', 'B', 1, 'g2', seen);
    expect(b[1]![0]).toMatchObject({ a: 's1', b: 's3', status: 'ready' });
    b = recordGame(b, 'R2M1', 'halve', 3, 'f1', seen);
    b = recordGame(b, 'R2M1', 'B', 3, 'f2', seen);
    expect(champion(b)).toBeNull();
    b = recordGame(b, 'R2M1', 'B', 3, 'f3', seen);
    expect(champion(b)).toBe('s3');
    const three = bracket(['s1', 's2', 's3']);
    expect(three[0]![0]).toMatchObject({ status: 'bye', winner: 's1' });
  });
});
