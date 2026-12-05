// Scorecard scan rules, worked by hand: own clear empty holes are saved, everything else is confirmed or skipped.
import { describe, expect, it } from 'vitest';
import type { Round } from '../../src/domain/round/round';
import { planScan, readText, scanSummary, type ScanResult } from '../../src/domain/scan/scan';

const round = (over: Partial<Round> = {}): Round => ({
  id: 'r', createdBy: 'me', status: 'in_progress',
  holes: [1, 2, 3, 4].map((n) => ({ id: `h${n}`, number: n, par: 4, si: n })),
  participants: [
    { id: 'a', kind: 'member', name: 'Alex', memberId: 'me', canScore: true },
    { id: 'k', kind: 'member', name: 'Kev', memberId: 'kev', canScore: true },
    { id: 'g', kind: 'guest', name: 'Gus', memberId: null, canScore: true },
    { id: 'z', kind: 'ghost', name: 'Ghost', memberId: null, canScore: false },
  ],
  scores: { a: { h2: { gross: 5 }, h3: { gross: 4 } }, k: {}, g: {}, z: {} },
  ...over,
} as unknown as Round);
const res = (reads: ScanResult['reads']): ScanResult => ({ reads, unmatched: [], unreadable: 0, dropped: 0 });
const r = (pid: string, hole: number, gross: number, sure = true) => ({ pid, holeId: `h${hole}`, hole, gross, sure });

describe('planScan', () => {
  it('the scorer: own clear empty holes save, others and doubts wait for a look, matches are left alone', () => {
    const p = planScan(round(), 'me', res([r('g', 1, 6), r('a', 1, 4), r('a', 2, 6), r('a', 3, 4), r('a', 4, 7, false), r('k', 1, 5), r('z', 1, 3)]));
    expect(p.auto.map((x) => [x.pid, x.hole, x.gross])).toEqual([['a', 1, 4]]);
    expect(p.review.map((x) => [x.pid, x.hole, x.gross, x.why, x.preselect])).toEqual([
      ['a', 2, 6, 'replaces', false], ['a', 4, 7, 'unsure', false], ['k', 1, 5, 'other', true], ['g', 1, 6, 'other', true],
    ]);
    expect([p.same, p.blocked]).toEqual([1, 1]); // hole 3 already 4; the ghost is never written
    expect(p.review[0]!.was).toBe(5);
  });

  it('a player who is not the scorer gets only their own card', () => {
    const p = planScan(round(), 'kev', res([r('k', 1, 5), r('a', 1, 4), r('g', 1, 6)]));
    expect(p.auto.map((x) => x.pid)).toEqual(['k']);
    expect([p.review.length, p.blocked]).toEqual([0, 2]);
  });

  it('a round that is not in progress takes nothing; unknown players and holes are skipped', () => {
    expect(planScan(round({ status: 'finished' }), 'me', res([r('a', 1, 4)]))).toEqual({ auto: [], review: [], same: 0, blocked: 1 });
    expect(planScan(round(), 'me', res([r('nobody', 1, 4), r('a', 9, 4)])).blocked).toBe(2);
  });

  it('plain words', () => {
    const p = planScan(round(), 'me', res([r('a', 1, 4), r('a', 2, 6), r('a', 4, 7, false)]));
    expect(p.review.map(readText)).toEqual(['Hole 2: 6, replaces 5', 'Hole 4: 7, hard to read']);
    expect(scanSummary(p, { ...res([]), unreadable: 2 })).toEqual(['Saved 1 hole of your card.', '2 scores need a look before saving.', '2 boxes were blank or could not be read.']);
    expect(scanSummary(planScan(round(), 'me', res([])), res([]))).toEqual(['No scores could be read from that photo. Try again with the whole card in view and good light.']);
  });
});
