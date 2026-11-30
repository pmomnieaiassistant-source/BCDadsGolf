// Coach notes: private to the member, written only by the assistant function (service role). See _db.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { skip, ADMIN, DAD, STRANGER, freshDb, as, fails, q } from './_db.mjs';

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const SI = [7, 3, 15, 11, 1, 9, 17, 5, 13, 8, 18, 2, 12, 6, 4, 16, 10, 14];
const rpc = (db, who, fn, args) => as(db, who, () => q(db, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args)).then((r) => r[0].r);

async function withRound() {
  const db = await freshDb();
  const cid = await rpc(db, ADMIN, 'save_course', [JSON.stringify({ name: 'Granite Links', holes: 18, hole_list: PARS.map((par, i) => ({ number: i + 1, par, stroke_index: SI[i] })),
    tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 72 }] })]);
  const [tee] = await q(db, 'select id from public.tees where course_id = $1', [cid]);
  const rid = await rpc(db, ADMIN, 'start_round', [cid, tee.id, 18, 1, '2026-12-01', JSON.stringify([{ member_id: ADMIN, tracks_stats: true }, { member_id: DAD, tracks_stats: false }])]);
  return { db, rid };
}

test('coach notes: each member reads only their own; nobody writes them from the app; the assistant (service role) can', { skip }, async () => {
  const { db, rid } = await withRound();
  const save = (member, hole, body, result = null) => as(db, null, () => q(db, `insert into public.coach_notes (round_id, member_id, hole_number, body, result) values ($1, $2, $3, $4, $5::jsonb) returning id`, [rid, member, hole, body, result ? JSON.stringify(result) : null]), 'service_role');
  await save(ADMIN, 7, 'bogey, two putts', { facts: [{ hole: 7, score: 4, putts: 2 }], unclear: [] });
  await save(DAD, 3, 'par, drove it left');
  const mine = await as(db, ADMIN, () => q(db, 'select body, hole_number, result from public.coach_notes'));
  assert.equal(mine.length, 1); assert.equal(mine[0].body, 'bogey, two putts'); assert.equal(mine[0].hole_number, 7); assert.equal(mine[0].result.facts[0].putts, 2);
  assert.equal((await as(db, DAD, () => q(db, 'select body from public.coach_notes')))[0].body, 'par, drove it left');
  assert.equal((await as(db, STRANGER, () => q(db, 'select * from public.coach_notes'))).length, 0, 'a stranger reads nothing');
  assert.equal((await as(db, ADMIN, () => q(db, `select count(*)::int n from public.coach_notes where member_id = $1`, [DAD])))[0].n, 0, 'not even an admin reads another member\'s notes');
  await fails(as(db, ADMIN, () => q(db, `insert into public.coach_notes (round_id, member_id, hole_number, body) values ($1, $2, 1, 'x')`, [rid, ADMIN])), /permission denied|row-level/);
  await fails(as(db, ADMIN, () => q(db, `update public.coach_notes set body = 'changed'`)), /permission denied/);
  await fails(as(db, ADMIN, () => q(db, `truncate public.coach_notes`)), /permission denied/);
  await fails(as(db, null, () => q(db, 'select * from public.coach_notes'), 'anon'), /permission denied/);
  // limits on what a note can be
  await fails(save(ADMIN, 19, 'x'), /check/i); await fails(save(ADMIN, 1, ''), /check/i); await fails(save(ADMIN, 1, 'x'.repeat(2001)), /check/i);
  assert.equal((await q(db, `select count(*)::int n from public.coach_notes`))[0].n, 2);
});

test('assistant run log: coach is a kind of run; others still are; nonsense still is not', { skip }, async () => {
  const { db } = await withRound();
  const run = (kind) => q(db, `insert into public.ai_runs (member_id, kind, ok) values ($1, $2, true)`, [ADMIN, kind]);
  for (const k of ['idea', 'brainstorm', 'scan', 'coach']) await run(k);
  await fails(run('banana'), /check/i);
});
