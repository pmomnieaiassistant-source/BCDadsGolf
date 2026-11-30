// Past rounds (the Rounds page history, first loaded from Paul's GHIN export), tested on the real SQL. See _db.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { skip, ADMIN, DAD, STRANGER, freshDb, as, fails, q } from './_db.mjs';
import { parseCsv } from '../scripts/rounds-csv-to-sql.mjs';

const MIG = fs.readFileSync(new URL('../supabase/migrations/20261129150000_past_rounds.sql', import.meta.url), 'utf8');
const CSV = parseCsv(fs.readFileSync(new URL('../data/rounds/paul-ghin.csv', import.meta.url), 'utf8'));

test('the CSV holds 37 rounds with consistent hole lists', () => {
  assert.equal(CSV.length, 37);
  assert.equal(new Set(CSV.map((r) => r.source_ref)).size, 37);
  for (const r of CSV) {
    const n = Number(r.holes);
    for (const k of ['pars', 'stroke_index', 'scores', 'putts', 'fairways', 'greens']) if (r[k]) assert.equal(r[k].split(' ').length, n, `${r.played_on} ${k}`);
    if (r.scores && Number(r.holes_played) === n) assert.equal(r.scores.split(' ').reduce((a, x) => a + Number(x), 0), Number(r.gross), r.played_on);
    assert.equal(n === 18, r.side === 'all');
  }
});

test('past rounds: loaded once for the admin, members read them, nobody writes from the app', { skip }, async () => {
  const db = await freshDb();
  assert.equal((await q(db, 'select count(*)::int n from public.past_rounds'))[0].n, 0); // no members yet when the migrations first ran
  await db.exec(MIG); await db.exec(MIG); // the live database already has Paul; running it twice adds nothing more
  const rows = await q(db, 'select * from public.past_rounds order by played_on, source_ref');
  assert.equal(rows.length, 37);
  assert.ok(rows.every((r) => r.member_id === ADMIN));
  const last = rows.at(-1);
  assert.equal(last.played_on.toISOString().slice(0, 10), '2026-11-18');
  assert.equal(last.course_name, 'Brookline Golf Course'); assert.equal(last.side, 'front'); assert.equal(last.gross, 44); assert.equal(last.index_before, '17.9');
  assert.deepEqual(last.pars, [4, 4, 3, 4, 3, 5, 4, 4, 4]);
  const wel = rows.find((r) => r.course_name === 'Wellesley Country Club');
  assert.equal(wel.scores, null); assert.equal(wel.gross, 99);
  const part = rows.filter((r) => r.holes_played < r.holes);
  assert.equal(part.length, 2); assert.ok(part.every((r) => r.scores.filter((x) => x === null).length === 18 - r.holes_played));

  assert.equal((await as(db, DAD, () => q(db, 'select count(*)::int n from public.past_rounds')))[0].n, 37);
  assert.equal((await as(db, STRANGER, () => q(db, 'select count(*)::int n from public.past_rounds')))[0].n, 0);
  await fails(as(db, null, () => q(db, 'select * from public.past_rounds'), 'anon'), /permission denied/);
  await fails(as(db, ADMIN, () => q(db, `insert into public.past_rounds (member_id, played_on, course_name, side, holes, holes_played, gross, source) values ($1, '2026-01-01', 'X', 'all', 18, 18, 90, 'manual')`, [ADMIN])), /permission denied|row-level security/);
  await fails(as(db, ADMIN, () => q(db, 'update public.past_rounds set gross = 70')), /permission denied/);
  await fails(as(db, ADMIN, () => q(db, 'delete from public.past_rounds')), /permission denied/);
  assert.equal((await q(db, 'select count(*)::int n from public.past_rounds'))[0].n, 37);
});

