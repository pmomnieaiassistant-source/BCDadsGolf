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
