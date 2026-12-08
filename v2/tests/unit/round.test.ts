import { describe, expect, it } from 'vitest';
import { harbor } from '../../src/domain/fixtures/courses';
import { COURSES } from '../../src/domain/fixtures/library';
import { checkDraft, choosePar, finishReview, gameResult, nextHole, participantSummary, RoundError, startRound, type RoundDraft } from '../../src/domain/round/round';
import { ratingFor } from '../../src/domain/golf/handicap';
import { planMatch } from '../../src/domain/competition/crossCourse';
import type { LayoutSnapshot } from '../../src/domain/golf/types';
import { applyCommand, LocalBackend } from '../../src/data/local';
import { MemoryKV } from '../../src/data/kv';
import { Outbox } from '../../src/data/outbox';

const T = '2026-12-04T15:00:00Z';
const draft = (over: Partial<RoundDraft> = {}): RoundDraft => ({
  id: 'r1', createdBy: 'me', createdAt: T, playDate: '2026-12-04', timeZone: 'America/New_York', layout: harbor, scope: 'all',
  players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 14.2 }, { id: 'p2', kind: 'guest', name: 'Gus', index: null }],
  ...over,
});
let n = 0;
const sc = (participantId: string, holeId: string, gross: number | null, extra = {}) => ({ type: 'score' as const, requestId: `q${n++}`, participantId, holeId, patch: { gross, ...extra }, at: T });

describe('round setup', () => {
  it('snapshots course handicaps; a guest with no index has none', () => {
    const r = startRound(draft());
    expect(r.participants.map((p) => p.courseHandicap)).toEqual([16, null]);
    expect(Object.isFrozen(r.layout)).toBe(true);
  });
  it('front nine halves the handicap and keeps hole ids 1..9', () => {
    const r = startRound(draft({ scope: 'front' }));
    expect(r.holes.map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(r.participants[0]!.courseHandicap).toBe(8);
  });
  it('checkDraft explains what blocks Tee off, by row', () => {
    expect(checkDraft(draft({ players: [] }))[0]).toEqual({ field: 'players', message: 'Add at least one player.' });
    const bad = checkDraft(draft({ games: [{ id: 'g', formatId: 'vegas', playerIds: ['p1', 'p2'] }] }));
    expect(bad[0]!.field).toBe('games');
    expect(bad[0]!.message).toContain('Needs exactly 4 players');
    expect(checkDraft(draft())).toEqual([]);
  });
  it('a slash hole stays unresolved until chosen, for this round only', () => {
    const cove = COURSES.find((c) => c.id === 'cove')!;
    const layout = { layoutId: 'cove', version: 1, courseName: cove.name, holes: cove.tees[0]!.holes, tee: cove.tees[0]!.tee };
    const r = startRound(draft({ layout }));
    expect(r.unresolved).toEqual(['cove-h18']);
    const r2 = applyCommand(r, 'me', { type: 'par', requestId: 'p', holeId: 'cove-h18', par: 5, at: T });
    expect([r2.unresolved, r2.holes[17]!.par, r2.parChoices]).toEqual([[], 5, { 'cove-h18': 5 }]);
    expect(cove.tees[0]!.holes[17]!.par).toBe(4); // the course never changes
  });
});

describe('scoring commands', () => {
  it('writes one canonical gross, derives GIR, audits, and is idempotent', () => {
    const r = startRound(draft());
    const c = { ...sc('p1', 'harbor-h1', 4, { putts: 2 }), requestId: 'same' };
    const r2 = applyCommand(r, 'me', c);
    expect(r2.scores.p1!['harbor-h1']).toMatchObject({ gross: 4, putts: 2, gir: { value: true, source: 'derived' }, revision: 1 });
    expect(applyCommand(r2, 'me', c)).toBe(r2);
    expect(r2.audit).toHaveLength(1);
    expect(r2.revision).toBe(r.revision + 1);
  });
  it('refuses bad values with plain words and never caps silently', () => {
    const r = startRound(draft());
    expect(() => applyCommand(r, 'me', sc('p1', 'harbor-h1', 0))).toThrow('1 to 99');
    expect(() => applyCommand(r, 'me', sc('p1', 'harbor-h1', 100))).toThrow('1 to 99');
    expect(() => applyCommand(r, 'me', sc('p1', 'harbor-h1', 3, { putts: 4 }))).toThrow('Putts cannot be more');
    expect(() => applyCommand(r, 'me', sc('p1', 'nowhere', 4))).toThrow('not part of this round');
  });
  it('only the scorekeeper or the member themself can write a card; stale revisions are refused', () => {
    const r = startRound(draft({ createdBy: 'boss', players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'ann', index: 5 }, { id: 'p2', kind: 'member', name: 'Bo', memberId: 'bo', index: 5 }] }));
    expect(() => applyCommand(r, 'bo', sc('p1', 'harbor-h1', 4))).toThrow(RoundError);
    expect(applyCommand(r, 'ann', sc('p1', 'harbor-h1', 4)).scores.p1!['harbor-h1']!.gross).toBe(4);
    expect(applyCommand(r, 'boss', sc('p2', 'harbor-h1', 5)).scores.p2!['harbor-h1']!.gross).toBe(5);
    expect(() => applyCommand(r, 'boss', { ...sc('p2', 'harbor-h1', 5), expectedRevision: r.revision - 1 })).toThrow('another device');
  });
  it('a finished round refuses edits until reopened', () => {
    let r = startRound(draft());
    r = applyCommand(r, 'me', { type: 'status', requestId: 's1', status: 'finished', at: T });
    expect(() => applyCommand(r, 'me', sc('p1', 'harbor-h1', 4))).toThrow('finished');
    r = applyCommand(r, 'me', { type: 'status', requestId: 's2', status: 'in_progress', at: T });
    expect(applyCommand(r, 'me', sc('p1', 'harbor-h1', 4)).revision).toBe(r.revision + 1);
  });
});

