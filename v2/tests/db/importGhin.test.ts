// The GHIN import: the converter's output through the same SQL the job runs, on real Postgres. Made-up rounds only.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript script
import { convert, roundId } from '../../scripts/ghin-import.mjs';
import { as, freshDb, hasPg, rows, user } from './pg';

const CSV = `played_on,course,tees,side,holes,holes_played,gross,course_rating,slope,differential,index_before,pars,stroke_index,scores,putts,fairways,greens,source,source_ref
2026-04-14,Sample Links,Blue,back,9,9,46,35.3,123,9.8,20.4,,,,,,,ghin,111
2026-04-21,Sample Links,White,front,9,9,47,34.1,121,12.0,20.2,,,,,,,ghin,222
2026-05-08,Harbor Hills,Blue 72,all,18,14,96,71.0,138,20.5,20.2,,,,,,,ghin,333`;
const SQL = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'db', 'ops', 'import-ghin.sql'), 'utf8');

describe('GHIN converter', () => {
  it('makes adjusted totals with stable ids, notes the nine and partial rounds, and one index entry per change', () => {
    const out = convert(CSV);
    expect(out.rounds).toHaveLength(3);
    expect(out.rounds[0]).toEqual({ id: roundId('111'), playDate: '2026-04-14', courseName: 'Sample Links', teeName: 'Blue', holesCount: 9, kind: 'total', total: 46, totalKind: 'adjusted', indexAtPlay: 20.4, source: 'handicap_service', sourceNote: 'GHIN · back nine', sourceRef: '111' });
    expect(out.rounds[2].sourceNote).toBe('GHIN · 14 of 18 holes played');
    expect(out.index).toEqual([{ index: 20.4, effectiveOn: '2026-04-14' }, { index: 20.2, effectiveOn: '2026-04-21' }]);
    expect(roundId('111')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(() => convert(CSV.replace(',ghin,222', ',ghin,111'))).toThrow('appears twice');
    expect(() => convert(CSV.replace(',46,', ',4,'))).toThrow('total out of range');
  });

  it('the real export converts cleanly', () => {
    const out = convert(fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'data', 'rounds', 'paul-ghin.csv'), 'utf8'));
    expect(out.rounds).toHaveLength(37);
    expect(out.index.at(-1)).toEqual({ index: 17.9, effectiveOn: '2026-11-18' });
  });
});

describe.skipIf(!hasPg)('GHIN import into the database', () => {
  it('saves the rounds as the owner through the normal checks, and running it twice changes nothing', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    const data = JSON.stringify(convert(CSV)).replace(/'/g, "''");
    const run = async () => { await db.exec('begin'); await db.exec(SQL.replace(/\(:'data'\)/g, `('${data}')`)); await db.exec('commit'); };
    await run(); await run();
    const mine = await as(db, owner, () => rows<{ x: Array<{ sourceRef: string; totalKind: string; indexAtPlay: number }> }>(db, 'select press.my_imports() x'));
    expect(mine[0]!.x.map((r) => r.sourceRef).sort()).toEqual(['111', '222', '333']);
    expect(mine[0]!.x.every((r) => r.totalKind === 'adjusted')).toBe(true);
    const hist = await as(db, owner, () => rows<{ x: Array<{ index: number; source: string }> }>(db, 'select press.my_index_history() x'));
    expect(hist[0]!.x.map((h) => [Number(h.index), h.source])).toEqual([[20.2, 'import'], [20.4, 'import']]);
    expect(await rows(db, 'select count(*)::int n from press.past_rounds')).toEqual([{ n: 3 }]); // twice run, three rounds
  });
});

