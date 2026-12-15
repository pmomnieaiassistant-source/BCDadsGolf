// The owner's round review export reads only the owner's own scores and notes; other golfers appear only as "other".
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript script
import { convert } from '../../scripts/courses-import.mjs';
import { as, freshDb, hasPg, rows, user } from './pg';

const root = path.join(import.meta.dirname, '..', '..');
const COURSES = fs.readFileSync(path.join(root, '..', 'data', 'courses', 'courses.json'), 'utf8');
const ops = (f: string) => fs.readFileSync(path.join(root, 'db', 'ops', f), 'utf8');

describe.skipIf(!hasPg)('the round review export', () => {
  it('has the owner’s scores, notes with GPS and changes, and nothing of the other golfer but "other"', async () => {
    const db = await freshDb();
    const owner = await user(db, 1, 'owner@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    await db.exec('begin'); await db.exec(ops('add-courses.sql').replace(/:'data'/g, `'${JSON.stringify(convert(COURSES)).replace(/'/g, "''")}'`)); await db.exec('commit');
    const mid = (await rows<{ id: string }>(db, 'select id from press.members'))[0]!.id;
    const lid = (await rows<{ id: string }>(db, `select l.id from press.layouts l join press.courses c on c.id = l.course_id where c.name = 'Chatham Seaside Links' limit 1`))[0]!.id;
    const rid = '10000000-0000-4000-8000-000000000001';
    await as(db, owner, () => rows(db, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: rid, layout_id: lid, scope: 'all', players: [{ pid: 'p1', kind: 'member', member_id: mid }, { pid: 'g1', kind: 'guest', name: 'Sam' }] })]));
    const holes = (await rows<{ holes: Array<{ id: string }> }>(db, 'select holes from press.rounds where id = $1', [rid]))[0]!.holes;
    await as(db, owner, () => rows(db, `select press.set_score($1, 'p1', $2, '{"gross":5,"putts":2}', 'r1')`, [rid, holes[0]!.id]));
    await as(db, owner, () => rows(db, `select press.set_score($1, 'g1', $2, '{"gross":7}', 'r2')`, [rid, holes[0]!.id]));
    await as(db, owner, () => rows(db, `select press.save_journal_note_location($1, $2, $3, 'Driver right, 7 iron to the fringe', $4::jsonb)`,
      ['20000000-0000-4000-8000-000000000001', rid, holes[0]!.id, JSON.stringify({ lat: 41.68, lng: -69.95, accuracyM: 6, capturedAt: '2026-12-15T15:00:00Z' })]));
    const sql = ops('export-latest-round.sql');
    const out = (await rows<Record<string, unknown>>(db, sql.replace(/^--.*$/gm, '').trim().replace(/;\s*$/, '')))[0]!;
    const x = Object.values(out)[0] as { round: { layout: { courseName: string } }; players: number; scores: Array<{ gross: number }>; changes: Array<{ mine: boolean; after: unknown }>; notes: Array<{ text: string; location: { lat: number } }> };
    expect(x.round.layout.courseName).toBe('Chatham Seaside Links');
    expect(x.players).toBe(2);
    expect(x.scores).toEqual([expect.objectContaining({ gross: 5, putts: 2 })]);
    expect(x.notes).toEqual([expect.objectContaining({ text: 'Driver right, 7 iron to the fringe', location: expect.objectContaining({ lat: 41.68 }) })]);
    const other = x.changes.filter((c) => !c.mine && c.after !== null);
    expect(x.changes.some((c) => c.mine)).toBe(true);
    expect(JSON.stringify(x)).not.toContain('Sam');
    expect(other.every((c) => !JSON.stringify(c.after).includes('7'))).toBe(true);
  });
});
