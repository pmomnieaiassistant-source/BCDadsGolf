// Team games and hole choices (Phase 2), worked by hand on the Harbor Links card (fixtures/courses.ts).
// Harbor stroke index by hole: 7 3 15 11 1 9 17 5 13 | 8 18 2 12 6 4 16 10 14.
import { describe, expect, it } from 'vitest';
import { harborHoles } from '../../src/domain/fixtures/courses';
import { catalog, NEW_GAMES } from '../../src/domain/games/registry';
import { nextHoleIndex, scopeOptions } from '../../src/domain/games/scope';
import { fourball, rotations, sixes } from '../../src/domain/games/teamFormats';
import type { GameContext, GameEvent, GamePlayer } from '../../src/domain/games/types';

const P = (id: string, ch: number | null = 0): GamePlayer => ({ id, name: id.toUpperCase(), kind: 'member', courseHandicap: ch });
const ctx = (players: GamePlayer[], holes = harborHoles): GameContext => ({ holes, players, mode: { asynchronous: false, crossCourse: false } });
const card = (f: (par: number, i: number) => number | null) => Object.fromEntries(harborHoles.map((h, i) => [h.id, f(h.par, i)]));
const pars = () => card((p) => p);
const pickup = (player: string, holeId: string): GameEvent => ({ type: 'pickup', player, holeId, at: 't', by: 'x' });

describe('four-ball (better ball)', () => {
  it('net at 90%: strokes from the lowest of the four; the better net ball of each pair counts', () => {
    // course handicaps 0, 10, 2, 4 -> at 90%: 0, 9, 2 (1.8), 4 (3.6). B gets a stroke on SI 1-9, D on SI 1-4, C on SI 1-2.
    const c = ctx([P('a', 0), P('b', 10), P('c', 2), P('d', 4)]);
    const s = fourball.validateSettings({ teams: [['a', 'b'], ['c', 'd']] }, c);
    expect(s.allowancePct).toBe(90);
    // Everyone makes par. SI 1-4: both pairs net 3, halved. SI 5-9 (holes 1, 6, 8, 10, 14): A & B net 3 v 4, won.
    // Holes 1 (won, 1 up), 6 (2 up), 8 (3 up), 10 (4 up), 14 (5 up with 4 to play): 5 & 4.
    const r = fourball.compute({ ctx: c, settings: s, gross: { a: pars(), b: pars(), c: pars(), d: pars() }, events: [] });
    expect([r.status, r.headline]).toEqual(['complete', 'A & B win 5 & 4']);
    expect(r.points).toEqual({ a: 1, b: 1, c: 0, d: 0 });
    // without handicaps, all pars is a halved match
    const g = fourball.compute({ ctx: c, settings: fourball.validateSettings({ net: false, teams: [['a', 'b'], ['c', 'd']] }, c), gross: { a: pars(), b: pars(), c: pars(), d: pars() }, events: [] });
    expect(g.headline).toBe('Match halved');
  });
  it('a golfer who picked up does not count; a pair that both picked up loses the hole; a missing score waits', () => {
    const c = ctx([P('a'), P('b'), P('c'), P('d')]);
    const s = fourball.validateSettings({ net: false }, c); // default pairs: a & b v c & d
    const h1 = harborHoles[0]!.id;
    const birdie = fourball.compute({ ctx: c, settings: s, gross: { a: card((p, i) => (i === 0 ? null : p)), b: card((p, i) => (i === 0 ? p - 1 : p)), c: pars(), d: pars() }, events: [pickup('a', h1)] });
    expect(birdie.headline).toBe('A & B win 1 up');
    const both = fourball.compute({ ctx: c, settings: s, gross: { a: card((p, i) => (i === 0 ? null : p)), b: card((p, i) => (i === 0 ? null : p)), c: card((p, i) => (i === 0 ? p + 1 : p)), d: pars() }, events: [pickup('a', h1), pickup('b', h1)] });
    expect(both.headline).toBe('C & D win 1 up');
    const waiting = fourball.compute({ ctx: c, settings: s, gross: { a: card((p, i) => (i === 0 ? null : p)), b: pars(), c: pars(), d: pars() }, events: [] });
    expect([waiting.status, waiting.headline]).toEqual(['not_started', 'Not started']);
  });
  it('refuses teams that are not two pairs of the four golfers', () => {
    const c = ctx([P('a'), P('b'), P('c'), P('d')]);
    expect(() => fourball.validateSettings({ teams: [['a', 'b'], ['a', 'd']] }, c)).toThrow('exactly one team');
    expect(() => fourball.validateSettings({ teams: [['a', 'b', 'c'], ['d']] }, c)).toThrow('two teams of two');
  });
});

