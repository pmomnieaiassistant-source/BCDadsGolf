// The golf rules (golf.js). Every expected number here was worked out by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const G = createRequire(import.meta.url)('../golf.js');

// An 18-hole course: pars and stroke indexes as on a real card.
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const SI = [7, 3, 15, 11, 1, 9, 17, 5, 13, 8, 18, 2, 12, 6, 4, 16, 10, 14];
const HOLES = PARS.map((par, i) => ({ number: i + 1, par, stroke_index: SI[i] }));
const TEE = { slope: 130, course_rating: 71.2, par_total: 72 };
const scoresOf = (arr, holes = HOLES) => Object.fromEntries(holes.map((h, i) => [h.number, arr[i]]));

test('course handicap: index x slope / 113 + (rating - par), rounded; nine holes and 9-hole courses', () => {
  // 14.2 x 130 / 113 = 16.336..., + (71.2 - 72) = 15.536... -> 16
  assert.equal(G.courseHandicap(14.2, TEE), 16);
  assert.equal(G.courseHandicap(0, TEE), -1); // scratch on a course rated under par: 0 + (71.2 - 72) = -0.8 -> -1
  assert.equal(G.courseHandicap(-2, TEE), -3); // a plus handicap: -2.300... - 0.8 = -3.1 -> -3
  assert.equal(G.courseHandicap(14.2, TEE, { holesPlayed: 9 }), 8); // half of 15.536... = 7.768 -> 8
  // a 9-hole course stores 9-hole figures: 14.2 / 2 x 118 / 113 + (35.1 - 36) = 7.414... - 0.9 = 6.514 -> 7
  assert.equal(G.courseHandicap(14.2, { slope: 118, course_rating: 35.1, par_total: 36 }, { courseHoles: 9 }), 7);
  assert.equal(G.courseHandicap(null, TEE), null); assert.equal(G.courseHandicap('', TEE), null); assert.equal(G.courseHandicap(10, null), null);
  // .5 rounds up, including below zero, the same as the database
  assert.equal(G.roundHalfUp(2.5), 3); assert.equal(G.roundHalfUp(-2.5), -2); assert.equal(G.roundHalfUp(-2.6), -3);
});

