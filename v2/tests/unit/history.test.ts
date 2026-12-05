import { describe, expect, it } from 'vitest';
import { harbor, harborHoles, HARBOR_PARS, HARBOR_SI } from '../../src/domain/fixtures/courses';
import { blankForm, formToCard, resize, rowProblems } from '../../src/domain/courses/editor';
import { checkImport, duplicateOf, filterHistory, finishImport, fromImport, fromRound, indexTimeline, personalStats, type ImportDraft } from '../../src/domain/history/history';
import { cleanNote, notesByHole, upsertNote, NOTE_MAX } from '../../src/domain/journal/journal';
import { feedItem, lineText, orderFeed } from '../../src/domain/feed/feed';
import { setScore, setStatus, startRound } from '../../src/domain/round/round';
import { chooseGhost } from '../../src/domain/ghost/ghost';

const T = '2026-12-04T15:00:00Z';
const TODAY = '2026-12-04';

describe('course editor', () => {
  const filled = () => {
    const f = blankForm(18);
    f.name = '  Sample   Heath '; f.teeName = 'White'; f.rating = '70.4'; f.slope = '126';
    f.rows = HARBOR_PARS.map((p, i) => ({ par: String(p), si: String(HARBOR_SI[i]), yards: '' }));
    return f;
  };
  it('makes a card from a complete form, tidying the name', () => {
    const { card, problems } = formToCard(filled());
    expect(problems).toEqual([]);
    expect(card!.name).toBe('Sample Heath');
    expect(card!.holes).toHaveLength(18);
    expect(card!.holes[0]).toEqual({ id: 'h1', number: 1, par: 4, si: 7, yards: null });
  });
  it('flags missing values by row instead of guessing them', () => {
    const f = filled(); f.rows[3] = { par: '', si: '', yards: 'x' };
    const { card, problems } = formToCard(f);
    expect(card).toBeNull();
    expect(rowProblems(problems).get(3)).toEqual(['Hole 4: par is missing.', 'Hole 4: handicap ranking is missing.', 'Hole 4: yards must be a whole number.']);
  });
  it('catches a repeated handicap ranking', () => {
    const f = filled(); f.rows[1]!.si = f.rows[0]!.si;
    expect(formToCard(f).problems.map((p) => p.message)).toContain('Handicap ranking 7 appears twice.');
  });
  it('rating and slope go together; blank both makes an unrated card', () => {
    const f = filled(); f.slope = '';
    expect(formToCard(f).problems[0]!.message).toMatch(/both/);
    f.rating = '';
    expect(formToCard(f).card).toMatchObject({ rating: null, slope: null });
  });
  it('checks the rating against the number of holes', () => {
    const f = resize(filled(), 9); f.rating = '70.4';
    f.rows = f.rows.map((r, i) => ({ ...r, si: String(i + 1) }));
    expect(formToCard(f).problems.map((p) => p.message)).toContain('Course rating looks wrong for 9 holes.');
  });
});

const draft = (over: Partial<ImportDraft> = {}): ImportDraft => ({
  id: 'i1', playDate: '2026-06-01', courseName: 'Harbor Links', teeName: 'Blue', layoutId: 'harbor', holesCount: 18, kind: 'total', holes: null, gross: null,
  total: 88, totalKind: 'gross', indexAtPlay: 14.2, source: 'paper', sourceNote: 'Club card', sourceRef: null, ...over,
});

describe('round import', () => {
  it('accepts a total-only round and says what is wrong otherwise', () => {
    expect(checkImport(draft(), TODAY)).toEqual([]);
    expect(checkImport(draft({ playDate: '2026-12-05' }), TODAY)[0]!.message).toBe('The date cannot be in the future.');
    expect(checkImport(draft({ playDate: '2026-02-30' }), TODAY)[0]!.field).toBe('playDate');
    expect(checkImport(draft({ total: 30 }), TODAY)[0]!.message).toBe('A 18-hole total is from 40 to 220.');
    expect(checkImport(draft({ total: null }), TODAY)[0]!.message).toBe('Enter the total score.');
    expect(checkImport(draft({ sourceNote: ' ' }), TODAY)[0]!.field).toBe('sourceNote');
  });
  it('hole by hole needs a library card; partial rounds are kept but marked incomplete', () => {
    expect(checkImport(draft({ kind: 'holes', layoutId: null }), TODAY)[0]!.field).toBe('holes');
    const g = Object.fromEntries(harborHoles.slice(0, 9).map((h) => [h.id, h.par + 1]));
    const d = draft({ kind: 'holes', holes: harborHoles, gross: g, total: null });
    expect(checkImport(d, TODAY)).toEqual([]);
    const saved = finishImport(d, T);
    expect(saved).toMatchObject({ scoreTotal: 45, complete: false, total: null });
    expect(checkImport(draft({ kind: 'holes', holes: harborHoles, gross: { [harborHoles[0]!.id]: 0 } }), TODAY)[0]!.message).toBe('Hole 1: a score is 1 to 20.');
  });
  it('spots duplicates: same record id, or same day, course and score', () => {
    const a = finishImport(draft({ id: 'a', sourceRef: 'X-1', source: 'other_app' }), T);
    expect(duplicateOf(draft({ id: 'b', sourceRef: 'x-1', source: 'other_app', total: 90 }), [a])).toEqual({ kind: 'same', id: 'a' });
    expect(duplicateOf(draft({ id: 'b', courseName: 'harbor links' }), [a])).toEqual({ kind: 'maybe', id: 'a' });
    expect(duplicateOf(draft({ id: 'b', total: 89 }), [a])).toBeNull();
    expect(duplicateOf(draft({ id: 'a' }), [a])).toBeNull(); // saving the same draft again is not a duplicate
  });
});

