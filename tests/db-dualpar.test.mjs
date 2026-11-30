// Dual-par ("slash") holes and changing a hole for one round (migration 20261202090000_dual_par.sql), on the real SQL.
// The database and Golf.roundLayout / Golf.moveStrokeIndex must give the same answers. See _db.mjs for how to run these.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { skip, ADMIN, DAD, NEW1, freshDb, as, fails, q } from './_db.mjs';
const G = createRequire(import.meta.url)('../golf.js');

const PARS = [4, 4, 4, 3, 5, 4, 3, 4, 4, 3, 5, 4, 4, 4, 3, 4, 5, 4];
const SI = [7, 9, 11, 17, 3, 1, 15, 13, 5, 14, 2, 8, 12, 16, 18, 4, 10, 6];
const holeList = () => PARS.map((par, i) => ({ number: i + 1, par, stroke_index: SI[i], ...(i === 17 ? { alt_par: 5 } : {}) }));
const course = (over = {}) => ({ name: 'Slash Links', holes: 18, hole_list: holeList(),
  tees: [{ name: 'Blue', course_rating: 70.8, slope: 137, par_total: 71, alt_course_rating: 71.0, alt_slope: 138 }, { name: 'Gold', course_rating: 69.3, slope: 133, par_total: 71 }], ...over });
const rpc = (db, who, fn, args) => as(db, who, () => q(db, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args)).then((r) => r[0].r);

async function setup() {
  const db = await freshDb();
  await as(db, NEW1, () => db.query(`select public.join_group('CHANGE-ME-INVITE', 'Mike')`));
  await rpc(db, ADMIN, 'set_my_handicap', [17.9]); await rpc(db, DAD, 'set_my_handicap', [8.4]);
  const cid = await rpc(db, ADMIN, 'save_course', [JSON.stringify(course())]);
  const tees = await q(db, 'select * from public.tees where course_id = $1 order by name', [cid]);
  return { db, cid, blue: tees.find((t) => t.name === 'Blue'), gold: tees.find((t) => t.name === 'Gold') };
}
const start = (db, cid, tee, pars, who = ADMIN) => as(db, who, () => q(db, `select public.start_round($1, $2, 18, 1, '2026-12-01', $3::jsonb, $4::jsonb) r`,
  [cid, tee, JSON.stringify([{ member_id: ADMIN }, { member_id: DAD }]), JSON.stringify(pars)])).then((r) => r[0].r);
const chs = (db, rid) => q(db, 'select member_id, course_handicap_at_round ch from public.round_players where round_id = $1', [rid]).then((r) => Object.fromEntries(r.map((x) => [x.member_id, x.ch])));
const round = (db, rid) => q(db, 'select * from public.rounds where id = $1', [rid]).then((r) => r[0]);
const holes = (db, cid) => q(db, 'select number, par, stroke_index, alt_par from public.holes where course_id = $1 order by number', [cid]);
const teeJs = (t) => ({ course_rating: Number(t.course_rating), slope: t.slope, par_total: t.par_total, alt_course_rating: t.alt_course_rating == null ? null : Number(t.alt_course_rating), alt_slope: t.alt_slope });

test('courses: a slash hole keeps both pars; tees can record the long layout; bad slash pars or half a layout are refused', { skip }, async () => {
  const { db, cid, blue, gold } = await setup();
  const hs = await holes(db, cid);
  assert.equal(hs[17].par, 4); assert.equal(hs[17].alt_par, 5); assert.equal(hs[0].alt_par, null);
  assert.equal(Number(blue.alt_course_rating), 71); assert.equal(blue.alt_slope, 138); assert.equal(gold.alt_slope, null);
  const bad = holeList(); bad[3] = { ...bad[3], alt_par: 5 }; // a 3 that "plays as a 5"
  await fails(rpc(db, ADMIN, 'save_course', [JSON.stringify(course({ name: 'Bad One', hole_list: bad }))]), /3\/4, 4\/5 or 5\/6/);
  await fails(rpc(db, ADMIN, 'save_course', [JSON.stringify(course({ name: 'Half Layout', tees: [{ name: 'Blue', course_rating: 70.8, slope: 137, par_total: 71, alt_course_rating: 71 }] }))]), /both the rating and the slope/);
});

