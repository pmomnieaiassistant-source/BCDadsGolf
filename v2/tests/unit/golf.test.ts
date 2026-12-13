// Golf core. Every expected number is worked by hand in the comment beside it.
import { describe, expect, it } from 'vitest';
import { allocateStrokes, courseHandicap, indexLabel, playingHandicap, relativeStrokes, roundHalfUp, ratingFor } from '../../src/domain/golf/handicap';
import { applyParChoices, selectScope, setupParChoices, eastwardTeeVariants, parTotal, validateHoles, validateTee } from '../../src/domain/golf/layout';
import { emptyScore, girOf, markOf, quickScores, summarize, validateScorePatch } from '../../src/domain/golf/scores';
import { dormie, progress } from '../../src/domain/golf/match';
import { harborBlue, harborHoles, meadowGreen, meadowHoles } from '../../src/domain/fixtures/courses';
import type { HoleScore } from '../../src/domain/golf/types';

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

describe('course handicap (same answers as V1)', () => {
  it('index x slope / 113 + (rating - par), .5 up', () => {
    // 14.2 x 130 / 113 = 16.336, + (71.2 - 72) = 15.536 -> 16
    expect(courseHandicap({ index: 14.2, tee: harborBlue, holesPlayed: 18 })).toBe(16);
    expect(courseHandicap({ index: 0, tee: harborBlue, holesPlayed: 18 })).toBe(-1); // -0.8 -> -1
    expect(courseHandicap({ index: -2, tee: harborBlue, holesPlayed: 18 })).toBe(-3); // -2.301 - 0.8 = -3.1 -> -3
    expect(courseHandicap({ index: 14.2, tee: harborBlue, holesPlayed: 9 })).toBe(8); // 15.536 / 2 = 7.768 -> 8
  });
  it('a genuine 9-hole rating uses half the index on the 9-hole figures and cannot rate 18', () => {
    // 7.1 x 118 / 113 = 7.414, - 0.9 = 6.514 -> 7
    expect(courseHandicap({ index: 14.2, tee: meadowGreen, holesPlayed: 9 })).toBe(7);
    expect(courseHandicap({ index: 14.2, tee: meadowGreen, holesPlayed: 18 })).toBeNull();
  });
  it('no index or no rating means no handicap; out-of-range index rejected', () => {
    expect(courseHandicap({ index: null, tee: harborBlue, holesPlayed: 18 })).toBeNull();
    expect(courseHandicap({ index: 10, tee: null, holesPlayed: 18 })).toBeNull();
    expect(courseHandicap({ index: 60, tee: harborBlue, holesPlayed: 18 })).toBeNull();
  });
  it('rounding and allowance', () => {
    expect([roundHalfUp(2.5), roundHalfUp(-2.5), roundHalfUp(-2.6)]).toEqual([3, -2, -3]);
    expect(playingHandicap(16, 80)).toBe(13); // 12.8 -> 13
    expect(playingHandicap(16, 0)).toBe(0);
    expect(playingHandicap(null, 100)).toBeNull();
    expect(indexLabel(-1.5)).toBe('+1.5');
  });
});