describe('personal stats', () => {
  const app = (() => {
    let r = startRound({ id: 'r1', createdBy: 'me', createdAt: T, playDate: '2026-11-01', timeZone: 'UTC', layout: harbor, scope: 'all', players: [{ id: 'p1', kind: 'member', name: 'Me', memberId: 'me', index: 14 }] });
    harborHoles.forEach((h, i) => { r = setScore(r, 'me', { requestId: `s${i}`, participantId: 'p1', holeId: h.id, patch: { gross: h.par + 1, putts: 2, teeDirection: h.par > 3 ? (i % 2 ? 'center' : 'left') : 'na' }, at: T }); });
    return setStatus(r, 'me', { requestId: 'f', status: 'finished', at: T });
  })();
  it('counts 18s and 9s apart, keeps adjusted totals and partial rounds out of averages', () => {
    const items = [
      fromRound(app, 'me')!,
      fromImport(finishImport(draft({ id: 'a', total: 86 }), T)),
      fromImport(finishImport(draft({ id: 'b', total: 80, totalKind: 'adjusted', sourceRef: 'g' }), T)),
      fromImport(finishImport(draft({ id: 'c', holesCount: 9, total: 44 }), T)),
      fromImport(finishImport(draft({ id: 'd', kind: 'holes', holes: harborHoles, gross: { [harborHoles[0]!.id]: 3 }, total: null }), T)),
    ];
    const s = personalStats(items);
    expect(s.eighteen).toMatchObject({ rounds: 3, average: 88, best: { gross: 86, id: 'a' } });
    expect(s.nine).toMatchObject({ rounds: 1, average: 44 });
    expect(s.partial).toBe(1);
    expect(s.adjustedOnly).toBe(1);
    // Stats only from holes that recorded them, with the count shown.
    expect(s.putts).toEqual({ perHole: 2, holes: 18 });
    expect(s.fairways.chances).toBe(14);
    expect(s.gir).toEqual({ pct: 0, known: 18 });
    expect(fromRound(app, 'someone-else')).toBeNull();
  });
  it('a hole-by-hole round with adjusted scores (from GHIN) is labelled adjusted and kept out of averages', () => {
    const gross = Object.fromEntries(harborHoles.map((h) => [h.id, h.par + 2]));
    const x = { ...finishImport(draft({ id: 'e', kind: 'holes', holes: harborHoles, gross, total: null }), T), totalKind: 'adjusted' as const, source: 'handicap_service' as const };
    const item = fromImport(x);
    expect(item).toMatchObject({ gross: null, adjusted: 108, holeScores: true, complete: true, toPar: 36 });
    const s = personalStats([item, fromImport(finishImport(draft({ id: 'a', total: 86 }), T))]);
    expect(s.eighteen).toMatchObject({ rounds: 2, average: 86 }); // counted as played, left out of the average
    expect(s.adjustedOnly).toBe(1);
  });
  it('filters by year and course, newest first', () => {
    const items = [fromImport(finishImport(draft({ id: 'a', playDate: '2025-05-01' }), T)), fromImport(finishImport(draft({ id: 'b', playDate: '2026-05-01', courseName: 'Pine Ridge' }), T)), fromRound(app, 'me')!];
    expect(filterHistory(items, { year: '2026' }).map((x) => x.id)).toEqual(['r1', 'b']);
    expect(filterHistory(items, { course: 'Harbor Links' }).map((x) => x.id)).toEqual(['r1', 'a']);
  });
  it('index timeline: newest date first, later record wins a tie', () => {
    const t = indexTimeline([{ index: 14, effectiveOn: '2026-01-01', source: 'self', recordedAt: '1' }, { index: 12.1, effectiveOn: '2026-06-01', source: 'self', recordedAt: '2' }, { index: 12.4, effectiveOn: '2026-06-01', source: 'self', recordedAt: '3' }]);
    expect(t.map((x) => x.index)).toEqual([12.4, 12.1, 14]);
  });
});

