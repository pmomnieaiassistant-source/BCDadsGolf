import { describe, expect, it } from 'vitest';
import { harbor } from '../../src/domain/fixtures/courses';
import { COURSES } from '../../src/domain/fixtures/library';
import { checkDraft, finishReview, gameResult, nextHole, participantSummary, RoundError, startRound, type RoundDraft } from '../../src/domain/round/round';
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