describe('Sixes (rotating partners)', () => {
  it('three six-hole better-ball matches with new partners, a point to each winner', () => {
    expect(rotations(['a', 'b', 'c', 'd'])).toEqual([[['a', 'b'], ['c', 'd']], [['a', 'c'], ['b', 'd']], [['a', 'd'], ['b', 'c']]]);
    const c = ctx([P('a'), P('b'), P('c'), P('d')]);
    const s = sixes.validateSettings({ net: false }, c);
    // A birdies hole 1 (A & B win the first six 1 up) and hole 13 (A & D win the third six 1 up); the second six is halved.
    const r = sixes.compute({ ctx: c, settings: s, gross: { a: card((p, i) => (i === 0 || i === 12 ? p - 1 : p)), b: pars(), c: pars(), d: pars() }, events: [] });
    expect(r.status).toBe('complete');
    expect(r.points).toEqual({ a: 2, b: 1, c: 0, d: 1 });
    expect((r.detail as { parts: string[] }).parts).toEqual(['Six 1: A & B 1 up', 'Six 2: halved', 'Six 3: A & D 1 up']);
    const nine = catalog(ctx([P('a'), P('b'), P('c'), P('d')], harborHoles.slice(0, 9))).find((x) => x.format.id === 'sixes')!;
    expect(nine.reasons[0]).toContain('Needs all 18 holes');
  });
});

describe('new games start switched off', () => {
  it('the picker says why, and the rest are unaffected', () => {
    const list = catalog(ctx([P('a'), P('b'), P('c'), P('d')]), NEW_GAMES);
    expect(list.find((x) => x.format.id === 'fourball')!.reasons).toEqual(['Not switched on yet.']);
    expect(list.find((x) => x.format.id === 'vegas')!.reasons).toEqual([]);
  });
});

describe('which holes a game covers', () => {
  const keys = (next: number, holes = harborHoles) => scopeOptions(holes, next).map((o) => `${o.key}:${o.label}:${o.holeIds.length}`);
  it('before the round, at the turn, near the end and on a nine', () => {
    expect(keys(0)).toEqual(['all:All 18:18', 'front:Front 9:9', 'back:Back 9:9', 'next3:Next 3 (1 to 3):3']);
    expect(keys(9)).toEqual(['all:All 18:18', 'back:Back 9:9', 'next3:Next 3 (10 to 12):3']);
    expect(keys(15)).toEqual(['all:All 18:18', 'back:Back 9:9', 'rest:The last 3:3']);
    expect(keys(4, harborHoles.slice(0, 9))).toEqual(['all:All 9:9', 'rest:The last 5:5', 'next3:Next 3 (5 to 7):3']);
    expect(scopeOptions(harborHoles, 9).find((o) => o.key === 'next3')!.holeIds).toEqual(['harbor-h10', 'harbor-h11', 'harbor-h12']);
  });
  it('the next hole is the first one any live golfer has not scored', () => {
    const g = { a: card((p, i) => (i < 4 ? p : null)), b: card((p, i) => (i < 3 ? p : null)) };
    expect(nextHoleIndex(harborHoles, g, ['a', 'b'])).toBe(3);
    expect(nextHoleIndex(harborHoles, { a: pars() }, ['a'])).toBe(18);
  });
});