describe('games on the round, next hole and finish review', () => {
  it('games read the same scores; finish lists missing holes and never fills them', () => {
    let r = startRound(draft({ games: [{ id: 'g1', formatId: 'match', playerIds: ['p1', 'p2'], settings: { net: false } }] }));
    expect(r.games).toHaveLength(1);
    r = applyCommand(r, 'me', sc('p1', 'harbor-h1', 3));
    r = applyCommand(r, 'me', sc('p2', 'harbor-h1', 5));
    expect(gameResult(r, r.games[0]!).headline).toBe('Ann 1 up through 1');
    expect(nextHole(r).number).toBe(2);
    const f = finishReview(r);
    expect(f.complete).toBe(false);
    expect(f.missing[0]!.holes).toHaveLength(17);
    expect(f.provisional).toEqual(['g1']);
    expect(participantSummary(r, 'p1')).toMatchObject({ played: 1, gross: 3, toPar: -1 });
  });
  it('a game can cover part of the round (back nine)', () => {
    let r = startRound(draft());
    const back = r.holes.slice(9).map((h) => h.id);
    r = applyCommand(r, 'me', { type: 'addGame', requestId: 'a', gameId: 'g2', formatId: 'skins', playerIds: ['p1', 'p2'], holeIds: back, at: T });
    expect(r.games[0]!.holeIds[0]).toBe('harbor-h10');
    expect(() => applyCommand(r, 'me', { type: 'addGame', requestId: 'b', gameId: 'g3', formatId: 'nassau', playerIds: ['p1', 'p2'], holeIds: back, at: T })).toThrow('Needs all 18 holes');
  });
});

