import { describe, expect, it } from 'vitest';
import { MemoryKV } from '../../src/data/kv';
import { LocalBackend } from '../../src/data/local';
import { harbor, harborHoles } from '../../src/domain/fixtures/courses';
import type { ImportDraft } from '../../src/domain/history/history';

let n = 0;
const api = async () => { const kv = new MemoryKV(); await kv.set('me', JSON.stringify({ id: 'me', name: 'Ann', index: null })); return new LocalBackend(kv, () => `id-${n++}`); };
const imp = (over: Partial<ImportDraft> = {}): ImportDraft => ({ id: 'i1', playDate: '2026-05-01', courseName: 'Harbor Links', teeName: 'Blue', layoutId: null, holesCount: 18, kind: 'total', holes: null, gross: null, total: 90, totalKind: 'gross', indexAtPlay: null, source: 'paper', sourceNote: 'Card', sourceRef: null, ...over });

describe('LocalBackend: courses, imports, journal, index history, feed', () => {
  it('adds a course; refuses a duplicate name and changes to the sample courses; same tees again is a corrected card', async () => {
    const a = await api();
    const c = await a.addCourse({ name: 'Sample Heath', place: '', teeName: 'White', holes: harborHoles, rating: 70.2, slope: 126 });
    expect(c).toMatchObject({ name: 'Sample Heath', verified: false });
    expect(c.tees[0]).toMatchObject({ unrated: false, tee: { rating: 70.2, slope: 126, par: 72 } });
    expect((await a.courses()).map((x) => x.name)).toContain('Sample Heath');
    await expect(a.addCourse({ name: 'sample heath', place: '', teeName: 'Red', holes: harborHoles, rating: null, slope: null })).rejects.toThrow('already in the library');
    await expect(a.addCourse({ courseId: 'harbor', name: '', place: '', teeName: 'Red', holes: harborHoles, rating: null, slope: null })).rejects.toThrow('sample courses');
    const v2 = await a.addCourse({ courseId: c.id, name: '', place: '', teeName: 'white', holes: harborHoles.map((h) => ({ ...h, yards: null })), rating: null, slope: null });
    expect(v2.tees).toHaveLength(1);
    expect(v2.tees[0]!.layoutId).toMatch(/-v2$/);
    expect(v2.tees[0]!.unrated).toBe(true);
  });
  it('imports: saved, edited in place, the same record refused, removed on request', async () => {
    const a = await api();
    await a.saveImport(imp());
    await a.saveImport(imp({ total: 91 }));
    expect((await a.imports()).map((x) => x.scoreTotal)).toEqual([91]);
    await a.saveImport(imp({ id: 'i2', source: 'other_app', sourceRef: 'A1' }));
    await expect(a.saveImport(imp({ id: 'i3', source: 'other_app', sourceRef: 'a1' }))).rejects.toThrow('already saved');
    await expect(a.saveImport(imp({ id: 'i4', total: 5 }))).rejects.toThrow('A 18-hole total');
    await a.removeImport('i2');
    expect((await a.imports()).map((x) => x.id)).toEqual(['i1']);
  });
  it('a hole-by-hole import on a library card can be a ghost; a total-only one cannot', async () => {
    const a = await api();
    await a.saveImport(imp({ id: 'h', kind: 'holes', layoutId: 'harbor:harbor-blue', holes: harborHoles, gross: Object.fromEntries(harborHoles.map((h) => [h.id, h.par])), total: null }));
    await a.saveImport(imp({ id: 't', layoutId: null }));
    expect((await a.ghostPool('harbor:harbor-blue')).map((g) => [g.id, g.source])).toEqual([['h', 'import_holes']]);
  });
  it('index history grows only when the index changes', async () => {
    const a = await api();
    await a.saveMe({ index: 14.2 }); await a.saveMe({ index: 14.2 }); await a.saveMe({ name: 'Ann B' }); await a.saveMe({ index: 13.9 });
    expect((await a.indexHistory()).map((x) => x.index)).toEqual([14.2, 13.9]);
  });
  it('journal notes need the round on this phone; the feed lists rounds here', async () => {
    const a = await api();
    const note = { id: 'n1', roundId: 'r1', holeId: null, text: 'Windy', createdAt: '1', updatedAt: '1' };
    await expect(a.saveNote(note)).rejects.toThrow('not on this phone');
    await a.startRound({ id: 'r1', createdBy: 'me', createdAt: '2026-06-01T10:00:00Z', playDate: '2026-06-01', timeZone: 'UTC', layout: harbor, scope: 'all', players: [{ id: 'p1', kind: 'member', name: 'Ann', memberId: 'me', index: null }] });
    expect(await a.saveNote(note)).toHaveLength(1);
    expect((await a.journal('r1'))[0]!.text).toBe('Windy');
    expect((await a.feed()).map((x) => [x.roundId, x.status])).toEqual([['r1', 'in_progress']]);
  });
});