test('starting a round: par choices for slash holes only, and the course handicaps follow the layout', { skip }, async () => {
  const { db, cid, blue, gold } = await setup();
  const hs = await holes(db, cid);
  const dk = await start(db, cid, blue.id, {}); // don't know: the usual card for handicaps, the 18th shown as 4/5
  assert.deepEqual((await round(db, dk)).hole_pars, {});
  assert.equal((await chs(db, dk))[ADMIN], G.courseHandicap(17.9, teeJs(blue))); // 17.9 x 137/113 - 0.2 = 21.5 -> 22
  assert.equal((await chs(db, dk))[ADMIN], 22);
  const long = await start(db, cid, blue.id, { 18: 5 });
  const r = await round(db, long);
  assert.deepEqual(r.hole_pars, { 18: 5 }); assert.equal(Number(r.layout_rating), 71); assert.equal(r.layout_slope, 138); assert.equal(r.layout_par, 72); assert.equal(r.layout_estimated, false);
  assert.equal((await chs(db, long))[ADMIN], 21); // 17.9 x 138/113 - 1 = 20.9
  const est = await start(db, cid, gold.id, { 18: 5 });
  const re = await round(db, est);
  assert.equal(Number(re.layout_rating), 69.5); assert.equal(re.layout_slope, 134); assert.equal(re.layout_par, 72); assert.equal(re.layout_estimated, true);
  assert.equal((await chs(db, est))[DAD], G.courseHandicap(8.4, G.roundLayout(teeJs(gold), hs, { 18: 5 })));
  await fails(start(db, cid, blue.id, { 18: 6 }), /does not play to that par/);
  await fails(start(db, cid, blue.id, { 7: 4 }), /does not play to that par/); // not a slash hole
  // the old call (no choices) still works
  const old = await as(db, ADMIN, () => q(db, `select public.start_round($1, $2, 18, 1, '2026-12-01', $3::jsonb) r`, [cid, blue.id, JSON.stringify([{ member_id: ADMIN }])])).then((x) => x[0].r);
  assert.ok(old);
});

test('changing a hole for this round: par, back to don\'t know, a moved stroke index, handicaps worked out again', { skip }, async () => {
  const { db, cid, blue } = await setup();
  const hs = await holes(db, cid);
  const rid = await start(db, cid, blue.id, {});
  await rpc(db, DAD, 'set_round_hole', [rid, 18, 5, null]); // any player
  assert.deepEqual((await round(db, rid)).hole_pars, { 18: 5 }); assert.equal((await chs(db, rid))[ADMIN], 21);
  await rpc(db, ADMIN, 'set_round_hole', [rid, 18, null, null]); // back to "don't know"
  assert.deepEqual((await round(db, rid)).hole_pars, {}); assert.equal((await chs(db, rid))[ADMIN], 22);
  // a normal hole playing a stroke shorter, and its stroke index moved from 15 to 9
  await rpc(db, ADMIN, 'set_round_hole', [rid, 7, 4, 9]);
  const r = await round(db, rid);
  assert.deepEqual(r.hole_pars, { 7: 4 }); assert.equal(r.layout_estimated, true); assert.equal(Number(r.layout_rating), 71); assert.equal(r.layout_slope, 138);
  const moved = G.moveStrokeIndex(hs, 7, 9), want = Object.fromEntries(Object.entries(moved).filter(([n, si]) => si !== hs[n - 1].stroke_index));
  assert.deepEqual(r.hole_si, want); // hole 7 to 9; the holes that were 9 to 14 each move down one
  assert.equal(r.hole_si[7], 9); assert.equal(r.hole_si[2], 10); assert.equal(r.hole_si[10], 15);
  const est = G.roundLayout(teeJs(blue), hs, { 7: 4 });
  assert.equal((await chs(db, rid))[DAD], G.courseHandicap(8.4, est));
  // back to its own par: the entry goes; the stroke index stays moved until moved back
  await rpc(db, ADMIN, 'set_round_hole', [rid, 7, 3, 15]);
  const back = await round(db, rid);
  assert.deepEqual(back.hole_pars, {}); assert.deepEqual(back.hole_si, {}); assert.equal(back.layout_estimated, false);
  await fails(rpc(db, ADMIN, 'set_round_hole', [rid, 7, 7, null]), /Par must be/);
  await fails(rpc(db, ADMIN, 'set_round_hole', [rid, 7, 4, 19]), /stroke index from this card/);
  await fails(rpc(db, NEW1, 'set_round_hole', [rid, 18, 5, null]), /Only players/); // a member who is not playing
  await rpc(db, ADMIN, 'set_round_status', [rid, 'complete']);
  await fails(rpc(db, ADMIN, 'set_round_hole', [rid, 18, 5, null]), /finished/);
  // nobody writes the choices directly
  await as(db, ADMIN, () => db.query(`update public.rounds set hole_pars = '{"1": 6}' where id = $1`, [rid])).catch(() => {});
  assert.deepEqual((await round(db, rid)).hole_pars, {});
  await fails(as(db, ADMIN, () => db.query('select public.round_refresh_handicaps($1)', [rid])), /permission denied/);
});