// Hole by hole: a library course of 18 (pars 4 4 3 4 4 5 4 3 4 twice) and a nine-hole course (all par 4), both made up.
const PARS9 = '4 4 3 4 4 5 4 3 4';
const HOLES_CSV = `played_on,course,tees,side,holes,holes_played,gross,course_rating,slope,differential,index_before,pars,stroke_index,scores,putts,fairways,greens,source,source_ref
2026-05-01,Sample Links,Blue,back,9,9,46,35.3,123,9.8,20.4,${PARS9},,4 5 3 5 5 7 7 4 6,,,,ghin,444
2026-05-02,Meadow Nine,Green,front,9,9,40,33.0,110,8.0,20.4,4 4 4 4 4 4 4 4 4,,4 5 4 5 4 4 5 5 4,,,,ghin,555
2026-05-03,Sample Links,Blue,front,9,9,46,35.3,123,9.8,20.4,4 4 3 4 4 5 4 4 4,,4 5 3 5 5 7 7 4 6,,,,ghin,666
2026-05-04,Sample Links,1,all,18,18,92,70.6,123,9.8,20.4,${PARS9} ${PARS9},,4 5 3 5 5 7 7 4 6 4 5 3 5 5 7 7 4 6,,,,ghin,777
2026-05-05,Sample Links,Blue,all,18,14,90,70.6,123,9.8,20.4,${PARS9} ${PARS9},,4 5 3 5 5 7 7 4 6 4 5 3 5 - - - - -,,,,ghin,888`;

describe('GHIN converter: hole by hole', () => {
  it('keeps the card when every hole was played and the holes add up to the posted score', () => {
    const r = convert(HOLES_CSV).rounds;
    expect(r[0].card).toEqual({ tee: 'Blue', side: 'back', pars: [4, 4, 3, 4, 4, 5, 4, 3, 4], scores: [4, 5, 3, 5, 5, 7, 7, 4, 6] });
    expect(r[3].card.tee).toBe('Tee 1'); // GHIN's "1" is the library's "Tee 1"
    expect(r[4].card).toBeUndefined(); // 14 of 18 played: stays a total
    expect(convert(HOLES_CSV.replace(',46,35.3,123,9.8,20.4,4 4 3', ',47,35.3,123,9.8,20.4,4 4 3')).rounds[0].card).toBeUndefined(); // does not add up
  });
});

