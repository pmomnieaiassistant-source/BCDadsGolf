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