test('strokes land hardest hole first, and wrap round after 18', () => {
  const five = G.allocateStrokes(5, HOLES);
  assert.deepEqual(HOLES.filter((h) => five[h.number] === 1).map((h) => h.stroke_index).sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  assert.equal(Object.values(five).reduce((a, b) => a + b), 5);
  const twenty = G.allocateStrokes(20, HOLES); // one everywhere, two on stroke index 1 and 2
  assert.deepEqual(HOLES.filter((h) => twenty[h.number] === 2).map((h) => h.stroke_index).sort((a, b) => a - b), [1, 2]);
  assert.equal(Object.values(twenty).reduce((a, b) => a + b), 20);
  assert.deepEqual(Object.values(G.allocateStrokes(0, HOLES)), Array(18).fill(0)); assert.deepEqual(Object.values(G.allocateStrokes(-3, HOLES)), Array(18).fill(0));
  // a back nine on its own: strokes go by the order of those nine holes' indexes (2, 4, 6, ...)
  const back = HOLES.slice(9), b3 = G.allocateStrokes(3, back);
  assert.deepEqual(back.filter((h) => b3[h.number]).map((h) => h.stroke_index).sort((a, b) => a - b), [2, 4, 6]);
});

test('game strokes: from the lowest player, scaled by the percentage; 0% is straight up; no handicap counts as 0', () => {
  const g = G.gameStrokes([{ id: 'a', ch: 4 }, { id: 'b', ch: 16 }, { id: 'c', ch: null }], 100, HOLES);
  assert.deepEqual(g.total, { a: 4, b: 16, c: 0 });
  const e = G.gameStrokes([{ id: 'a', ch: 4 }, { id: 'b', ch: 16 }], 80, HOLES); // 3.2 -> 3, 12.8 -> 13: b gets 10
  assert.deepEqual(e.total, { a: 0, b: 10 });
  assert.deepEqual(G.gameStrokes([{ id: 'a', ch: 4 }, { id: 'b', ch: 16 }], 0, HOLES).total, { a: 0, b: 0 });
});

test('holes in play: all 18, the front nine, or the back nine', () => {
  assert.deepEqual(G.holesInPlay(HOLES, 18).map((h) => h.number), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.deepEqual(G.holesInPlay(HOLES, 9, 1).map((h) => h.number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(G.holesInPlay(HOLES, 9, 10).map((h) => h.number), [10, 11, 12, 13, 14, 15, 16, 17, 18]);
});

test('green in regulation: override first, then strokes to the green, then strokes minus putts', () => {
  assert.equal(G.gir({ strokes: 4, strokes_to_green: 2 }, 4), true);
  assert.equal(G.gir({ strokes: 4, strokes_to_green: 3 }, 4), false);
  assert.equal(G.gir({ strokes: 5, putts: 3 }, 4), true);   // on in 2, three putts
  assert.equal(G.gir({ strokes: 5, putts: 2 }, 4), false);  // on in 3
  assert.equal(G.gir({ strokes: 3, putts: 2 }, 3), true);   // par 3: on in 1
  assert.equal(G.gir({ strokes: 4 }, 4), null);             // not recorded
  assert.equal(G.gir({ strokes: 6, putts: 1, gir_override: true }, 4), true);
  assert.equal(G.gir({ strokes: 3, strokes_to_green: 1, gir_override: false }, 4), false);
});

test('player summary: gross, to par, and stats only where recorded (fairways only on par 4s and 5s)', () => {
  const holes = HOLES.slice(0, 3); // par 4, 4, 3
  const s = G.playerSummary({ 1: { strokes: 5, putts: 2, tee_result: 'fairway' }, 2: { strokes: 4, tee_result: 'left' }, 3: { strokes: 3, putts: 2, tee_result: 'fairway' } }, holes);
  assert.deepEqual([s.gross, s.par, s.toPar, s.holes, s.complete], [12, 11, 1, 3, true]);
  assert.deepEqual([s.putts, s.puttHoles], [4, 2]);
  assert.deepEqual([s.fairways, s.fairwayHoles], [1, 2], 'the par 3 is not a fairway hole');
  assert.deepEqual([s.gir, s.girHoles], [1, 2], 'hole 1: a 5 with 2 putts on a par 4 is on in 3, not a green in regulation');
  assert.equal(G.toParText(0), 'E'); assert.equal(G.toParText(3), '+3'); assert.equal(G.toParText(-2), '-2');
});

// ---------------------------------------------------------------- games
const NINE = HOLES.slice(0, 9);
const ctx3 = (a, b, c, chs = [0, 0, 0], holes = NINE) => ({ holes, players: [{ id: 'a', ch: chs[0] }, { id: 'b', ch: chs[1] }, { id: 'c', ch: chs[2] }], scores: { a: scoresOf(a, holes), b: scoresOf(b, holes), c: scoresOf(c, holes) } });

test('skins: unique low score wins; ties carry over; each skin is paid by every other player', () => {
  // hole:      1  2  3  4  5  6  7  8  9
  const a = [4, 4, 3, 5, 4, 4, 3, 4, 5], b = [5, 4, 3, 5, 5, 4, 3, 3, 5], c = [5, 5, 3, 4, 5, 4, 4, 5, 6];
  const r = G.skins(ctx3(a, b, c), { pct: 0, value: 2 });
  // 1: a wins 1. 2: a and b tie, carry. 3: all tie, carry. 4: c wins 3 (1 + 2 carried). 5: a 1. 6: tie, carry. 7: a and b tie, carry. 8: b wins 3. 9: a and b tie, carry, unclaimed.
  assert.deepEqual(r.points, { a: 2, b: 3, c: 3 });
  assert.equal(r.unclaimed, 1); assert.equal(r.done, true);
  // money: value x (3 x skins - total 8): a = 2 x (6 - 8) = -4, b = 2 x (9 - 8) = 2, c = 2
  assert.deepEqual(r.money, { a: -4, b: 2, c: 2 });
  assert.equal(Object.values(r.money).reduce((x, y) => x + y), 0);
  const noCarry = G.skins(ctx3(a, b, c), { pct: 0, value: 2, carryover: false });
  assert.deepEqual(noCarry.points, { a: 2, b: 1, c: 1 });
});

test('skins: net strokes change the result, and play stops at the first unfinished hole', () => {
  const a = [4, 4, 3, 5, 4, 4, 3, 4, 5], b = [5, 4, 3, 5, 5, 4, 3, 3, 5];
  const c2 = { holes: NINE, players: [{ id: 'a', ch: 0 }, { id: 'b', ch: 1 }], scores: { a: scoresOf(a, NINE), b: scoresOf(b, NINE) } };
  // b gets one stroke, on the hardest hole of these nine (stroke index 1 = hole 5): b's 5 becomes a net 4, a tie
  const r = G.skins(c2, { pct: 100 });
  assert.equal(r.rows.find((x) => x.number === 5).winner, null);
  const half = { ...c2, scores: { a: { 1: 4, 2: 4 }, b: { 1: 5 } } };
  const p = G.skins(half, { pct: 0 });
  assert.equal(p.through, 1); assert.equal(p.done, false);
});

const ctx2 = (a, b, chs = [0, 0], holes = HOLES) => ({ holes, players: [{ id: 'a', ch: chs[0] }, { id: 'b', ch: chs[1] }], scores: { a: scoresOf(a, holes), b: scoresOf(b, holes) } });

test('match play: holes up, closing out early ("3 and 2"), halved, and money', () => {
  // a wins holes 1-3, then every hole is halved: 3 up with 2 to play after hole 16 closes the match, "3 and 2"
  const par = PARS.slice();
  const a = par.map((p, i) => (i < 3 ? p - 1 : p)), b = par.slice();
  const r = G.matchPlay(ctx2(a, b), { pct: 0, value: 5 });
  assert.deepEqual([r.done, r.result, r.leader, r.played], [true, '3 and 2', 'a', 16]); assert.deepEqual(r.money, { a: 5, b: -5 });
  // a wins only hole 18: 1 up at the end, never closed early
  const late = G.matchPlay(ctx2(par.map((p, i) => (i === 17 ? p - 1 : p)), b), { pct: 0, value: 5 }); assert.deepEqual([late.result, late.played], ['1 up', 18]);
  // a wins holes 1-10: after hole 10 a is 10 up with 8 left: closed, "10 and 8"
  const a2 = par.map((p, i) => (i < 10 ? p - 1 : p));
  const r2 = G.matchPlay(ctx2(a2, b), { pct: 0, value: 5 });
  assert.deepEqual([r2.done, r2.result, r2.played], [true, '10 and 8', 10]);
  const r3 = G.matchPlay(ctx2(par, par), { pct: 0, value: 5 });
  assert.deepEqual([r3.done, r3.result], [true, 'Halved']); assert.deepEqual(r3.money, { a: 0, b: 0 });
  // unfinished: no result and no money yet
  const half = { holes: HOLES, players: [{ id: 'a', ch: 0 }, { id: 'b', ch: 0 }], scores: { a: { 1: 3 }, b: { 1: 4 } } };
  const r4 = G.matchPlay(half, { value: 5 }); assert.deepEqual([r4.done, r4.status, r4.money.a], [false, '1 up', 0]);
});

test('Nassau: front, back and overall are three bets; a tie is a push; the strokes come from the whole round', () => {
  const par = PARS.slice();
  // a wins holes 1 and 2 (front), b wins holes 10 and 11 and 12 (back): front a, back b, overall b (3 vs 2)
  const a = par.map((p, i) => (i < 2 ? p - 1 : p)), b = par.map((p, i) => (i >= 9 && i < 12 ? p - 1 : p));
  const r = G.nassau(ctx2(a, b), { pct: 0, value: 10 });
  assert.equal(r.front.leader, 'a'); assert.equal(r.back.leader, 'b'); assert.equal(r.overall.leader, 'b');
  assert.deepEqual(r.money, { a: -10, b: 10 }); assert.deepEqual(r.points, { a: 1, b: 2 });
  // all square overall: a push on that bet
  const c = par.map((p, i) => (i === 9 || i === 10 ? p - 1 : p));
  const r2 = G.nassau(ctx2(a, c), { pct: 0, value: 10 });
  assert.equal(r2.overall.leader, null); assert.deepEqual(r2.money, { a: 0, b: 0 });
  // b gets 2 strokes on stroke index 1 and 2 (holes 5 and 12) at 100%: both strokes stay on those holes
  const r3 = G.nassau(ctx2(par, par, [0, 2]), { pct: 100, value: 10 });
  assert.equal(r3.front.leader, 'b'); assert.equal(r3.back.leader, 'b'); assert.deepEqual(r3.money, { a: -30, b: 30 });
});

test('Wolf: rotation, partner, Lone Wolf, Blind Wolf, ties, and settling the difference', () => {
  const four = (scores) => ({ holes: NINE.slice(0, 4), players: ['a', 'b', 'c', 'd'].map((id) => ({ id, ch: 0 })), scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, scoresOf(v, NINE.slice(0, 4))])) });
  const ctx = four({ a: [4, 4, 3, 6], b: [5, 3, 3, 5], c: [4, 5, 4, 5], d: [5, 5, 4, 6] });
  assert.equal(G.wolfFor(ctx, 0), 'a'); assert.equal(G.wolfFor(ctx, 1), 'b'); assert.equal(G.wolfFor(ctx, 4), 'a');
  const picks = {
    1: { choice: 'partner', partner: 'c' },  // a + c (best 4) vs b + d (best 5): a and c get 1 each
    2: { choice: 'lone' },                    // b alone (3) vs a, c, d (best 4): b wins, 2 points
    3: { choice: 'lone' },                    // c alone (4) vs a, b, d (best 3): c loses, a, b, d get 1 each
    4: { choice: 'blind' },                   // d blind (6) vs a, b, c (best 5): d loses, a, b, c get 2 each
  };
  const r = G.wolf(ctx, picks, { pct: 0, value: 1 });
  assert.deepEqual(r.points, { a: 1 + 1 + 2, b: 2 + 1 + 2, c: 1 + 2, d: 1 });
  assert.deepEqual(r.rows.map((x) => x.wolf), ['a', 'b', 'c', 'd']); assert.equal(r.done, true);
  // money: value x (4 x points - total 13): a 4 -> 3, b 5 -> 7, c 3 -> -1, d 1 -> -9
  assert.deepEqual(r.money, { a: 3, b: 7, c: -1, d: -9 }); assert.equal(Object.values(r.money).reduce((x, y) => x + y), 0);
  // a tied hole gives the tie points (default 0) and no call yet means no result
  const t = G.wolf(four({ a: [4, 4, 3, 6], b: [4, 3, 3, 5], c: [5, 5, 4, 5], d: [5, 5, 4, 6] }), { 1: { choice: 'partner', partner: 'c' } }, { pct: 0 });
  assert.equal(t.rows[0].result, 'tie'); assert.equal(t.rows[1].result, null); assert.equal(t.done, false);
  // settings change the points; a different Wolf can be set on a hole
  const s = G.wolf(ctx, { 2: { wolf: 'd', choice: 'lone' } }, { pct: 0, loneWin: 3, loneLoss: 2 });
  assert.equal(s.rows[1].wolf, 'd'); assert.deepEqual(s.points, { a: 2, b: 2, c: 2, d: 0 }); // d alone (5) loses to b's 3
  assert.deepEqual(G.WOLF_DEFAULTS, { pct: 100, teamWin: 1, loneWin: 2, loneLoss: 1, blindWin: 4, blindLoss: 2, tie: 0, value: 0 });
});

test('Wolf for three players: the partner side is two against one', () => {
  const holes = NINE.slice(0, 1);
  const ctx = { holes, players: ['a', 'b', 'c'].map((id) => ({ id, ch: 0 })), scores: { a: { 1: 5 }, b: { 1: 4 }, c: { 1: 4 } } };
  const r = G.wolf(ctx, { 1: { choice: 'partner', partner: 'b' } }, { pct: 0 }); // a + b best 4 vs c 4: tie
  assert.equal(r.rows[0].result, 'tie');
  const r2 = G.wolf({ ...ctx, scores: { a: { 1: 3 }, b: { 1: 5 }, c: { 1: 4 } } }, { 1: { choice: 'partner', partner: 'b' } }, { pct: 0 });
  assert.deepEqual(r2.points, { a: 1, b: 1, c: 0 });
});

test('settling up: the fewest payments, to the cent; amounts must add to zero', () => {
  const pay = G.settle({ a: 0, b: 4, c: -4, d: -12, e: 12 });
  const total = {}; for (const p of pay) { total[p.from] = (total[p.from] || 0) - p.amount; total[p.to] = (total[p.to] || 0) + p.amount; }
  assert.deepEqual(total, { b: 4, c: -4, d: -12, e: 12 }); assert.ok(pay.length <= 3);
  assert.deepEqual(G.settle({ a: 0.1, b: 0.2, c: -0.3 }).reduce((s, p) => s + p.amount, 0).toFixed(2), '0.30');
  assert.throws(() => G.settle({ a: 1, b: -2 }), /add up to zero/);
  const bal = G.balances([{ from: 'a', to: 'b', amount: 10 }, { from: 'b', to: 'a', amount: 4 }, { from: 'c', to: 'b', amount: 2.5 }]);
  assert.deepEqual(bal.net, { a: -6, b: 8.5, c: -2.5 }); assert.equal(bal.payments.reduce((s, p) => s + p.amount, 0), 8.5);
});

// ---------------------------------------------------------------- the scorecard checks
const card = (over = {}) => ({ name: 'Granite Links', holeCount: 18, holes: HOLES.map((h) => ({ ...h })), tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 72 }], ...over });