describe.skipIf(!hasPg)('GHIN import hole by hole', () => {
  it('saves matching rounds hole by hole (a nine of eighteen keeps its nine), the rest as totals, and the ghost pool lists them all', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    const q = <T,>(sql: string, args: unknown[] = []) => as(db, owner, () => rows<T>(db, sql, args));
    const p9 = [4, 4, 3, 4, 4, 5, 4, 3, 4];
    const card18 = Array.from({ length: 18 }, (_, i) => ({ id: `s${i + 1}`, number: i + 1, par: p9[i % 9], si: i + 1 }));
    const sl = (await q<{ c: string }>(`select press.add_course('Sample Links', 'Coast') c`))[0]!.c;
    await q(`select press.save_layout($1, 'Blue', $2::jsonb, 70.6, 123)`, [sl, JSON.stringify(card18)]);
    await q(`select press.save_layout($1, 'Tee 1', $2::jsonb, 70.6, 123)`, [sl, JSON.stringify(card18)]);
    const mn = (await q<{ c: string }>(`select press.add_course('Meadow Nine', 'Field') c`))[0]!.c;
    await q(`select press.save_layout($1, 'Green', $2::jsonb, 33.0, 110)`, [mn, JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ id: `m${i + 1}`, number: i + 1, par: 4, si: i + 1 })))]);
    const run = async (csv: string) => { const data = JSON.stringify(convert(csv)).replace(/'/g, "''"); await db.exec('begin'); await db.exec(SQL.replace(/\(:'data'\)/g, `('${data}')`)); await db.exec('commit'); };
    // An earlier import kept 444 as a total only; importing again with its holes turns it into the hole-by-hole round.
    await run(HOLES_CSV.split('\n').slice(0, 2).join('\n').replace(PARS9 + ',,4 5 3 5 5 7 7 4 6', ',,'));
    await run(HOLES_CSV); await run(HOLES_CSV);
    type Imp = { sourceRef: string; kind: string; holesCount: number; totalKind: string; scoreTotal: number; holes: Array<{ id: string }> | null; gross: Record<string, number> | null };
    const mine = (await q<{ x: Imp[] }>('select press.my_imports() x'))[0]!.x;
    const by = Object.fromEntries(mine.map((r) => [r.sourceRef, r]));
    expect(mine).toHaveLength(5);
    expect(by['444']).toMatchObject({ kind: 'holes', holesCount: 9, totalKind: 'adjusted', scoreTotal: 46 });
    expect(by['444']!.holes!.map((h) => h.id)).toEqual(['s10', 's11', 's12', 's13', 's14', 's15', 's16', 's17', 's18']); // the back nine
    expect(by['444']!.gross).toMatchObject({ s10: 4, s15: 7, s18: 6 });
    expect(by['555']).toMatchObject({ kind: 'holes', holesCount: 9, scoreTotal: 40 });
    expect(by['666']).toMatchObject({ kind: 'total', scoreTotal: 46 }); // pars differ from the library: kept as a total
    expect(by['777']).toMatchObject({ kind: 'holes', holesCount: 18, scoreTotal: 92 });
    expect(by['888']).toMatchObject({ kind: 'total', scoreTotal: 90 }); // part of the round: kept as a total
    const pool = (await q<{ x: Array<{ id: string; source: string; holes: unknown[] }> }>('select press.ghost_rounds_all() x'))[0]!.x;
    expect(pool.filter((r) => r.source === 'import_holes')).toHaveLength(3);
    expect(pool.filter((r) => r.source === 'total_only').map((r) => r.holes.length)).toEqual([0, 0]); // listed, with no holes
  });

  it('only a handicap service may give adjusted hole scores, and a nine of eighteen must say which nine', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    const q = <T,>(sql: string, args: unknown[] = []) => as(db, owner, () => rows<T>(db, sql, args));
    const card18 = Array.from({ length: 18 }, (_, i) => ({ id: `s${i + 1}`, number: i + 1, par: 4, si: i + 1 }));
    const sl = (await q<{ c: string }>(`select press.add_course('Sample Links', 'Coast') c`))[0]!.c;
    const lid = (await q<{ l: string }>(`select press.save_layout($1, 'Blue', $2::jsonb, 70.6, 123) l`, [sl, JSON.stringify(card18)]))[0]!.l;
    const base = { playDate: '2026-05-01', courseName: 'Sample Links', teeName: 'Blue', holesCount: 9, kind: 'holes', layoutId: lid, gross: { s1: 4 }, indexAtPlay: 20 };
    const save = (p: object) => q(`select press.save_import($1::jsonb)`, [JSON.stringify(p)]);
    await expect(save({ ...base, id: '74000000-0000-4000-8000-000000000001', totalKind: 'adjusted', side: 'front', source: 'paper', sourceNote: 'club card' })).rejects.toThrow('Hole scores are the strokes taken.');
    await expect(save({ ...base, id: '74000000-0000-4000-8000-000000000002', totalKind: 'gross', source: 'paper', sourceNote: 'club card' })).rejects.toThrow('Say which nine was played.');
    await save({ ...base, id: '74000000-0000-4000-8000-000000000003', totalKind: 'gross', side: 'front', source: 'paper', sourceNote: 'club card' });
    await expect(save({ ...base, id: '74000000-0000-4000-8000-000000000004', totalKind: 'gross', side: 'back', gross: { s1: 4 }, source: 'paper', sourceNote: 'club card' })).rejects.toThrow('not on this card');
    await expect(rows(db, `update press.past_rounds set total_kind = 'adjusted' where id = '74000000-0000-4000-8000-000000000003'`)).rejects.toThrow(/adjusted_holes_from_service/);
  });
});
