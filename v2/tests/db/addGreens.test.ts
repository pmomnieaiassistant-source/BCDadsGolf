// Loading the club's greens: the job's SQL accepts a waiting proposal for the same green, adds the rest as accepted
// revisions with the owner as reviewer, audits each one, leaves an accepted green alone, and adds nothing the second time.
// Green positions come from OpenStreetMap (public); no member data here.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript script
import { convert } from '../../scripts/courses-import.mjs';
import { as, freshDb, hasPg, rows, user } from './pg';

const root = path.join(import.meta.dirname, '..', '..', '..', 'data');
const COURSES = fs.readFileSync(path.join(root, 'courses', 'courses.json'), 'utf8');
const GREENS = JSON.parse(fs.readFileSync(path.join(root, 'course-geometry', 'club-greens.json'), 'utf8')) as { courses: Array<{ name: string; holes: Array<{ hole: number; body: { green: { center: { lat: number; lng: number } } } }> }> };
const ops = (f: string) => fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'db', 'ops', f), 'utf8');
const sql = (text: string, data: unknown) => text.replace(/:'data'/g, `'${JSON.stringify(data).replace(/'/g, "''")}'`);
const total = GREENS.courses.reduce((a, c) => a + c.holes.length, 0);

describe.skipIf(!hasPg)('loading the club greens', () => {
  it('accepts the matching proposal, adds the rest as accepted, audits each, and is safe to run twice', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    await db.exec('begin'); await db.exec(sql(ops('add-courses.sql'), convert(COURSES))); await db.exec('commit');
    const course = async (name: string) => (await rows<{ id: string }>(db, 'select id from press.courses where name = $1', [name]))[0]!.id;
    const mid = (await rows<{ id: string }>(db, 'select id from press.members'))[0]!.id;
    const chatham = await course('Chatham Seaside Links');
    const brook = await course('Brookline Golf Course');
    const green = (name: string, n: number) => GREENS.courses.find((c) => c.name === name)!.holes.find((h) => h.hole === n)!.body;
    const plant = async (id: string, cid: string, n: number, body: unknown, state: 'proposed' | 'accepted') =>
      rows(db, `insert into press.course_geometry (id, course_id, hole, version, body, provenance, state, proposed_by, reviewed_by, reviewed_at)
        values ($1, $2, $3, 1, $4::jsonb, '{"source":"import","reference":"pilot"}', $5, $6, case when $5 = 'accepted' then $6::uuid end, case when $5 = 'accepted' then now() end)`,
        [id, cid, n, JSON.stringify(body), state, mid]);
    // A pilot proposal 1 m from the file's green (accepted as it is), one 60 m away (left waiting, a new revision added),
    // and a green the club already accepted (left alone).
    const near = { ...green('Chatham Seaside Links', 1), green: { ...green('Chatham Seaside Links', 1).green, center: { lat: green('Chatham Seaside Links', 1).green.center.lat + 0.000009, lng: green('Chatham Seaside Links', 1).green.center.lng } } };
    const far = { ...green('Chatham Seaside Links', 2), green: { ...green('Chatham Seaside Links', 2).green, center: { lat: green('Chatham Seaside Links', 2).green.center.lat + 0.00054, lng: green('Chatham Seaside Links', 2).green.center.lng } } };
    await plant('20000000-0000-4000-8000-000000000001', chatham, 1, near, 'proposed');
    await plant('20000000-0000-4000-8000-000000000002', chatham, 2, far, 'proposed');
    await plant('20000000-0000-4000-8000-000000000003', brook, 1, green('Brookline Golf Course', 1), 'accepted');
    // Tees: an accepted green with no tees (gets a new revision with the file's tees), one with no tees that has since
    // moved 60 m (left alone), and one whose tees someone already set (left alone).
    const bare = (n: number) => { const { tees: _t, ...b } = green('Brookline Golf Course', n) as { tees?: unknown }; return b; };
    const moved = { ...bare(3), green: { ...green('Brookline Golf Course', 3).green, center: { lat: green('Brookline Golf Course', 3).green.center.lat + 0.00054, lng: green('Brookline Golf Course', 3).green.center.lng } } };
    const ownTees = { ...bare(4), tees: { Blue: green('Brookline Golf Course', 4).green.center } };
    await plant('20000000-0000-4000-8000-000000000004', brook, 2, bare(2), 'accepted');
    await plant('20000000-0000-4000-8000-000000000005', brook, 3, moved, 'accepted');
    await plant('20000000-0000-4000-8000-000000000006', brook, 4, ownTees, 'accepted');

    const run = async () => { await db.exec('begin'); await db.exec(sql(ops('add-greens.sql'), GREENS)); await db.exec('commit'); };
    await run();
    const state = async () => (await rows<{ accepted: number; proposed: number; audits: number }>(db,
      `select (select count(*) from press.course_geometry where state = 'accepted')::int accepted,
              (select count(*) from press.course_geometry where state = 'proposed')::int proposed,
              (select count(*) from press.audit where action = 'review_geometry')::int audits`))[0]!;
    expect(await state()).toEqual({ accepted: total + 1, proposed: 1, audits: total - 3 });
    const row = async (cid: string, n: number) => rows<{ id: string; version: number; state: string; reviewed_by: string | null; proposed_by: string; src: string }>(db,
      `select id, version, state, reviewed_by, proposed_by, provenance->>'source' src from press.course_geometry where course_id = $1 and hole = $2 order by version`, [cid, n]);
    expect(await row(chatham, 1)).toEqual([expect.objectContaining({ id: '20000000-0000-4000-8000-000000000001', version: 1, state: 'accepted', reviewed_by: mid })]);
    expect(await row(chatham, 2)).toEqual([expect.objectContaining({ version: 1, state: 'proposed' }), expect.objectContaining({ version: 2, state: 'accepted', reviewed_by: mid, proposed_by: mid, src: 'import' })]);
    expect(await row(brook, 1)).toEqual([expect.objectContaining({ id: '20000000-0000-4000-8000-000000000003', version: 1, state: 'accepted' })]);
    expect(await row(brook, 2)).toEqual([expect.objectContaining({ id: '20000000-0000-4000-8000-000000000004', version: 1, state: 'accepted' }), expect.objectContaining({ version: 2, state: 'accepted', reviewed_by: mid, src: 'import' })]);
    const bodies = async (cid: string, n: number) => (await rows<{ b: { green: unknown; tees?: unknown } }>(db, 'select body b from press.course_geometry where course_id = $1 and hole = $2 order by version', [cid, n])).map((r) => r.b);
    const [b1, b2] = await bodies(brook, 2);
    expect(b2!.green).toEqual(b1!.green);
    expect(b2!.tees).toEqual((green('Brookline Golf Course', 2) as { tees?: unknown }).tees);
    expect(await bodies(brook, 3)).toEqual([moved]);
    expect(await bodies(brook, 4)).toEqual([ownTees]);

    await run();
    expect(await state()).toEqual({ accepted: total + 1, proposed: 1, audits: total - 3 });

    // The members' view of the greens (once the switch is on) gives the file's middle for every hole.
    await rows(db, `update press.features set enabled = true where id = 'course_intel'`);
    const view = (await as(db, owner, () => rows<{ v: { holes: Array<{ hole: number; body: { green: { center: { lat: number } } } }> } }>(db, 'select press.course_geometry_view($1) v', [chatham])))[0]!.v;
    expect(view.holes.length).toBe(9);
    expect(view.holes.find((h) => h.hole === 2)!.body.green.center.lat).toBeCloseTo(green('Chatham Seaside Links', 2).green.center.lat, 6);
  });

  it('saves nothing when a green fails the checks', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    await db.exec('begin'); await db.exec(sql(ops('add-courses.sql'), convert(COURSES))); await db.exec('commit');
    const bad = { courses: [{ name: 'Chatham Seaside Links', holes: [{ hole: 1, body: { ...GREENS.courses[0]!.holes[0]!.body, hole: 1 } }, { hole: 2, body: { hole: 2, green: {} } }] }] };
    await db.exec('begin');
    await expect(db.exec(sql(ops('add-greens.sql'), bad))).rejects.toThrow(/failed the checks/);
    await db.exec('rollback');
    expect((await rows<{ n: number }>(db, 'select count(*)::int n from press.course_geometry'))[0]!.n).toBe(0);
  });
});