describe('local backend', () => {
  it('Tee off twice makes one round; writes are serialised and watched', async () => {
    let i = 0;
    const b = new LocalBackend(new MemoryKV(), () => `id${i++}`);
    const me = await b.me();
    const d = draft({ createdBy: me.id, players: [{ id: 'p1', kind: 'member', name: 'Me', memberId: me.id, index: 10 }] });
    const [a, c] = await Promise.all([b.startRound(d), b.startRound(d)]);
    expect(a.id).toBe(c.id);
    expect(await b.rounds()).toHaveLength(1);
    const seen: number[] = [];
    b.watch('r1', (r) => seen.push(r.revision));
    await Promise.all([b.command('r1', sc('p1', 'harbor-h1', 4)), b.command('r1', sc('p1', 'harbor-h2', 5))]);
    const r = (await b.round('r1'))!;
    expect([r.scores.p1!['harbor-h1']!.gross, r.scores.p1!['harbor-h2']!.gross]).toEqual([4, 5]);
    expect(seen).toEqual([2, 3]);
    expect((await b.rounds())[0]).toMatchObject({ scored: 2, holes: 18, courseName: 'Harbor Links' });
  });
});

describe('outbox', () => {
  it('keeps order, stops on network failure, sets aside rejections, dedupes', async () => {
    const ob = new Outbox<{ requestId: string; v: number }>(new MemoryKV());
    for (const v of [1, 2, 3]) await ob.enqueue('r1', { requestId: `k${v}`, v }, T);
    await ob.enqueue('r1', { requestId: 'k2', v: 2 }, T);
    expect((await ob.pending()).map((q) => q.command.v)).toEqual([1, 2, 3]);
    const sent: number[] = [];
    let online = false;
    const send = async (q: { command: { v: number } }) => {
      if (!online) throw new Error('offline');
      if (q.command.v === 2) return { ok: false as const, retry: false, code: 'stale', reason: 'changed on another device' };
      sent.push(q.command.v); return { ok: true as const };
    };
    expect(await ob.flush(send)).toMatchObject({ sent: 0, empty: false, stoppedOn: 'network' });
    expect((await ob.pending())[0]!.tries).toBe(1);
    online = true;
    expect(await ob.flush(send)).toMatchObject({ sent: 2, empty: true });
    expect(sent).toEqual([1, 3]);
    expect((await ob.rejected()).map((x) => [x.command.v, x.code])).toEqual([[2, 'stale']]);
    await ob.enqueue('r1', { requestId: 'k9', v: 9 }, T);
    expect((await ob.pending())[0]!.seq).toBe(4); // numbering never reuses a sequence
  });
});