test('a good card has no problems', () => { assert.deepEqual(G.checkCard(card()), []); });

test('card checks: hole count, missing holes, par, stroke indexes, ratings, slope, par totals, yardage, names', () => {
  const has = (c, re) => G.checkCard(c).some((p) => re.test(p.message));
  assert.ok(has(card({ holes: HOLES.slice(0, 17) }), /Expected 18 holes, found 17/));
  assert.ok(has(card({ holes: HOLES.slice(0, 17) }), /Hole 18 is missing/));
  const dupSI = HOLES.map((h) => ({ ...h })); dupSI[1].stroke_index = 7; // two 7s, no 3
  const p = G.checkCard(card({ holes: dupSI }));
  assert.deepEqual(p.filter((x) => /used twice/.test(x.message)).map((x) => x.row).sort(), [1, 2], 'both rows are flagged');
  const badPar = HOLES.map((h) => ({ ...h })); badPar[0].par = 7;
  assert.ok(has(card({ holes: badPar }), /Par must be 3, 4, 5 or 6/));
  assert.ok(has(card({ tees: [{ name: 'Blue', course_rating: 71.2, slope: 160, par_total: 72 }] }), /slope must be 55 to 155/));
  assert.ok(has(card({ tees: [{ name: 'Blue', course_rating: 90, slope: 130, par_total: 72 }] }), /course rating must be 55 to 80/));
  assert.ok(has(card({ tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 71 }] }), /par 71 does not match the holes \(72\)/));
  assert.ok(has(card({ tees: [] }), /at least one set of tees/));
  assert.ok(has(card({ tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 72 }, { name: 'blue ', course_rating: 70, slope: 125, par_total: 72 }] }), /same name/));
  assert.ok(has(card({ tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 72, yards: { 3: 2000 } }] }), /hole 3: yardage looks wrong/));
  assert.ok(has(card({ name: ' ' }), /Give the course a name/));
  const fivePars = HOLES.map((h) => ({ ...h, par: 5 }));
  assert.ok(has(card({ holes: fivePars, tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 90 }] }), /add up to 90/));
});

