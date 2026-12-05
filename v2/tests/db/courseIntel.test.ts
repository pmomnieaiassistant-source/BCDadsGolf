// Course intelligence on real Postgres: the server switch, proposals checked by the server, the AI only proposing
// (and only through its own door), admin review once, saved revisions never changed, artwork kept apart from geometry.
import { beforeEach, describe, expect, it } from 'vitest';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2;
let db: PG, ids: Record<number, string>, mem: Record<number, string>, course: string;
const card = Array.from({ length: 9 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: 4, si: i + 1 }));
const q = <T = Record<string, unknown>>(who: number, sql: string, args: unknown[] = []) => as(db, ids[who]!, () => rows<T>(db, sql, args));
const one = async <T = unknown>(who: number, sql: string, args: unknown[] = []) => (await q<{ x: T }>(who, sql, args))[0]!.x;
const service = <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => as(db, null, () => rows<T>(db, sql, args), 'service_role');
const on = (...f: string[]) => rows(db, `update press.features set enabled = true where id = any($1::text[])`, [f]);
const uid = (n: number) => `72000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const C = { lat: 42.3, lng: -71.1 };
const geo = (hole: number, over: Record<string, unknown> = {}) => JSON.stringify({
  hole, tees: { Blue: { lat: 42.2969, lng: -71.1 } }, fairway: null, hazards: [{ kind: 'bunker', point: { lat: 42.2998, lng: -71.1001 }, outline: null, note: 'front left' }],
  green: { front: { lat: 42.29989, lng: -71.1 }, center: C, back: { lat: 42.30011, lng: -71.1 }, outline: null }, ...over,
});
const card1 = JSON.stringify({ source: 'scorecard', reference: 'club yardage book 2025' });
const propose = (who: number, id: number, hole: number, body = geo(hole), prov = card1) =>
  one<{ id: string; version: number; state: string }>(who, 'select press.propose_geometry($1, $2, $3, $4::jsonb, $5::jsonb) x', [uid(id), course, hole, body, prov]);
type View = { holes: Array<{ hole: number; version: number; provenance: { source: string } }>; waiting: Array<{ id: string; version: number; provenance: { source: string; task: string | null } }> | number };

describe.skipIf(!hasPg)('course intelligence', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test') };
    await service(`select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]);
    const t = (await q<{ token: string }>(OLIVE, 'select token from press.issue_invitation($1)', ['bob@example.test']))[0]!.token;
    mem = { [OLIVE]: (await q<{ id: string }>(OLIVE, 'select id from press.members'))[0]!.id, [BOB]: await one<string>(BOB, 'select press.redeem_invitation($1, $2) x', [t, 'Bob']) };
    course = await one<string>(OLIVE, `select press.add_course('Harbor Links', 'Coast') x`);
    await q(OLIVE, `select press.save_layout($1, 'Blue', $2::jsonb, 35.1, 120)`, [course, JSON.stringify(card)]);
  });

  it('is switched off on the server, and members cannot reach the tables', async () => {
    await expect(propose(BOB, 1, 1)).rejects.toThrow('switched off');
    await expect(q(BOB, 'select press.course_geometry_view($1)', [course])).rejects.toThrow('switched off');
    await expect(q(BOB, `select press.request_enrichment($1, $2, 'geometry')`, [uid(9), course])).rejects.toThrow('switched off');
    for (const t of ['course_geometry', 'course_assets', 'course_enrichment']) await expect(q(BOB, `select * from press.${t}`)).rejects.toThrow(/permission denied/i);
    await expect(q(BOB, 'select press.ai_propose_geometry($1, $2, $3, 1, $4::jsonb, $5::jsonb)', [mem[BOB], uid(1), course, geo(1), card1])).rejects.toThrow(/permission denied/i);
  });

  it('a member proposes, the server checks it, an admin decides once, and the newest accepted revision is in use', async () => {
    await on('course_intel');
    expect(await propose(BOB, 1, 3)).toEqual({ id: uid(1), version: 1, state: 'proposed' });
    expect(await propose(BOB, 1, 3)).toEqual({ id: uid(1), version: 1, state: 'proposed' }); // a retry adds nothing
    await expect(propose(BOB, 2, 10, geo(10))).rejects.toThrow('The hole number must be 1 to 9.'); // a 9-hole course
    await expect(propose(BOB, 2, 3, geo(4))).rejects.toThrow('The hole number must be 1 to 9.'); // body says another hole
    await expect(propose(BOB, 2, 3, geo(3, { green: { center: { lat: 'north', lng: 0 } } }))).rejects.toThrow('middle of the green');
    await expect(propose(BOB, 2, 3, geo(3, { hazards: [{ kind: 'lava', point: C }] }))).rejects.toThrow('unknown kind');
    await expect(propose(BOB, 2, 3, geo(3, { fairway: [C, C] }))).rejects.toThrow('3 to 200');
    await expect(propose(BOB, 2, 3, geo(3), JSON.stringify({ source: 'ai', task: 'geometry' }))).rejects.toThrow('Only the AI service');
    await expect(propose(BOB, 2, 3, geo(3), JSON.stringify({ source: 'rumour' }))).rejects.toThrow('Say where this came from');

    let v = await one<View>(BOB, 'select press.course_geometry_view($1) x', [course]);
    expect(v).toMatchObject({ holes: [], waiting: 1 }); // a member sees only how many of theirs are waiting
    await expect(q(BOB, 'select press.review_geometry($1, true)', [uid(1)])).rejects.toThrow('Only a club admin');
    v = await one<View>(OLIVE, 'select press.review_geometry($1, true, $2) x', [uid(1), 'Matches the book']);
    expect(v.holes.map((h) => [h.hole, h.version, h.provenance.source])).toEqual([[3, 1, 'scorecard']]);
    expect(v.waiting).toEqual([]);
    await expect(q(OLIVE, 'select press.review_geometry($1, false)', [uid(1)])).rejects.toThrow('already been reviewed');

    // A correction is a new revision; a rejected one never replaces what is in use.
    expect((await propose(BOB, 2, 3)).version).toBe(2);
    expect((await propose(OLIVE, 3, 3)).version).toBe(3);
    await q(OLIVE, 'select press.review_geometry($1, false)', [uid(2)]);
    v = await one<View>(OLIVE, 'select press.review_geometry($1, true) x', [uid(3)]); // an admin may accept their own
    expect(v.holes.map((h) => h.version)).toEqual([3]);
    expect((await rows<{ action: string }>(db, `select action from press.audit where action = 'review_geometry'`))).toHaveLength(3);
  });

  it('saved revisions never change and are never deleted, even by the server', async () => {
    await on('course_intel');
    await propose(BOB, 1, 2);
    await q(OLIVE, 'select press.review_geometry($1, true)', [uid(1)]);
    await expect(rows(db, `update press.course_geometry set body = '{}' where id = $1`, [uid(1)])).rejects.toThrow('cannot be changed');
    await expect(rows(db, `update press.course_geometry set state = 'proposed', reviewed_by = null where id = $1`, [uid(1)])).rejects.toThrow('already been reviewed');
    await expect(rows(db, 'delete from press.course_geometry where id = $1', [uid(1)])).rejects.toThrow('are kept');
  });

  it('the AI only proposes, through its own door, marked as the AI’s and naming its task, and needs both switches', async () => {
    await on('course_intel');
    const ai = (id: number, prov: unknown) => service<{ x: { version: number } }>('select press.ai_propose_geometry($1, $2, $3, 5, $4::jsonb, $5::jsonb) x', [mem[BOB], uid(id), course, geo(5), JSON.stringify(prov)]);
    await expect(ai(1, { source: 'ai', task: 'geometry' })).rejects.toThrow('switched off'); // AI itself is off
    await on('ai');
    await expect(ai(1, { source: 'survey' })).rejects.toThrow('always marked as the AI');
    await expect(ai(1, { source: 'ai' })).rejects.toThrow('names the task');
    expect((await ai(1, { source: 'ai', task: 'geometry', reference: 'satellite view' }))[0]!.x.version).toBe(1);
    const v = await one<View>(OLIVE, 'select press.course_geometry_view($1) x', [course]);
    expect(v.holes).toEqual([]); // nothing is in use until a person accepts it
    expect(v.waiting).toEqual([expect.objectContaining({ id: uid(1), provenance: { source: 'ai', reference: 'satellite view', task: 'geometry' } })]);
  });

  it('artwork is recorded apart from geometry, drawn only from accepted details, and reviewed', async () => {
    await on('course_intel');
    await propose(BOB, 1, 4);
    const meta = (over: Record<string, unknown> = {}) => JSON.stringify({ path: 'courses/harbor/h4-v1.webp', contentType: 'image/webp', bytes: 48_000, sha256: 'a'.repeat(64), width: 800, height: 1200, licence: 'Our own drawing', drawnFrom: uid(1), ...over });
    const art = (id: number, m = meta()) => one<{ version: number }>(BOB, `select press.propose_asset($1, $2, 4, 'hole_art', $3::jsonb, $4::jsonb) x`, [uid(id), course, m, JSON.stringify({ source: 'member', reference: '' })]);
    await expect(art(10)).rejects.toThrow('only be drawn from accepted');
    await q(OLIVE, 'select press.review_geometry($1, true)', [uid(1)]);
    expect((await art(10)).version).toBe(1);
    await expect(art(11, meta({ path: '../../etc/passwd' }))).rejects.toThrow(/check constraint/);
    await expect(art(11, meta({ contentType: 'text/html' }))).rejects.toThrow(/check constraint/);
    await expect(q(BOB, `select press.review_asset($1, 'accepted')`, [uid(10)])).rejects.toThrow('Only a club admin');
    await q(OLIVE, `select press.review_asset($1, 'accepted')`, [uid(10)]);
    await q(OLIVE, `select press.review_asset($1, 'retired')`, [uid(10)]);
    await expect(q(OLIVE, `select press.review_asset($1, 'accepted')`, [uid(10)])).rejects.toThrow('already been reviewed');
  });

  it('enrichment requests queue once per course, kind and hole', async () => {
    await on('course_intel');
    const a = await one<{ id: string }>(BOB, `select press.request_enrichment($1, $2, 'hazards', 6, 'Bunkers moved in 2025') x`, [uid(20), course]);
    const b = await one<{ id: string }>(OLIVE, `select press.request_enrichment($1, $2, 'hazards', 6) x`, [uid(21), course]);
    expect(b.id).toBe(a.id);
    await expect(q(BOB, `select press.request_enrichment($1, $2, 'teleport')`, [uid(22), course])).rejects.toThrow('Unknown request');
  });
});