describe('journal', () => {
  it('keeps plain text, removes control characters, caps the length', () => {
    expect(cleanNote('  drove left\u0007\r\n\r\n\r\n\r\nthen chipped  ')).toBe('drove left \n\nthen chipped');
    expect(cleanNote('x'.repeat(NOTE_MAX + 50))).toHaveLength(NOTE_MAX);
  });
  it('editing keeps the first time; emptying removes; grouped by hole in playing order', () => {
    let l = upsertNote([], { id: 'n1', roundId: 'r', holeId: 'h2', text: 'a', createdAt: '1', updatedAt: '1' });
    l = upsertNote(l, { id: 'n1', roundId: 'r', holeId: 'h2', text: 'b', createdAt: '9', updatedAt: '9' });
    expect(l).toEqual([{ id: 'n1', roundId: 'r', holeId: 'h2', text: 'b', createdAt: '1', updatedAt: '9' }]);
    l = upsertNote(l, { id: 'n2', roundId: 'r', holeId: null, text: 'windy', createdAt: '2', updatedAt: '2' });
    l = upsertNote(l, { id: 'n3', roundId: 'r', holeId: 'h1', text: 'ok', createdAt: '3', updatedAt: '3' });
    expect(notesByHole(l, ['h1', 'h2']).map((g) => g.holeId)).toEqual([null, 'h1', 'h2']);
    expect(upsertNote(l, { id: 'n2', roundId: 'r', holeId: null, text: '   ', createdAt: '4', updatedAt: '4' }).map((x) => x.id)).toEqual(['n1', 'n3']);
  });
});

describe('feed', () => {
  it('a ghost shows only the holes everyone has scored, never its whole past card', () => {
    const past = { id: 'past', ownerId: 'kev', ownerName: 'Kev', playDate: '2025-07-01', layoutId: 'harbor', tee: harbor.tee, holes: harborHoles, indexAtPlay: 9, gross: Object.fromEntries(harborHoles.map((h) => [h.id, h.par])), statsCoverage: 0, source: 'app' as const, shareable: true };
    let r = startRound({ id: 'rg', createdBy: 'me', createdAt: T, playDate: TODAY, timeZone: 'UTC', layout: harbor, scope: 'all', visibility: 'club',
      players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 14 }, { id: 'g', kind: 'ghost', name: 'Kev', index: 9, ghost: chooseGhost([past], { kind: 'specific', roundId: 'past' }, 's', harborHoles) }] });
    harborHoles.slice(0, 2).forEach((h, i) => { r = setScore(r, 'me', { requestId: `s${i}`, participantId: 'p1', holeId: h.id, patch: { gross: h.par }, at: T }); });
    const f = feedItem(r, T)!;
    expect(f.lines[1]).toMatchObject({ ghost: true, played: 2, gross: 8 });
    expect(lineText(f.lines[1]!, 18, false)).toBe('Thru 2, E');
  });
  const base = startRound({ id: 'r1', createdBy: 'me', createdAt: T, playDate: TODAY, timeZone: 'UTC', layout: harbor, scope: 'all', visibility: 'club', players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: 14 }, { id: 'p2', kind: 'guest', name: 'Gus', index: null }] });
  it('shows thru and to par while live, and leaves private rounds out', () => {
    let r = base;
    harborHoles.slice(0, 3).forEach((h, i) => { r = setScore(r, 'me', { requestId: `s${i}`, participantId: 'p1', holeId: h.id, patch: { gross: h.par + (i === 0 ? 1 : 0) }, at: T }); });
    const f = feedItem(r, T)!;
    expect(lineText(f.lines[0]!, 18, false)).toBe('Thru 3, +1');
    expect(lineText(f.lines[1]!, 18, false)).toBe('Not started');
    expect(feedItem({ ...r, visibility: 'private' }, T)).toBeNull();
  });
  it('a finished full card reads as total and to par; live rounds come first', () => {
    let r = base;
    harborHoles.forEach((h, i) => { r = setScore(r, 'me', { requestId: `s${i}`, participantId: 'p1', holeId: h.id, patch: { gross: h.par }, at: T }); });
    r = setStatus(r, 'me', { requestId: 'f', status: 'finished', at: T });
    const done = feedItem(r, '2026-12-04T18:00:00Z')!;
    expect(lineText(done.lines[0]!, 18, true)).toBe('72 (E)');
    const live = feedItem({ ...base, id: 'r2' }, '2026-12-04T10:00:00Z')!;
    expect(orderFeed([done, live]).map((x) => x.roundId)).toEqual(['r2', 'r1']);
  });
});