test('9-hole cards: indexes 1 to 9, or all odd, or all even', () => {
  const nine = (si) => ({ name: 'Nine', holeCount: 9, holes: NINE.map((h, i) => ({ ...h, stroke_index: si[i] })), tees: [{ name: 'White', course_rating: 35.1, slope: 118, par_total: 36 }] });
  assert.deepEqual(G.checkCard(nine([5, 3, 9, 7, 1, 2, 8, 4, 6])), []);
  assert.deepEqual(G.checkCard(nine([9, 3, 15, 11, 1, 7, 17, 5, 13])), []);
  assert.deepEqual(G.checkCard(nine([10, 4, 16, 12, 2, 8, 18, 6, 14])), []);
  assert.ok(G.checkCard(nine([1, 2, 3, 4, 5, 6, 7, 8, 11])).some((p) => /all odd, or all even/.test(p.message)));
});

test('similar course names ("Is this Granite Links?")', () => {
  const courses = [{ id: 1, name: 'Granite Links Golf Club' }, { id: 2, name: 'Brookline Golf Course' }, { id: 3, name: 'Eastward Ho!' }];
  assert.deepEqual(G.similarCourses('granite links', courses).map((c) => c.id), [1]);
  assert.deepEqual(G.similarCourses('The Brookline Course', courses).map((c) => c.id), [2]);
  assert.deepEqual(G.similarCourses('Eastward Ho', courses).map((c) => c.id), [3]);
  assert.deepEqual(G.similarCourses('Pebble Beach', courses), []); assert.deepEqual(G.similarCourses('Golf Club', courses), []);
});

