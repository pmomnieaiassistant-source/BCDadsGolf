// Adding courses from data/courses: every card passes the app's own checks, and the job's SQL adds them as the owner
// through the normal course functions, once. Course scorecards are public; no member data here.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript script
import { convert } from '../../scripts/courses-import.mjs';
import { validateHoles, validateTee } from '../../src/domain/golf/layout';
import { teeOf } from '../../src/domain/courses/editor';
import { as, freshDb, hasPg, rows, user } from './pg';

const DATA = fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'data', 'courses', 'courses.json'), 'utf8');
const SQL = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'db', 'ops', 'add-courses.sql'), 'utf8');
type Card = { tee: string; holes: Array<{ id: string; number: number; par: number; si: number; yards: number }>; rating: number | null; slope: number | null };

describe('the course file', () => {
  const out = convert(DATA) as { courses: Array<{ name: string; place: string; tees: Card[] }> };
  it('every card passes the course editor’s checks', () => {
    expect(out.courses.map((c) => c.name)).toEqual(['Chatham Seaside Links', 'Brookline Golf Course', 'Eastward Ho!', 'Ocean Edge Golf Club', 'Myopia Hunt Club', 'Black Rock Country Club', 'Wellesley Country Club', 'Biltmore Golf Course', 'Doylestown Country Club', 'Dedham Country & Polo Club', 'The Country Club', 'Charles River Country Club', 'Brae Burn Country Club']);
    for (const c of out.courses) for (const t of c.tees) {
      expect(validateHoles(t.holes), `${c.name} ${t.tee}`).toEqual([]);
      expect(validateTee(teeOf('x', t.tee, t.holes, t.rating, t.slope)), `${c.name} ${t.tee}`).toEqual([]);
      expect(t.holes.every((h) => h.yards >= 40 && h.yards <= 800)).toBe(true);
    }
  });
  it('matches the pars, stroke indexes and ratings in the owner’s GHIN rounds', () => {
    const tee = (course: string, name: string) => out.courses.find((c) => c.name === course)!.tees.find((t) => t.tee === name)!;
    const pars = (t: Card) => t.holes.map((h) => h.par).join(' ');
    const sis = (t: Card) => t.holes.map((h) => h.si).join(' ');
    expect(pars(tee('Eastward Ho!', 'Blue (par 72)'))).toBe('4 4 4 3 5 4 3 4 4 3 5 4 4 4 3 4 5 5');
    expect(sis(tee('Eastward Ho!', 'Blue'))).toBe('3 9 13 17 7 1 15 11 5 16 4 8 14 12 18 2 10 6');
    expect(tee('Eastward Ho!', 'Black (par 72)')).toMatchObject({ rating: 73.2, slope: 144 });
    expect(sis(tee('Black Rock Country Club', 'Tee 1'))).toBe('11 17 3 13 1 5 9 7 15 16 8 14 12 6 18 2 10 4');
    expect(sis(tee('Myopia Hunt Club', 'Red'))).toBe('16 14 8 4 2 12 6 10 18 3 15 1 5 11 13 17 9 7');
    expect(pars(tee('Brookline Golf Course', 'Blue'))).toBe('4 4 3 4 3 5 4 4 4 4 4 3 4 4 5 4 3 4');
    expect(tee('Chatham Seaside Links', 'Black')).toMatchObject({ rating: 31.2, slope: 103 });
    expect(sis(tee('Chatham Seaside Links', 'Black'))).toBe('4 5 9 7 1 6 3 8 2');
    expect(out.courses.every((c) => c.tees.every((t) => t.holes.every((h) => h.yards > 0)))).toBe(true); // every tee has its yardages
    expect(pars(tee('Wellesley Country Club', 'Blue')).split(' ').reduce((a, b) => a + Number(b), 0)).toBe(71);
  });
});

describe.skipIf(!hasPg)('adding the courses to the database', () => {
  it('adds every course and tee as the owner, unchecked, and running it again adds nothing', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    const data = JSON.stringify(convert(DATA)).replace(/'/g, "''");
    const run = async () => { await db.exec('begin'); await db.exec(SQL.replace(/:'data'/g, `'${data}'`)); await db.exec('commit'); };
    await run();
    const count = async () => (await rows<{ c: number; l: number; u: number }>(db, 'select (select count(*) from press.courses)::int c, (select count(*) from press.layouts)::int l, (select count(*) from press.courses where verified)::int u'))[0];
    const tees = convert(DATA).courses.reduce((a: number, c: { tees: unknown[] }) => a + c.tees.length, 0);
    expect(await count()).toEqual({ c: 13, l: tees, u: 0 });
    await run();
    expect(await count()).toEqual({ c: 13, l: tees, u: 0 });
    const t1 = (await rows<{ rating: string; slope: number; par: number; holes_count: number }>(db, `select l.rating, l.slope, l.par, l.holes_count from press.layouts l join press.courses c on c.id = l.course_id where c.name = 'Black Rock Country Club' and l.tee_name = 'Tee 1'`))[0]!;
    expect(t1).toMatchObject({ slope: 143, par: 71, holes_count: 18 });
    expect(Number(t1.rating)).toBe(73.5);
    const by = (await rows<{ n: number }>(db, `select count(*)::int n from press.courses c join press.members m on m.id = c.created_by where m.role = 'owner'`))[0]!.n;
    expect(by).toBe(13);
  });
});