// A made-up course whose 18th is a two-way hole (4 or 5), rated both ways: par 71 at 70.8 / 137, par 72 at 71.0 / 138.
describe('two-way hole that changes the rating', () => {
  const holes = harbor.holes.map((h) => (h.number === 18 ? { ...h, par: 4, altPar: 5 } : h));
  const tee = { teeId: 'tw', name: 'Blue', holes: 18 as const, rating: 70.8, slope: 137, par: 71, long: { rating: 71.0, slope: 138, par: 72 } };
  const twoWay: LayoutSnapshot = { layoutId: 'tw', version: 1, courseName: 'Two Way Links', holes, tee };
  const d = (over: Partial<RoundDraft> = {}) => draft({ layout: twoWay, players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 17.9 }], ...over });
  const h18 = 'harbor-h18';

  it('uses the second rating only when the hole plays long', () => {
    const short = holes.map((h) => (h.id === h18 ? { ...h, par: 4 } : h));
    const long = holes.map((h) => (h.id === h18 ? { ...h, par: 5 } : h));
    expect(ratingFor(tee, short)).toMatchObject({ rating: 70.8, slope: 137, par: 71 });
    expect(ratingFor(tee, long)).toMatchObject({ rating: 71.0, slope: 138, par: 72 });
    expect(ratingFor(tee, long.slice(0, 9))).toMatchObject({ rating: 70.8 }); // the front nine has no two-way hole
    expect(ratingFor({ ...tee, long: null }, long)).toMatchObject({ rating: 70.8 }); // no second rating published
  });
  it('par 4: 17.9 x 137/113 + (70.8 - 71) = 21.50, so 22; par 5: 17.9 x 138/113 + (71.0 - 72) = 20.86, so 21', () => {
    expect(startRound(d({ parChoices: { [h18]: 4 } })).participants[0]!.courseHandicap).toBe(22);
    expect(startRound(d({ parChoices: { [h18]: 5 } })).participants[0]!.courseHandicap).toBe(21);
  });
  it('nine holes: the back nine takes half of whichever 18-hole value applies (10.43 -> 10, 10.75 -> 11)', () => {
    expect(startRound(d({ scope: 'back', parChoices: { [h18]: 5 } })).participants[0]!.courseHandicap).toBe(10);
    expect(startRound(d({ scope: 'back', parChoices: { [h18]: 4 } })).participants[0]!.courseHandicap).toBe(11);
    expect(startRound(d({ scope: 'front' })).participants[0]!.courseHandicap).toBe(11); // no choice needed
  });
  it('the choice is needed before tee off, because it changes the rating', () => {
    expect(checkDraft(d())).toEqual([{ field: 'course', message: 'Say whether hole 18 plays as par 4 or par 5 today. It changes the course rating.' }]);
    expect(() => startRound(d())).toThrow(RoundError);
    // Without a second rating, "Don't know" is still allowed.
    expect(checkDraft(d({ layout: { ...twoWay, tee: { ...tee, long: null } } }))).toEqual([]);
  });
  it('a head-to-head match uses the rating that matches how the hole was played', () => {
    const side = (par: number) => { const r = startRound(d({ parChoices: { [h18]: par } })); return { layout: { ...r.layout, holes: r.holes }, index: 17.9, allowancePct: 100 }; };
    expect(planMatch(side(5), side(4))).toMatchObject({ handicapA: 21, handicapB: 22 });
  });
  it('changing the par during the round moves the course handicap with it', () => {
    const r = startRound(d({ parChoices: { [h18]: 4 } }));
    const r2 = choosePar(r, 'me', { requestId: 'c1', holeId: h18, par: 5, at: T });
    expect(r2.participants[0]!.courseHandicap).toBe(21);
    expect(choosePar(r2, 'me', { requestId: 'c2', holeId: h18, par: 4, at: T }).participants[0]!.courseHandicap).toBe(22);
  });
});


describe('Snake required putts', () => {
  it('requires putts only for game players and scoped holes; zero is valid; ordinary rounds are unchanged', () => {
    let r = startRound(draft({ games: [{ id: 'snake', formatId: 'snake', playerIds: ['p1', 'p2'], holeIds: ['harbor-h1'] }] }));
    expect(finishReview(r).missingPutts.map(p => p.holes)).toEqual([[1],[1]]);
    r = applyCommand(r,'me',sc('p1','harbor-h1',4));
    r = applyCommand(r,'me',sc('p2','harbor-h1',5));
    expect(nextHole(r).number).toBe(1);
    expect(() => applyCommand(r,'me',{type:'status',requestId:'fin',status:'finished',at:T})).toThrow('Enter putts');
    r = applyCommand(r,'me',sc('p1','harbor-h1',4,{putts:0}));
    r = applyCommand(r,'me',sc('p2','harbor-h1',5,{putts:3}));
    expect(finishReview(r).missingPutts).toEqual([]);
    expect(applyCommand(r,'me',{type:'status',requestId:'fin',status:'finished',at:T}).status).toBe('finished');
  });
  it('requires the last-putter decision when both have three putts', () => {
    let r = startRound(draft({ games: [{ id: 'snake', formatId: 'snake', playerIds: ['p1','p2'], holeIds: ['harbor-h1'] }] }));
    r = applyCommand(r,'me',sc('p1','harbor-h1',5,{putts:3}));
    r = applyCommand(r,'me',sc('p2','harbor-h1',5,{putts:3}));
    expect(finishReview(r).unresolvedSnake).toBe(true);
    expect(() => applyCommand(r,'me',{type:'status',requestId:'fin',status:'finished',at:T})).toThrow('Resolve who putted last');
  });
});
