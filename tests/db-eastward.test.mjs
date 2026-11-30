// Eastward Ho! (Paul's home course) added by migration, tested on the real SQL. See _db.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { skip, ADMIN, DAD, freshDb, as, q } from './_db.mjs';

const MIG = fs.readFileSync(new URL('../supabase/migrations/20261130130000_eastward_ho.sql', import.meta.url), 'utf8');

test('Eastward Ho!: a real 18-hole card, par 71, five tees with yardages that add up, unverified; run twice adds nothing', { skip }, async () => {
  const db = await freshDb();
  assert.equal((await q(db, `select count(*)::int n from public.courses`))[0].n, 0); // no members yet when the migrations first ran: nothing to attach it to
  await db.exec(MIG); // the live database already has its admin, so it runs for real
  const [c] = await q(db, `select * from public.courses where name = 'Eastward Ho!'`);
  assert.ok(c); assert.equal(c.holes, 18); assert.equal(c.location, 'Chatham, MA'); assert.equal(c.verified, false); assert.equal(c.created_by, ADMIN);
  const holes = await q(db, 'select * from public.holes where course_id = $1 order by number', [c.id]);
  assert.equal(holes.length, 18); assert.equal(holes.reduce((a, h) => a + h.par, 0), 71); assert.equal(holes[17].par, 4);
  assert.deepEqual(holes.map((h) => h.stroke_index), [7, 9, 11, 17, 3, 1, 15, 13, 5, 14, 2, 8, 12, 16, 18, 4, 10, 6]);
  const tees = await q(db, `select t.name, t.course_rating::float r, t.slope, t.par_total, (select sum(yards)::int from public.hole_yards y where y.tee_id = t.id) yds, (select count(*)::int from public.hole_yards y where y.tee_id = t.id) n from public.tees t where course_id = $1 order by t.course_rating desc`, [c.id]);
  assert.deepEqual(tees.map((t) => [t.name, t.r, t.slope, t.par_total, t.yds, t.n]), [
    ['Black', 72.2, 143, 71, 6437, 18], ['Blue', 70.6, 141, 71, 6168, 18], ['Gold', 69.3, 133, 71, 5843, 18], ['Silver', 67.1, 122, 71, 5378, 18], ['Green', 62.8, 111, 71, 4352, 18]]);
  assert.equal((await q(db, `select action from public.course_edits where course_id = $1`, [c.id]))[0].action, 'created');
  await db.exec(MIG); // again: nothing new
  assert.equal((await q(db, `select count(*)::int n from public.courses where name = 'Eastward Ho!'`))[0].n, 1);
  assert.equal((await q(db, `select count(*)::int n from public.holes where course_id = $1`, [c.id]))[0].n, 18);
  // and a round can be played on it: Blue tees, index 17.9: 17.9 x 141 / 113 + (70.6 - 71) = 21.9 -> 22
  const [tee] = await q(db, `select id from public.tees where course_id = $1 and name = 'Blue'`, [c.id]);
  await as(db, ADMIN, () => db.query(`select public.set_my_handicap(17.9)`));
  const rid = (await as(db, ADMIN, () => q(db, `select public.start_round($1, $2, 18, 1, '2026-11-30', $3::jsonb) r`, [c.id, tee.id, JSON.stringify([{ member_id: ADMIN, tracks_stats: true }, { member_id: DAD, tracks_stats: false }])])))[0].r;
  const rp = await q(db, `select member_id, course_handicap_at_round ch from public.round_players where round_id = $1`, [rid]);
  assert.equal(rp.find((x) => x.member_id === ADMIN).ch, 22);
});