test('the database and the app agree on the layout for every mix of choices', { skip }, async () => {
  const { db, cid, blue, gold } = await setup();
  const hs = await holes(db, cid);
  for (const tee of [blue, gold]) {
    for (const pars of [{}, { 18: 4 }, { 18: 5 }, { 18: 5, 4: 4 }, { 5: 4 }, { 5: 4, 11: 4, 18: 5 }, { 1: 5, 2: 5, 3: 5 }]) {
      const rid = await start(db, cid, tee.id, Object.fromEntries(Object.entries(pars).filter(([n]) => n === '18')));
      for (const [n, p] of Object.entries(pars)) if (n !== '18') await rpc(db, ADMIN, 'set_round_hole', [rid, Number(n), p, null]);
      const r = await round(db, rid), js = G.roundLayout(teeJs(tee), hs, pars);
      assert.deepEqual([Number(r.layout_rating), r.layout_slope, r.layout_par, r.layout_estimated], [js.course_rating, js.slope, js.par_total, js.estimated], `${tee.name} ${JSON.stringify(pars)}`);
    }
  }
});

test('a hole that becomes a slash hole later: rounds already there keep it at its usual par', { skip }, async () => {
  const { db, cid, blue } = await setup();
  const rid = await start(db, cid, blue.id, { 18: 5 });
  const hl = holeList(); hl[16] = { ...hl[16], alt_par: 6 }; // hole 17 becomes a 5/6
  await rpc(db, ADMIN, 'save_course', [JSON.stringify(course({ id: cid, hole_list: hl, reason: 'Hole 17 has a back tee', tees: course().tees.map((t) => ({ ...t, id: undefined })) }))]).catch(async (e) => {
    // tees that have been played must be kept by id
    const tees = await q(db, 'select id, name from public.tees where course_id = $1', [cid]);
    await rpc(db, ADMIN, 'save_course', [JSON.stringify(course({ id: cid, hole_list: hl, reason: 'Hole 17 has a back tee', tees: course().tees.map((t) => ({ ...t, id: tees.find((x) => x.name === t.name).id })) }))]);
  });
  assert.deepEqual((await round(db, rid)).hole_pars, { 17: 5, 18: 5 });
  assert.equal((await holes(db, cid))[16].alt_par, 6);
});

test('Eastward Ho!: the 18th is a 4/5 with the long layout for Blue and Black; rounds already played keep a par 4', { skip }, async () => {
  const db = await freshDb();
  await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261130130000_eastward_ho.sql', import.meta.url), 'utf8'));
  const [c] = await q(db, `select id from public.courses where name = 'Eastward Ho!'`);
  const [tee] = await q(db, `select id from public.tees where course_id = $1 and name = 'Blue'`, [c.id]);
  const old = await as(db, ADMIN, () => q(db, `select public.start_round($1, $2, 18, 1, '2026-11-30', $3::jsonb) r`, [c.id, tee.id, JSON.stringify([{ member_id: ADMIN }])])).then((x) => x[0].r);
  await db.query(`update public.rounds set hole_pars = '{}' where id = $1`, [old]); // as if played before the slash
  await db.query(`update public.holes set alt_par = null where course_id = $1`, [c.id]);
  await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261202090000_dual_par.sql', import.meta.url), 'utf8'));
  const hs = await holes(db, c.id);
  assert.equal(hs[17].par, 4); assert.equal(hs[17].alt_par, 5); assert.equal(hs.filter((h) => h.alt_par).length, 1);
  const tees = await q(db, `select name, alt_course_rating::float r, alt_slope s from public.tees where course_id = $1 order by name`, [c.id]);
  assert.deepEqual(tees.map((t) => [t.name, t.r, t.s]), [['Black', 73.2, 144], ['Blue', 71, 138], ['Gold', null, null], ['Green', null, null], ['Silver', null, null]]);
  assert.deepEqual((await round(db, old)).hole_pars, { 18: 4 });
  await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261202090000_dual_par.sql', import.meta.url), 'utf8')); // re-runnable
  assert.equal((await holes(db, c.id))[17].alt_par, 5);
});