test('past rounds (imported): holes, to par and stats', () => {
  // Brookline back nine, 2026-04-14 from the GHIN import: 46 on a par 35.
  const r = { side: 'back', holes: 9, holes_played: 9, gross: 46, pars: [4, 4, 3, 4, 4, 5, 4, 3, 4], stroke_index: [6, 7, 9, 3, 1, 4, 5, 8, 2],
    scores: [4, 5, 3, 5, 5, 7, 7, 4, 6], putts: [2, 2, 2, 3, 3, null, null, 2, 2], fairways: [true, false, null, true, true, true, null, null, true],
    greens: [true, false, true, true, true, null, null, false, false] };
  const s = G.pastSummary(r);
  assert.deepEqual(s.holes.map((h) => h.number), [10, 11, 12, 13, 14, 15, 16, 17, 18]);
  assert.equal(s.par, 35); assert.equal(s.toPar, 11);
  assert.deepEqual([s.putts, s.puttHoles], [16, 7]);
  assert.deepEqual([s.fairways, s.fairwayHoles], [5, 6]); // par 3s never count, nor unrecorded holes
  assert.deepEqual([s.gir, s.girHoles], [4, 7]);
  // Not every hole played: no to par; unplayed holes count for nothing.
  const part = G.pastSummary({ side: 'all', holes: 18, holes_played: 2, gross: 9, pars: Array(18).fill(4), scores: [4, 5, ...Array(16).fill(null)], putts: [2, 2, ...Array(16).fill(1)] });
  assert.equal(part.toPar, null); assert.equal(part.par, 72); assert.deepEqual([part.putts, part.puttHoles], [4, 2]);
  // No hole detail at all (a total-only score).
  const tot = G.pastSummary({ side: 'all', holes: 18, holes_played: 18, gross: 99, pars: null, scores: null });
  assert.equal(tot.par, null); assert.equal(tot.toPar, null); assert.equal(tot.holes.length, 18); assert.equal(tot.puttHoles, 0);
});

