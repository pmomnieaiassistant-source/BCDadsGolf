import { describe, expect, it } from 'vitest';
import { shownName, shownNames } from '../../src/domain/round/names';
import type { Round } from '../../src/domain/round/round';

// Made-up golfers only.
type P = Round['participants'][number];
const live = (id: string, name: string): P => ({ id, kind: 'member', name, memberId: 'm-' + id, index: 10, courseHandicap: 10, canScore: true }) as P;
const ghostP = (id: string, name: string): P => ({ id, kind: 'ghost', name, memberId: null, index: 10, courseHandicap: 10, canScore: false }) as P;
const src = (ownerName: string, playDate: string, sim?: { model: string; index: number; seed: string }) =>
  ({ roundId: 'r', ownerId: '', ownerName, playDate, indexAtPlay: 10, gross: {}, policy: 'specific', seed: 's', candidates: [], ...(sim ? { sim } : {}) }) as unknown as Round['ghosts'][string];

describe('shown names in a round', () => {
  it('a golfer playing their own ghost: the ghost reads "Ghost Ann", the golfer keeps their name', () => {
    const r = { participants: [live('a', 'Ann'), ghostP('g', 'Ann')], ghosts: { g: src('Ann', '2026-12-03') } };
    expect(shownNames(r)).toEqual({ a: 'Ann', g: 'Ghost Ann' });
  });

  it('two ghosts of the same golfer get the day each was played', () => {
    const r = { participants: [live('a', 'Ann'), ghostP('g1', 'Ann'), ghostP('g2', 'Ann')], ghosts: { g1: src('Ann', '2026-12-03'), g2: src('Ann', '2026-11-20') } };
    expect(shownNames(r)).toEqual({ a: 'Ann', g1: 'Ghost Ann (Dec 3)', g2: 'Ghost Ann (Nov 20)' });
  });

  it('two ghosts from the same day are numbered', () => {
    const r = { participants: [ghostP('g1', 'Ann'), ghostP('g2', 'Ann')], ghosts: { g1: src('Ann', '2026-12-03'), g2: src('Ann', '2026-12-03') } };
    expect(shownNames(r)).toEqual({ g1: 'Ghost Ann (Dec 3)', g2: 'Ghost Ann (Dec 3) 2' });
  });

  it('a simulated golfer, and two of them told apart by the index they play to', () => {
    const one = { participants: [live('a', 'Ann'), ghostP('s', 'Simulated')], ghosts: { s: src('Simulated', '2026-12-03', { model: 'm', index: 12.4, seed: 'x' }) } };
    expect(shownNames(one)).toEqual({ a: 'Ann', s: 'Simulated golfer' });
    const two = { participants: [ghostP('s1', 'Simulated'), ghostP('s2', 'Simulated')], ghosts: { s1: src('Simulated', '2026-12-03', { model: 'm', index: 12.4, seed: 'x' }), s2: src('Simulated', '2026-12-03', { model: 'm', index: -1.5, seed: 'y' }) } };
    expect(shownNames(two)).toEqual({ s1: 'Simulated golfer (12.4)', s2: 'Simulated golfer (+1.5)' });
  });

  it('a ghost with no details on this phone still reads as a ghost; live golfers are never changed', () => {
    const r = { participants: [live('a', 'Ann'), live('b', 'Ann'), ghostP('g', 'Bea')] };
    expect(shownNames(r)).toEqual({ a: 'Ann', b: 'Ann', g: 'Ghost Bea' });
    expect(shownName(r, 'nobody')).toBe('?');
  });
});