test('import a round: members add their own past rounds, typed or scanned; the database works out gross and differential', { skip }, async () => {
  const db = await freshDb();
  const add = (who, p) => as(db, who, () => q(db, 'select public.add_past_round($1::jsonb) as id', [JSON.stringify(p)])).then((r) => r[0].id);
  const nine = { source: 'manual', played_on: '2026-11-18', course_name: ' Brookline Golf Course ', tee_name: 'Blue', course_rating: 35.1, slope: 118, side: 'front',
    pars: [4, 4, 3, 4, 3, 5, 4, 4, 4], stroke_index: [6, 5, 9, 8, 7, 4, 2, 1, 3], scores: [6, 5, 3, 4, 4, 6, 6, 5, 5], putts: [2, 2, 1, 2, 2, 2, 2, 2, 2], fairways: [true, false, null, true, null, true, false, true, true], gross: 99 };
  await q(db, 'update public.members set handicap_index = 17.9 where id = $1', [DAD]);
  const id = await add(DAD, nine);
  let [r] = await q(db, 'select * from public.past_rounds where id = $1', [id]);
  assert.equal(r.member_id, DAD); assert.equal(r.course_name, 'Brookline Golf Course'); assert.equal(r.holes, 9); assert.equal(r.holes_played, 9);
  assert.equal(r.gross, 44, 'gross is the sum of the hole scores, not the typed total');
  assert.equal(r.differential, '8.5'); assert.equal(r.index_before, '17.9'); assert.equal(r.source, 'manual');
  assert.deepEqual(r.fairways, [true, false, null, true, null, true, false, true, true]);
  // total only, 18 holes, scanned; no slope means no differential
  const t = await add(DAD, { source: 'scan', played_on: '2026-10-01', course_name: 'Eastward Ho!', side: 'all', gross: 96, pars: [4] });
  [r] = await q(db, 'select * from public.past_rounds where id = $1', [t]);
  assert.equal(r.gross, 96); assert.equal(r.holes_played, 18); assert.equal(r.pars, null); assert.equal(r.differential, null);
  // a part round: only the holes played count; no differential
  const part = await add(DAD, { ...nine, scores: [6, 5, 3, 4, null, null, null, null, null], putts: null, fairways: null });
  [r] = await q(db, 'select * from public.past_rounds where id = $1', [part]);
  assert.equal(r.holes_played, 4); assert.equal(r.gross, 18); assert.equal(r.differential, null);
  // checks
  await fails(add(DAD, { ...nine, played_on: '2099-01-01' }), /future/);
  await fails(add(DAD, { ...nine, course_name: '' }), /course name/);
  await fails(add(DAD, { ...nine, side: 'middle' }), /front 9/);
  await fails(add(DAD, { ...nine, scores: [6, 5, 3] }), /one score box per hole/);
  await fails(add(DAD, { ...nine, scores: [25, 5, 3, 4, 4, 6, 6, 5, 5] }), /1 to 20/);
  await fails(add(DAD, { ...nine, slope: 30 }), /slope/);
  await fails(add(DAD, { ...nine, source: 'ghin' }), /typed in or scanned/);
  await fails(add(DAD, { ...nine, scores: null, gross: null }), /total score/);
  await fails(add(STRANGER, nine), /Only members/);
  await fails(as(db, null, () => q(db, 'select public.add_past_round($1::jsonb)', [JSON.stringify(nine)]), 'anon'), /permission denied/i);
  // removing: only your own imported rounds, never GHIN ones
  await db.exec(MIG); // Paul's GHIN rounds (admin)
  const ghin = (await q(db, `select id from public.past_rounds where source = 'ghin' limit 1`))[0].id;
  await fails(as(db, ADMIN, () => q(db, 'select public.remove_past_round($1)', [ghin])), /Only a round you imported/);
  await fails(as(db, ADMIN, () => q(db, 'select public.remove_past_round($1)', [id])), /Only a round you imported/); // Dave's
  await as(db, DAD, () => q(db, 'select public.remove_past_round($1)', [id]));
  assert.equal((await q(db, 'select count(*)::int n from public.past_rounds where id = $1', [id]))[0].n, 0);
  assert.equal((await q(db, `select count(*)::int n from public.past_rounds where source = 'ghin'`))[0].n, 37);
});