test('score differential: (113 / slope) x (gross - rating), as GHIN posts it', () => {
  assert.equal(G.differential(44, 35.1, 118), 8.5);  // Brookline front nine, Nov 18 (GHIN: 8.5)
  assert.equal(G.differential(96, 71.0, 138), 20.5); // Eastward Ho!, May 8 (GHIN: 20.5)
  assert.equal(G.differential(90, 70.8, 137), 15.8); // Eastward Ho!, Oct 9 (GHIN: 15.8)
  assert.equal(G.differential(90, null, 137), null); assert.equal(G.differential(0, 70, 130), null);
});

// ---------------------------------------------------------------- dual-par ("slash") holes and changes for one round
const EH = [7, 9, 11, 17, 3, 1, 15, 13, 5, 14, 2, 8, 12, 16, 18, 4, 10, 6]; // Eastward Ho! stroke indexes
const ehHoles = () => [4, 4, 4, 3, 5, 4, 3, 4, 4, 3, 5, 4, 4, 4, 3, 4, 5, 4].map((par, i) => ({ number: i + 1, par, stroke_index: EH[i], ...(i === 17 ? { alt_par: 5 } : {}) }));

test('slash holes: shown as 4/5 until chosen; a choice or a change is the round\'s own', () => {
  const r0 = G.roundHoles(ehHoles(), { hole_pars: {}, hole_si: {} });
  assert.equal(r0[17].unresolved, true); assert.equal(G.parText(r0[17]), '4/5'); assert.equal(G.parText(r0[0]), '4');
  const r1 = G.roundHoles(ehHoles(), { hole_pars: { 18: 5, 7: 4 }, hole_si: {} });
  assert.equal(r1[17].par, 5); assert.equal(r1[17].unresolved, false); assert.equal(r1[17].changed, false); assert.equal(G.parText(r1[17]), '5');
  assert.equal(r1[6].par, 4); assert.equal(r1[6].changed, true); assert.equal(r1[6].base_par, 3);
  const r2 = G.roundHoles(ehHoles(), { hole_pars: { '18': 4 } }); // keys come back from the database as text
  assert.equal(r2[17].par, 4); assert.equal(r2[17].unresolved, false);
});