describe('stroke allocation over the selected holes', () => {
  it('hardest first, wraps after a full round, sums exactly', () => {
    const five = allocateStrokes(5, harborHoles);
    expect(harborHoles.filter((h) => five[h.id] === 1).map((h) => h.si).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    const twenty = allocateStrokes(20, harborHoles);
    expect(harborHoles.filter((h) => twenty[h.id] === 2).map((h) => h.si).sort((a, b) => a - b)).toEqual([1, 2]);
    expect(sum(twenty)).toBe(20);
    const forty = allocateStrokes(40, harborHoles); // 2 everywhere + 1 more on SI 1..4
    expect(sum(forty)).toBe(40);
    expect(harborHoles.filter((h) => forty[h.id] === 3).length).toBe(4);
  });
  it('a back nine ranks its own indexes (2,4,6 get the first three)', () => {
    const back = selectScope(harborHoles, 'back');
    const b3 = allocateStrokes(3, back);
    expect(back.filter((h) => b3[h.id]).map((h) => h.si).sort((a, b) => a - b)).toEqual([2, 4, 6]);
  });
  it('plus handicaps give strokes back on the easiest holes, with no negative zero', () => {
    const minus2 = allocateStrokes(-2, harborHoles);
    expect(harborHoles.filter((h) => minus2[h.id] === -1).map((h) => h.si).sort((a, b) => a - b)).toEqual([17, 18]);
    expect(sum(minus2)).toBe(-2);
    expect(Object.values(allocateStrokes(-2, harborHoles)).some((v) => Object.is(v, -0))).toBe(false);
    const minus20 = allocateStrokes(-20, harborHoles);
    expect(sum(minus20)).toBe(-20);
    expect(harborHoles.filter((h) => minus20[h.id] === -2).map((h) => h.si).sort((a, b) => a - b)).toEqual([17, 18]);
  });
  it('relative strokes from the lowest player; missing handicap counts as zero', () => {
    const r = relativeStrokes([{ id: 'a', playingHandicap: 4 }, { id: 'b', playingHandicap: 16 }, { id: 'c', playingHandicap: null }], harborHoles);
    expect(r.total).toEqual({ a: 4, b: 16, c: 0 });
    const plus = relativeStrokes([{ id: 'a', playingHandicap: -2 }, { id: 'b', playingHandicap: 3 }], harborHoles);
    expect(plus.total).toEqual({ a: 0, b: 5 });
  });
});

describe('layouts', () => {
  it('valid cards pass; bad cards explain themselves', () => {
    expect(validateHoles(harborHoles)).toEqual([]);
    expect(validateHoles(meadowHoles)).toEqual([]);
    expect(validateTee(harborBlue)).toEqual([]);
    const bad = harborHoles.map((h, i) => (i === 3 ? { ...h, si: 1 } : i === 4 ? { ...h, par: 7 } : h));
    const msgs = validateHoles(bad).map((p) => p.message).join(' | ');
    expect(msgs).toContain('ranking 1 appears twice');
    expect(msgs).toContain('par must be 3 to 6');
    expect(validateHoles(harborHoles.slice(0, 12))[0]!.message).toBe('A card needs 9 or 18 holes.');
    expect(validateTee({ ...harborBlue, slope: 170 })[0]!.field).toBe('tee.slope');
  });
  it('front and back nine only on an 18-hole card', () => {
    expect(selectScope(harborHoles, 'front').map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(selectScope(harborHoles, 'back')[0]!.number).toBe(10);
    expect(() => selectScope(meadowHoles, 'back')).toThrow();
  });
  it('Eastward Ho setup defaults to the longer 18th and rating; explicit par 4 wins', () => {
    // Synthetic 71/72 layout, not actual club rating numbers.
    const holes=harborHoles.map(h=>h.number===18?{...h,par:4,altPar:5}:h);
    const tee={...harborBlue,par:71,long:{par:72,rating:72.1,slope:132}};
    const layout={layoutId:'test-eastward',version:1,courseName:'Eastward Ho!',holes,tee};
    const key=holes[17]!.id;
    const defaults=setupParChoices(layout,holes,{});
    expect(defaults).toEqual({[key]:5});
    expect(eastwardTeeVariants(layout,holes)).toEqual([{label:'Par 72',holeId:key,par:5},{label:'Par 71',holeId:key,par:4}]);
    expect(eastwardTeeVariants(layout,selectScope(holes,'front'))).toEqual([]);
    const back=selectScope(holes,'back'),backPar=parTotal(back);
    expect(eastwardTeeVariants(layout,back)).toEqual([{label:`Par ${backPar+1}`,holeId:key,par:5},{label:`Par ${backPar}`,holeId:key,par:4}]);
    expect(eastwardTeeVariants({...layout,courseName:'Another club'},holes)).toEqual([]);
    expect(ratingFor({...tee,long:undefined},applyParChoices(holes,defaults).holes)?.par).toBe(71);
    const long=applyParChoices(holes,defaults);
    expect(long.unresolved).toEqual([]);
    expect(parTotal(long.holes)).toBe(72);
    expect(ratingFor(tee,long.holes)).toMatchObject(tee.long);
    const short=applyParChoices(holes,setupParChoices(layout,holes,{[key]:4}));
    expect(parTotal(short.holes)).toBe(71);
    expect(ratingFor(tee,short.holes)?.par).toBe(71);
    expect(setupParChoices(layout,selectScope(holes,'front'),{})).toEqual({});
    expect(setupParChoices({...layout,courseName:'Another club'},holes,{})).toEqual({});
    expect(holes[17]!.par).toBe(4);
  });
  it('two-way holes: a choice applies, no choice is unresolved, a wrong choice is refused', () => {
    const holes = harborHoles.map((h) => (h.number === 18 ? { ...h, par: 4, altPar: 5 } : h));
    expect(applyParChoices(holes, {}).unresolved).toEqual(['harbor-h18']);
    expect(applyParChoices(holes, { 'harbor-h18': 5 }).holes[17]!.par).toBe(5);
    expect(() => applyParChoices(holes, { 'harbor-h18': 6 })).toThrow('4/5');
  });
});

describe('scores', () => {
  const s = (holeId: string, gross: number | null, extra: Partial<HoleScore> = {}): HoleScore => ({ ...emptyScore(holeId), gross, ...extra });
  it('a tee shot in a bunker, out of bounds or a hazard is a missed fairway on a par 4 or 5, and nothing on a par 3', () => {
    const [p4, p5] = [harborHoles.find((h) => h.par === 4)!, harborHoles.find((h) => h.par === 5)!];
    const p3 = harborHoles.find((h) => h.par === 3)!;
    const sum = summarize([p4, p5, p3], {
      [p4.id]: s(p4.id, 5, { teeOutcome: 'ob' }), // OB, no direction: a chance, missed
      [p5.id]: s(p5.id, 5, { teeDirection: 'center', teeOutcome: 'bunker' }), // a fairway bunker: missed
      [p3.id]: s(p3.id, 4, { teeOutcome: 'water' }), // par 3: no fairway to hit
    });
    expect(sum.fairways).toEqual({ hit: 0, chances: 2 });
    expect(summarize([p4], { [p4.id]: s(p4.id, 4, { teeDirection: 'center', teeOutcome: 'fairway' }) }).fairways).toEqual({ hit: 1, chances: 1 });
    expect(validateScorePatch({ teeOutcome: 'water' }, p3)).toEqual({ teeOutcome: 'water' });
  });
  it('validates gross 1..99 and keeps blanks as null (never zero)', () => {
    const h = harborHoles[0]!;
    expect(validateScorePatch({ gross: 5 }, h)).toEqual({ gross: 5 });
    expect(validateScorePatch({ gross: null }, h)).toEqual({ gross: null });
    expect(() => validateScorePatch({ gross: 0 }, h)).toThrow();
    expect(() => validateScorePatch({ gross: 100 }, h)).toThrow();
    expect(() => validateScorePatch({ gross: 4.5 }, h)).toThrow();
    expect(validateScorePatch({ teeDirection: 'left' }, harborHoles[2]!)).toEqual({ teeDirection: 'na' }); // par 3
    expect(() => validateScorePatch({ gross: 3, putts: 5 }, h)).toThrow('Putts cannot be more');
  });
  it('GIR: explicit wins, else derived from gross and putts, else unknown', () => {
    expect(girOf(s('x', 4, { putts: 2 }), 4)).toEqual({ value: true, source: 'derived' }); // on in 2
    expect(girOf(s('x', 5, { putts: 2 }), 4)).toEqual({ value: false, source: 'derived' });
    expect(girOf(s('x', 5, { putts: 2, gir: { value: true, source: 'explicit' } }), 4).value).toBe(true);
    expect(girOf(s('x', 4), 4)).toEqual({ value: null, source: 'unknown' });
  });
  it('marks and quick choices', () => {
    expect([markOf(2, 4), markOf(3, 4), markOf(4, 4), markOf(5, 4), markOf(6, 4), markOf(9, 4), markOf(2, 5)]).toEqual(['eagle', 'birdie', 'par', 'bogey', 'double', 'worse', 'albatross']);
    expect(quickScores(4)).toEqual([3, 4, 5, 6, 7]);
    expect(quickScores(3)).toEqual([2, 3, 4, 5, 6]);
  });
  it('summary: partial rounds, OUT/IN only when complete, unresolved holes out of to-par', () => {
    const scores: Record<string, HoleScore> = {};
    harborHoles.slice(0, 9).forEach((h) => { scores[h.id] = s(h.id, h.par + 1, { putts: 2, teeDirection: h.par > 3 ? 'center' : 'na' }); });
    const r = summarize(harborHoles, scores);
    expect([r.played, r.gross, r.toPar, r.complete, r.out, r.in]).toEqual([9, 45, 9, false, 45, null]);
    expect(r.fairways).toEqual({ hit: 7, chances: 7 }); // seven par 4/5s on the front
    expect(r.putts).toEqual({ total: 18, holes: 9 });
    expect(r.gir).toEqual({ hit: 0, known: 9 }); // bogey with two putts = on in par
    const r2 = summarize(harborHoles, scores, ['harbor-h1']);
    expect([r2.gross, r2.toPar]).toEqual([45, 8]);
    expect(summarize(harborHoles, {}).toPar).toBeNull();
  });
});

describe('match progression', () => {
  const cmp = (pairs: Array<[number | null, number | null]>) => pairs.map(([a, b], i) => ({ key: `h${i + 1}`, a, b }));
  it('clinches early and later holes do not change it', () => {
    // A wins 1-4, halves 5..; after 4 of 6: 4 up with 2 left -> decided "4 & 2"
    const m = progress(cmp([[3, 4], [3, 4], [3, 4], [3, 4], [9, 1], [9, 1]]));
    expect(m.decided).toMatchObject({ winner: 'A', label: '4 & 2', played: 4 });
    expect(m.steps).toHaveLength(4);
  });
  it('final hole: "1 up" or "Halved"; stops at the first unknown', () => {
    expect(progress(cmp([[4, 4], [3, 4]])).decided!.label).toBe('1 up');
    expect(progress(cmp([[4, 4], [4, 4]])).decided!.label).toBe('Halved');
    const p = progress(cmp([[3, 4], [null, 4], [3, 4]]));
    expect([p.played, p.lead, p.pending, p.decided]).toEqual([1, 1, 'h2', null]);
  });
  it('dormie', () => {
    const p = progress(cmp([[3, 4], [3, 4], [null, null], [null, null]]));
    expect(dormie(p)).toBe(true);
  });
});