test('moving a stroke index: the holes in between shift by one, everyone else stays, every number used once', () => {
  const hs = ehHoles();
  // hole 18 is 6th hardest; make it 9th: the holes that were 7, 8 and 9 become 6, 7 and 8
  const m = G.moveStrokeIndex(hs, 18, 9);
  assert.equal(m[18], 9); assert.equal(m[1], 6); assert.equal(m[12], 7); assert.equal(m[2], 8); // were 7, 8, 9
  assert.equal(m[6], 1); assert.equal(m[17], 10); assert.equal(m[15], 18); // outside the range: unchanged
  assert.deepEqual(Object.values(m).sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1));
  // the other way: hole 15 (18th) to 1st: everything else moves down one
  const up = G.moveStrokeIndex(hs, 15, 1);
  assert.equal(up[15], 1); assert.equal(up[6], 2); assert.equal(up[4], 18); assert.equal(up[14], 17);
  assert.equal(G.moveStrokeIndex(hs, 18, 6)[18], 6); // to where it already is: nothing moves
  assert.equal(G.moveStrokeIndex(hs, 18, 19), null); assert.equal(G.moveStrokeIndex(hs, 19, 3), null);
  // a 9-hole card with odd indexes keeps its own numbers
  const nine = [1, 3, 5, 7, 9, 11, 13, 15, 17].map((si, i) => ({ number: i + 1, stroke_index: si }));
  const n9 = G.moveStrokeIndex(nine, 9, 5);
  assert.deepEqual(Object.values(n9).sort((a, b) => a - b), [1, 3, 5, 7, 9, 11, 13, 15, 17]); assert.equal(n9[9], 5); assert.equal(n9[3], 7);
});

test('the layout a round is played to: the recorded long layout when every slash hole plays long, else an estimate', () => {
  const hs = ehHoles(), blue = { course_rating: 70.8, slope: 137, par_total: 71, alt_course_rating: 71.0, alt_slope: 138 }, gold = { course_rating: 69.3, slope: 133, par_total: 71 };
  assert.deepEqual(G.roundLayout(blue, hs, {}), { course_rating: 70.8, slope: 137, par_total: 71, estimated: false, long_layout: false }); // don't know: the usual card
  assert.deepEqual(G.roundLayout(blue, hs, { 18: 4 }), { course_rating: 70.8, slope: 137, par_total: 71, estimated: false, long_layout: false });
  assert.deepEqual(G.roundLayout(blue, hs, { 18: 5 }), { course_rating: 71.0, slope: 138, par_total: 72, estimated: false, long_layout: true }); // recorded
  assert.deepEqual(G.roundLayout(gold, hs, { 18: 5 }), { course_rating: 69.5, slope: 134, par_total: 72, estimated: true, long_layout: false }); // not recorded: estimated
  assert.deepEqual(G.roundLayout(blue, hs, { 18: 5, 7: 4 }), { course_rating: 71.2, slope: 139, par_total: 73, estimated: true, long_layout: true }); // long layout plus a change
  assert.deepEqual(G.roundLayout(blue, hs, { 5: 4, 11: 4 }), { course_rating: 70.4, slope: 135, par_total: 69, estimated: true, long_layout: false });
  // and what it does to a course handicap: index 17.9 on Blue, par 71: 17.9 x 137/113 + (70.8 - 71) = 21.5 -> 22; at par 72: 17.9 x 138/113 + (71 - 72) = 20.9 -> 21
  assert.equal(G.courseHandicap(17.9, G.roundLayout(blue, hs, {})), 22);
  assert.equal(G.courseHandicap(17.9, G.roundLayout(blue, hs, { 18: 5 })), 21);
  assert.equal(G.roundLayout({ course_rating: 60, slope: 155, par_total: 71 }, hs, { 7: 5 }).slope, 155); // slope stays 55 to 155
});
