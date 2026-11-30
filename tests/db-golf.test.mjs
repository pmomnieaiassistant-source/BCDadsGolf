// The golf database (Phase 1 courses, rounds, scores; Phase 2 games and the tab; the board cleanup), tested on the real SQL.
// See _db.mjs for how to run these.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { skip, ADMIN, DAD, NEW1, NEW2, STRANGER, freshDb, as, fails, q } from './_db.mjs';
const G = createRequire(import.meta.url)('../golf.js');

const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const SI = [7, 3, 15, 11, 1, 9, 17, 5, 13, 8, 18, 2, 12, 6, 4, 16, 10, 14];
const holeList = (n = 18) => PARS.slice(0, n).map((par, i) => ({ number: i + 1, par, stroke_index: n === 18 ? SI[i] : [5, 3, 9, 7, 1, 2, 8, 4, 6][i] }));
const course = (over = {}) => ({ name: 'Granite Links', location: 'Quincy', holes: 18, hole_list: holeList(), tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 72, yards: { 1: 410, 2: 385, 3: 160 } }, { name: 'White', course_rating: 69.5, slope: 124, par_total: 72 }], ...over });
const rpc = (db, who, fn, args) => as(db, who, () => q(db, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args)).then((r) => r[0].r);
const saveCourse = (db, who, c) => rpc(db, who, 'save_course', [JSON.stringify(c)]);

async function withMembers() {
  const db = await freshDb();
  for (const [id, name] of [[NEW1, 'Mike'], [NEW2, 'Steve']]) await as(db, id, () => db.query(`select public.join_group('CHANGE-ME-INVITE', $1)`, [name]));
  await rpc(db, ADMIN, 'set_my_handicap', [8.4]); await rpc(db, DAD, 'set_my_handicap', [16.1]); await rpc(db, NEW1, 'set_my_handicap', [22]);
  return db;
}
async function withRound(players = [ADMIN, DAD, NEW1], holes = 18, start = 1) {
  const db = await withMembers();
  const cid = await saveCourse(db, ADMIN, course());
  const [tee] = await q(db, `select * from public.tees where course_id = $1 and name = 'Blue'`, [cid]);
  const rid = await rpc(db, ADMIN, 'start_round', [cid, tee.id, holes, start, '2026-11-20', JSON.stringify(players.map((m, i) => ({ member_id: m, tracks_stats: i === 0 })))]);
  return { db, cid, tee, rid };
}
const score = (db, who, rid, member, hole, strokes, extra = {}) => as(db, who, () => db.query(
  `insert into public.hole_scores (round_id, member_id, hole_number, strokes, putts, tee_result) values ($1, $2, $3, $4, $5, $6)
   on conflict (round_id, member_id, hole_number) do update set strokes = excluded.strokes, putts = excluded.putts, tee_result = excluded.tee_result`,
  [rid, member, hole, strokes, extra.putts ?? null, extra.tee_result ?? null]));

// ---------------------------------------------------------------- handicaps and courses
test('handicap: members set their own index (plus handicaps too); out of range is refused; visitors cannot', { skip }, async () => {
  const db = await withMembers();
  assert.equal((await q(db, 'select handicap_index h from public.members where id = $1', [DAD]))[0].h, '16.1');
  await rpc(db, DAD, 'set_my_handicap', [-2.3]); assert.equal((await q(db, 'select handicap_index h from public.members where id = $1', [DAD]))[0].h, '-2.3');
  await rpc(db, DAD, 'set_my_handicap', [null]); assert.equal((await q(db, 'select handicap_index h from public.members where id = $1', [DAD]))[0].h, null);
  await fails(rpc(db, DAD, 'set_my_handicap', [60]), /between \+10 and 54/);
  await fails(rpc(db, STRANGER, 'set_my_handicap', [10]), /Only members/);
  await fails(as(db, null, () => db.query('select public.set_my_handicap(10)'), 'anon'), /permission denied/i);
  // nobody can change someone else's index directly
  await fails(as(db, DAD, () => db.query(`update public.members set handicap_index = 1 where id = $1`, [ADMIN])), /permission denied|row-level/i).catch(async () => {
    assert.equal((await q(db, 'select handicap_index h from public.members where id = $1', [ADMIN]))[0].h, '8.4');
  });
});

test('save_course: a good card saves the course, tees, holes and yardages, logged; a scanned card is verified', { skip }, async () => {
  const db = await withMembers();
  const id = await saveCourse(db, DAD, course());
  const [c] = await q(db, 'select * from public.courses where id = $1', [id]);
  assert.deepEqual([c.name, c.location, c.holes, c.verified, c.created_by], ['Granite Links', 'Quincy', 18, false, DAD]);
  assert.equal((await q(db, 'select count(*)::int n from public.holes where course_id = $1', [id]))[0].n, 18);
  assert.deepEqual((await q(db, 'select name, slope from public.tees where course_id = $1 order by name', [id])).map((t) => [t.name, t.slope]), [['Blue', 130], ['White', 124]]);
  assert.equal((await q(db, `select count(*)::int n from public.hole_yards y join public.tees t on t.id = y.tee_id where t.course_id = $1`, [id]))[0].n, 3);
  assert.equal((await q(db, `select action from public.course_edits where course_id = $1`, [id]))[0].action, 'created');
  const s = await saveCourse(db, DAD, course({ name: 'Scanned Hills', source: 'scan' }));
  assert.equal((await q(db, 'select verified from public.courses where id = $1', [s]))[0].verified, true);
  // members read everything; nobody writes courses directly
  assert.equal((await as(db, NEW1, () => q(db, 'select count(*)::int n from public.courses')))[0].n, 2);
  await fails(as(db, DAD, () => db.query(`insert into public.courses (name) values ('Sneaky')`)), /permission denied/i);
  await fails(as(db, DAD, () => db.query(`update public.holes set par = 5 where course_id = $1`, [id])), /permission denied/i);
  await fails(as(db, null, () => db.query('select * from public.courses'), 'anon'), /permission denied/i);
  await fails(saveCourse(db, STRANGER, course({ name: 'Stranger Course' })), /Only members/);
});

test('save_course: the same checks as the app (holes, pars, stroke indexes, ratings, slope, par totals, tee names)', { skip }, async () => {
  const db = await withMembers();
  const bad = async (c, re) => fails(saveCourse(db, DAD, c), re);
  await bad(course({ hole_list: holeList().slice(0, 17) }), /Expected 18 holes/);
  const dup = holeList(); dup[1].stroke_index = 7; await bad(course({ hole_list: dup }), /different on every hole/);
  const p7 = holeList(); p7[0].par = 7; await bad(course({ hole_list: p7 }), /Par must be 3, 4, 5 or 6/);
  await bad(course({ tees: [{ name: 'Blue', course_rating: 71.2, slope: 170, par_total: 72 }] }), /Slope must be 55 to 155/);
  await bad(course({ tees: [{ name: 'Blue', course_rating: 90, slope: 130, par_total: 72 }] }), /Course rating must be 55/);
  await bad(course({ tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 71 }] }), /does not match the holes/);
  await bad(course({ tees: [{ name: 'Blue', course_rating: 71, slope: 130, par_total: 72 }, { name: ' blue', course_rating: 70, slope: 120, par_total: 72 }] }), /same name/);
  await bad(course({ tees: [] }), /1 to 8 sets of tees/);
  await bad(course({ name: 'X' }), /2 to 80 characters/);
  await bad(course({ holes: 12 }), /9 or 18 holes/);
  // 9-hole cards: 1 to 9, all odd or all even
  const nine = (si) => course({ name: 'Nine ' + si.join(''), holes: 9, hole_list: holeList(9).map((h, i) => ({ ...h, stroke_index: si[i] })), tees: [{ name: 'White', course_rating: 35.1, slope: 118, par_total: 36 }] });
  assert.ok(await saveCourse(db, DAD, nine([5, 3, 9, 7, 1, 2, 8, 4, 6])));
  assert.ok(await saveCourse(db, DAD, nine([9, 3, 15, 11, 1, 7, 17, 5, 13])));
  await bad(nine([1, 2, 3, 4, 5, 6, 7, 8, 11]), /all odd, or all even/);
  // yardages out of range are dropped, not saved
  const id = await saveCourse(db, DAD, course({ name: 'Yards Test', tees: [{ name: 'Blue', course_rating: 71.2, slope: 130, par_total: 72, yards: { 1: 2000, 2: 'abc', 3: 150, 25: 300 } }] }));
  assert.deepEqual((await q(db, `select y.number from public.hole_yards y join public.tees t on t.id = y.tee_id where t.course_id = $1`, [id])).map((r) => r.number), [3]);
});

test('editing a course: free until a round is played; then only as a flagged correction with a reason; played tees stay', { skip }, async () => {
  const { db, cid, tee } = await withRound();
  const now = (await q(db, 'select id, name from public.tees where course_id = $1 order by name', [cid]));
  const edit = (over) => course({ id: cid, tees: now.map((t) => ({ id: t.id, name: t.name, course_rating: t.name === 'Blue' ? 71.2 : 69.5, slope: t.name === 'Blue' ? 130 : 124, par_total: 72 })), ...over });
  await fails(saveCourse(db, DAD, edit({ name: 'Granite Links GC' })), /needs a reason/);
  await saveCourse(db, DAD, edit({ name: 'Granite Links GC', reason: 'Name on the card is Granite Links GC' }));
  const log = await q(db, `select action, flagged, reason from public.course_edits where course_id = $1 order by id`, [cid]);
  assert.deepEqual(log.at(-1), { action: 'corrected', flagged: true, reason: 'Name on the card is Granite Links GC' });
  // the played tees (Blue) cannot be removed; an unplayed one can
  await fails(saveCourse(db, DAD, edit({ reason: 'drop blue', tees: [{ id: now.find((t) => t.name === 'White').id, name: 'White', course_rating: 69.5, slope: 124, par_total: 72 }] })), /has been played cannot be removed/);
  await saveCourse(db, DAD, edit({ reason: 'drop white', tees: [{ id: tee.id, name: 'Blue', course_rating: 71.4, slope: 131, par_total: 72 }] }));
  assert.deepEqual((await q(db, 'select name, slope from public.tees where course_id = $1', [cid])).map((t) => [t.name, t.slope]), [['Blue', 131]]);
  // the round keeps its handicap snapshot even though the tees changed
  assert.equal((await q(db, `select course_handicap_at_round c from public.round_players where member_id = $1`, [DAD]))[0].c, G.courseHandicap(16.1, { slope: 130, course_rating: 71.2, par_total: 72 }));
  await fails(saveCourse(db, DAD, edit({ reason: 'x', holes: 9, hole_list: holeList(9), tees: [{ id: tee.id, name: 'Blue', course_rating: 35, slope: 120, par_total: 36 }] })), /number of holes cannot change/);
  // verify
  await rpc(db, NEW1, 'verify_course', [cid]);
  assert.equal((await q(db, 'select verified from public.courses where id = $1', [cid]))[0].verified, true);
  assert.equal((await q(db, `select action from public.course_edits where course_id = $1 order by id desc limit 1`, [cid]))[0].action, 'verified');
});

test('course handicap in the database matches golf.js exactly, including .5 and plus handicaps', { skip }, async () => {
  const db = await freshDb();
  const cases = [];
  for (const index of [-5.3, -2.5, 0, 0.4, 2.5, 8.4, 14.2, 16.1, 22, 27.9, 36, 54])
    for (const [slope, cr, par, n] of [[130, 71.2, 72, 18], [113, 72, 72, 18], [155, 76.4, 72, 18], [55, 60.1, 64, 18], [118, 35.1, 36, 9]])
      for (const played of n === 9 ? [9] : [18, 9]) cases.push({ index, slope, cr, par, n, played });
  // plus a value that lands exactly on .5: 0 x ... + (72.5 - 72) = 0.5 -> 1
  cases.push({ index: 0, slope: 113, cr: 72.5, par: 72, n: 18, played: 18 }, { index: 0, slope: 113, cr: 71.5, par: 72, n: 18, played: 18 });
  for (const c of cases) {
    const [r] = await q(db, 'select public.course_handicap($1, $2, $3, $4, $5, $6) as ch', [c.index, c.slope, c.cr, c.par, c.played, c.n]);
    assert.equal(r.ch, G.courseHandicap(c.index, { slope: c.slope, course_rating: c.cr, par_total: c.par }, { holesPlayed: c.played, courseHoles: c.n }), JSON.stringify(c));
  }
  assert.equal((await q(db, 'select public.course_handicap(null, 130, 71.2, 72, 18, 18) as ch'))[0].ch, null);
});

// ---------------------------------------------------------------- rounds and scores
test('start_round: snapshots of each index and course handicap, card order, nines, and the checks', { skip }, async () => {
  const { db, cid, tee, rid } = await withRound();
  const rp = await q(db, 'select member_id, position, handicap_index_at_round h, course_handicap_at_round ch, tracks_stats from public.round_players where round_id = $1 order by position', [rid]);
  assert.deepEqual(rp.map((r) => r.member_id), [ADMIN, DAD, NEW1]);
  assert.deepEqual(rp.map((r) => r.ch), [8.4, 16.1, 22].map((i) => G.courseHandicap(i, tee)));
  assert.deepEqual(rp.map((r) => r.tracks_stats), [true, false, false]);
  // the snapshot does not move when the index changes later
  await rpc(db, DAD, 'set_my_handicap', [10]);
  assert.equal((await q(db, 'select handicap_index_at_round h from public.round_players where round_id = $1 and member_id = $2', [rid, DAD]))[0].h, '16.1');
  // a back nine: half the course handicap
  const nine = await rpc(db, DAD, 'start_round', [cid, tee.id, 9, 10, '2026-11-21', JSON.stringify([{ member_id: NEW1 }])]);
  assert.equal((await q(db, 'select course_handicap_at_round c from public.round_players where round_id = $1', [nine]))[0].c, G.courseHandicap(22, tee, { holesPlayed: 9 }));
  // no index: plays gross
  const g = await rpc(db, DAD, 'start_round', [cid, tee.id, 18, 1, '2026-11-21', JSON.stringify([{ member_id: NEW2 }])]);
  assert.equal((await q(db, 'select course_handicap_at_round c from public.round_players where round_id = $1', [g]))[0].c, null);
  const start = (args) => rpc(db, DAD, 'start_round', args);
  const other = await saveCourse(db, DAD, course({ name: 'Other Course' }));
  const [otherTee] = await q(db, 'select id from public.tees where course_id = $1 limit 1', [other]);
  await fails(start([cid, otherTee.id, 18, 1, '2026-11-21', JSON.stringify([{ member_id: DAD }])]), /tees on this course/);
  await fails(start([cid, tee.id, 18, 10, '2026-11-21', JSON.stringify([{ member_id: DAD }])]), /starts on hole 1/);
  await fails(start([cid, tee.id, 18, 1, '2026-11-21', JSON.stringify([{ member_id: DAD }, { member_id: DAD }])]), /only be added once/);
  await fails(start([cid, tee.id, 18, 1, '2026-11-21', JSON.stringify([{ member_id: STRANGER }])]), /must be a member/);
  await fails(start([cid, tee.id, 18, 1, '2030-01-01', JSON.stringify([{ member_id: DAD }])]), /day the round was played/);
  await fails(start([cid, tee.id, 18, 1, '2026-11-21', JSON.stringify([])]), /1 to 8 players/);
  await fails(rpc(db, STRANGER, 'start_round', [cid, tee.id, 18, 1, '2026-11-21', JSON.stringify([{ member_id: DAD }])]), /Only members/);
  await fails(as(db, DAD, () => db.query(`insert into public.rounds (course_id, tee_id, holes_played) values ($1, $2, 18)`, [cid, tee.id])), /permission denied/i);
});

test('scores: any player in the round enters or fixes anyone\'s scores; others cannot; every change is kept', { skip }, async () => {
  const { db, rid } = await withRound();
  await score(db, DAD, rid, ADMIN, 1, 5, { putts: 2, tee_result: 'fairway' }); // Dave enters Paul's score
  await score(db, ADMIN, rid, ADMIN, 1, 4, { putts: 2 });                        // Paul fixes it
  const [s] = await q(db, 'select strokes, putts, updated_by from public.hole_scores where round_id = $1 and member_id = $2 and hole_number = 1', [rid, ADMIN]);
  assert.deepEqual(s, { strokes: 4, putts: 2, updated_by: ADMIN });
  const hist = await q(db, 'select old, new, changed_by from public.hole_score_edits where round_id = $1 order by id', [rid]);
  assert.equal(hist.length, 2); assert.equal(hist[0].old, null); assert.equal(hist[1].old.strokes, 5); assert.equal(hist[1].new.strokes, 4); assert.equal(hist[1].changed_by, ADMIN);
  // a member who is not playing cannot write; nor can a stranger or a visitor
  await fails(score(db, NEW2, rid, ADMIN, 2, 4), /row-level security/i);
  await fails(score(db, STRANGER, rid, ADMIN, 2, 4), /row-level security/i);
  await fails(as(db, null, () => db.query(`insert into public.hole_scores (round_id, member_id, hole_number, strokes) values ($1, $2, 2, 4)`, [rid, ADMIN]), 'anon'), /permission denied/i);
  // only for players in the round, and only real values
  await fails(score(db, DAD, rid, NEW2, 2, 4), /foreign key/i);
  await fails(score(db, DAD, rid, ADMIN, 19, 4), /not part of this round|check constraint/i);
  await fails(score(db, DAD, rid, ADMIN, 2, 0), /check constraint/i);
  // deleting a score is allowed for players, and kept in the history
  await as(db, DAD, () => db.query('delete from public.hole_scores where round_id = $1 and member_id = $2 and hole_number = 1', [rid, ADMIN]));
  const last = (await q(db, 'select old, new from public.hole_score_edits where round_id = $1 order by id desc limit 1', [rid]))[0];
  assert.equal(last.new, null); assert.equal(last.old.strokes, 4);
  // nobody edits the history
  await fails(as(db, ADMIN, () => db.query('delete from public.hole_score_edits')), /permission denied/i);
});

test('scores on a nine: only that nine\'s holes', { skip }, async () => {
  const { db, rid } = await withRound([ADMIN, DAD], 9, 10);
  await score(db, ADMIN, rid, DAD, 12, 4);
  await fails(score(db, ADMIN, rid, DAD, 3, 4), /not part of this round/);
});

test('finishing, reopening, stats toggles and deleting an empty round: players only', { skip }, async () => {
  const { db, rid, cid, tee } = await withRound();
  await fails(rpc(db, NEW2, 'set_round_status', [rid, 'complete']), /Only players/);
  await rpc(db, DAD, 'set_round_status', [rid, 'complete']);
  assert.equal((await q(db, 'select status from public.rounds where id = $1', [rid]))[0].status, 'complete');
  await rpc(db, DAD, 'set_round_status', [rid, 'in_progress']);
  await rpc(db, DAD, 'set_tracks_stats', [rid, NEW1, true]);
  assert.equal((await q(db, 'select tracks_stats from public.round_players where round_id = $1 and member_id = $2', [rid, NEW1]))[0].tracks_stats, true);
  await fails(rpc(db, NEW2, 'set_tracks_stats', [rid, NEW1, false]), /Only players/);
  // an empty round can be deleted by whoever started it; one with scores cannot
  const empty = await rpc(db, DAD, 'start_round', [cid, tee.id, 18, 1, '2026-11-21', JSON.stringify([{ member_id: DAD }])]);
  await fails(rpc(db, NEW1, 'delete_empty_round', [empty]), /Only whoever started/);
  await rpc(db, DAD, 'delete_empty_round', [empty]);
  assert.equal((await q(db, 'select count(*)::int n from public.rounds where id = $1', [empty]))[0].n, 0);
  await score(db, ADMIN, rid, ADMIN, 1, 4);
  await fails(rpc(db, ADMIN, 'delete_empty_round', [rid]), /has scores/);
});

// ---------------------------------------------------------------- games and the tab
test('games: who and how many, settings cleaned, Nassau needs 18, up to 6 per round', { skip }, async () => {
  const { db, rid } = await withRound();
  const add = (who, kind, players, s = {}) => rpc(db, who, 'add_game', [rid, kind, players, JSON.stringify(s)]);
  const sk = await add(DAD, 'skins', [ADMIN, DAD, NEW1], { pct: 80, value: 2, carryover: false, junk: 'x' });
  assert.deepEqual((await q(db, 'select settings from public.round_games where id = $1', [sk]))[0].settings, { pct: 80, value: 2, carryover: false });
  const w = await add(DAD, 'wolf', [ADMIN, DAD, NEW1], { loneWin: 3, tie: 0 });
  assert.deepEqual((await q(db, 'select settings from public.round_games where id = $1', [w]))[0].settings, { pct: 100, value: 0, loneWin: 3, tie: 0 });
  await fails(add(DAD, 'wolf', [ADMIN, DAD]), /Wrong number of players/);
  await fails(add(DAD, 'match', [ADMIN, DAD, NEW1]), /Wrong number of players/);
  await fails(add(DAD, 'skins', [ADMIN, NEW2]), /playing in this round/);
  await fails(add(DAD, 'skins', [ADMIN, ADMIN]), /only be in a game once/);
  await fails(add(DAD, 'poker', [ADMIN, DAD]), /Unknown game/);
  await fails(add(DAD, 'skins', [ADMIN, DAD], { pct: 150 }), /0 to 100/);
  await fails(add(DAD, 'skins', [ADMIN, DAD], { value: -1 }), /0 to 1000/);
  await fails(add(DAD, 'wolf', [ADMIN, DAD, NEW1], { loneWin: 11 }), /0 to 10/);
  await fails(add(NEW2, 'skins', [ADMIN, DAD]), /Only players/);
  await rpc(db, ADMIN, 'update_game_settings', [sk, JSON.stringify({ pct: 100, value: 1 })]);
  assert.equal((await q(db, 'select settings from public.round_games where id = $1', [sk]))[0].settings.pct, 100);
  await add(DAD, 'match', [ADMIN, DAD]); await add(DAD, 'nassau', [ADMIN, DAD]); await add(DAD, 'skins', [DAD, NEW1]); await add(DAD, 'skins', [ADMIN, NEW1]);
  await fails(add(DAD, 'skins', [ADMIN, DAD]), /up to 6 games/);
  await rpc(db, DAD, 'remove_game', [sk]);
  const nine = await withRound([ADMIN, DAD], 9, 1);
  await fails(rpc(nine.db, ADMIN, 'add_game', [nine.rid, 'nassau', [ADMIN, DAD], '{}']), /18-hole round/);
  await fails(as(db, DAD, () => db.query(`insert into public.round_games (round_id, kind, players) values ($1, 'skins', $2)`, [rid, [ADMIN, DAD]])), /permission denied/i);
});

test('Wolf calls: partner from the game, lone or blind, only the round\'s holes; cleared with no choice', { skip }, async () => {
  const { db, rid } = await withRound([ADMIN, DAD, NEW1], 9, 1);
  const w = await rpc(db, DAD, 'add_game', [rid, 'wolf', [ADMIN, DAD, NEW1], '{}']);
  const call = (who, hole, wolf, choice, partner = null) => rpc(db, who, 'set_wolf_hole', [w, hole, wolf, choice, partner]);
  await call(DAD, 1, ADMIN, 'partner', NEW1); await call(DAD, 1, ADMIN, 'lone');
  assert.deepEqual((await q(db, 'select wolf, choice, partner from public.wolf_holes where game_id = $1', [w]))[0], { wolf: ADMIN, choice: 'lone', partner: null });
  await fails(call(DAD, 2, DAD, 'partner', DAD), /Pick a partner/);
  await fails(call(DAD, 2, DAD, 'partner', NEW2), /Pick a partner/);
  await fails(call(DAD, 2, NEW2, 'lone'), /must be in this game/);
  await fails(call(DAD, 12, DAD, 'lone'), /not part of this round/);
  await fails(call(NEW2, 2, DAD, 'lone'), /Only players/);
  await call(DAD, 1, ADMIN, null);
  assert.equal((await q(db, 'select count(*)::int n from public.wolf_holes where game_id = $1', [w]))[0].n, 0);
});

test('settling a game: only when the round is finished, once, between its players; payments go on the tab', { skip }, async () => {
  const { db, rid } = await withRound();
  const g = await rpc(db, DAD, 'add_game', [rid, 'skins', [ADMIN, DAD, NEW1], JSON.stringify({ value: 2 })]);
  const pay = JSON.stringify([{ from: NEW1, to: ADMIN, amount: 4 }, { from: DAD, to: ADMIN, amount: 2.5 }]);
  await fails(rpc(db, DAD, 'settle_game', [g, pay]), /Finish the round/);
  await rpc(db, DAD, 'set_round_status', [rid, 'complete']);
  await fails(rpc(db, NEW2, 'settle_game', [g, pay]), /Only players/);
  await fails(rpc(db, DAD, 'settle_game', [g, JSON.stringify([{ from: NEW2, to: ADMIN, amount: 1 }])]), /between players in this game/);
  await fails(rpc(db, DAD, 'settle_game', [g, JSON.stringify([{ from: DAD, to: ADMIN, amount: 1.234 }])]), /more than 0/);
  assert.equal(await rpc(db, DAD, 'settle_game', [g, pay]), 2);
  const rows = await q(db, `select from_member, to_member, amount, source, source_id, note from public.ledger_entries order by amount`);
  assert.deepEqual(rows.map((r) => [r.from_member, r.to_member, r.amount, r.source, r.source_id]), [[DAD, ADMIN, '2.50', 'game', g], [NEW1, ADMIN, '4.00', 'game', g]]);
  assert.match(rows[0].note, /^Skins on Granite Links/);
  await fails(rpc(db, DAD, 'settle_game', [g, pay]), /already been settled/);
  await fails(rpc(db, DAD, 'update_game_settings', [g, '{}']), /has been settled/);
  await fails(rpc(db, DAD, 'remove_game', [g]), /settled, so it stays/);
  // nothing owed still settles the game, with no entries
  const m = await rpc(db, DAD, 'add_game', [rid, 'match', [ADMIN, DAD], '{}']);
  assert.equal(await rpc(db, DAD, 'settle_game', [m, '[]']), 0);
});

test('the tab: you add only entries you are part of; either person marks it paid; mistakes are voided, never deleted', { skip }, async () => {
  const db = await withMembers();
  const e = await rpc(db, DAD, 'add_ledger_entry', [DAD, ADMIN, 12.5, 'Lunch at the turn']);
  await fails(rpc(db, NEW1, 'add_ledger_entry', [DAD, ADMIN, 5, null]), /entry you are part of/);
  await fails(rpc(db, DAD, 'add_ledger_entry', [DAD, DAD, 5, null]), /two different people/);
  await fails(rpc(db, DAD, 'add_ledger_entry', [DAD, STRANGER, 5, null]), /must be members/);
  await fails(rpc(db, DAD, 'add_ledger_entry', [DAD, ADMIN, 0, null]), /more than 0/);
  await fails(rpc(db, NEW1, 'set_ledger_settled', [e, true]), /two people on this entry/);
  await rpc(db, ADMIN, 'set_ledger_settled', [e, true]);
  assert.deepEqual((await q(db, 'select settled, settled_by from public.ledger_entries where id = $1', [e]))[0], { settled: true, settled_by: ADMIN });
  await rpc(db, ADMIN, 'set_ledger_settled', [e, false]);
  await fails(rpc(db, NEW1, 'void_ledger_entry', [e]), /Only the people on this entry/);
  await rpc(db, DAD, 'void_ledger_entry', [e]);
  await fails(rpc(db, DAD, 'set_ledger_settled', [e, true]), /was voided/);
  assert.equal((await q(db, 'select voided from public.ledger_entries where id = $1', [e]))[0].voided, true);
  await fails(as(db, DAD, () => db.query(`delete from public.ledger_entries where id = $1`, [e])), /permission denied/i);
  await fails(as(db, DAD, () => db.query(`insert into public.ledger_entries (from_member, to_member, amount, source) values ($1, $2, 1, 'manual')`, [NEW1, DAD])), /permission denied/i);
  assert.equal((await as(db, NEW1, () => q(db, 'select count(*)::int n from public.ledger_entries')))[0].n, 1, 'the group sees the tab');
});

// ---------------------------------------------------------------- the board cleanup
const CLEANUP = fs.readFileSync(new URL('../supabase/migrations/20261128020000_board_cleanup.sql', import.meta.url), 'utf8');
test('board cleanup: covered ideas become Ready (by their author), uncovered ones are hidden and kept; re-runnable', { skip }, async () => {
  const db = await freshDb();
  const mk = (id, title, status = 'open') => q(db, `insert into public.ideas (id, author_id, title, body, status) values ($1, $2, $3, 'b', $4)`, [id, ADMIN, title, status]);
  await mk('5736113c-82a1-4c22-917a-9c76de526838', 'Wolf game'); await mk('208af393-d53b-4d46-9653-eecc6d99e756', 'Ledger');
  await mk('772a13c1-4a26-40b1-975e-20411b7d2ab4', 'GHIN Connection'); await mk('2a5d0040-fe07-4116-afb9-f727ed5825f2', 'Hole notes');
  await mk('11111111-1111-4111-8111-111111111111', 'Someone else\'s new idea');
  await db.exec(CLEANUP); await db.exec(CLEANUP);
  const rows = Object.fromEntries((await q(db, 'select title, status, ready_by, archived_at is not null as hidden from public.ideas')).map((r) => [r.title, r]));
  assert.deepEqual([rows['Wolf game'].status, rows['Wolf game'].ready_by, rows['Wolf game'].hidden], ['ready', ADMIN, false]);
  assert.deepEqual([rows['GHIN Connection'].status, rows['GHIN Connection'].hidden], ['open', true]);
  assert.deepEqual([rows["Someone else's new idea"].status, rows["Someone else's new idea"].hidden], ['open', false], 'nothing else is touched');
  assert.equal((await q(db, 'select count(*)::int n from public.ideas')).at(0).n, 5, 'nothing is deleted');
});

test('hidden ideas: members cannot hide or un-hide ideas; the older protections still hold', { skip }, async () => {
  const db = await freshDb();
  const [i] = await as(db, DAD, () => q(db, `insert into public.ideas (author_id, title, body, archived_at) values ($1, 'Mine', 'b', now()) returning id, archived_at`, [DAD]));
  assert.equal(i.archived_at, null, 'a new idea is never hidden');
  await as(db, DAD, () => db.query(`update public.ideas set archived_at = now(), status = 'built' where id = $1`, [i.id]));
  assert.deepEqual((await q(db, 'select archived_at, status from public.ideas where id = $1', [i.id]))[0], { archived_at: null, status: 'open' });
  await q(db, `update public.ideas set archived_at = now() where id = $1`, [i.id]); // a migration can
  await as(db, DAD, () => db.query(`update public.ideas set archived_at = null, title = 'Mine again' where id = $1`, [i.id]));
  const [after] = await q(db, 'select archived_at is not null as hidden, title from public.ideas where id = $1', [i.id]);
  assert.deepEqual(after, { hidden: true, title: 'Mine again' });
  await as(db, DAD, () => db.query('select public.set_ready($1, true)', [i.id]));
  assert.equal((await q(db, 'select status from public.ideas where id = $1', [i.id]))[0].status, 'ready');
});

test('handicap as of a date: saved with the index, kept in a history, only for yourself', { skip }, async () => {
  const db = await withMembers();
  await rpc(db, DAD, 'set_my_handicap', [14.2, '2026-11-20']);
  let [m] = await q(db, 'select handicap_index h, handicap_as_of d from public.members where id = $1', [DAD]);
  assert.equal(m.h, '14.2'); assert.equal(m.d.toISOString().slice(0, 10), '2026-11-20');
  await rpc(db, DAD, 'set_my_handicap', [13.8, null]); // no date: today
  [m] = await q(db, 'select handicap_as_of = current_date today from public.members where id = $1', [DAD]); assert.equal(m.today, true);
  await rpc(db, DAD, 'set_my_handicap', [13.5]); // the older one-number call still works
  const hist = await q(db, 'select handicap_index h from public.handicap_history where member_id = $1 order by id', [DAD]);
  assert.deepEqual(hist.map((x) => x.h), ['16.1', '14.2', '13.8', '13.5']);
  await fails(rpc(db, DAD, 'set_my_handicap', [12, '2099-01-01']), /future/);
  await fails(rpc(db, DAD, 'set_my_handicap', [60, '2026-11-20']), /between \+10 and 54/);
  await fails(rpc(db, STRANGER, 'set_my_handicap', [10, '2026-11-20']), /Only members/);
  await fails(as(db, DAD, () => db.query(`insert into public.handicap_history (member_id, handicap_index, as_of) values ($1, 1, current_date)`, [ADMIN])), /permission denied|row-level/);
  assert.equal((await as(db, NEW1, () => q(db, 'select count(*)::int n from public.handicap_history')))[0].n >= 4, true);
  await fails(as(db, null, () => db.query(`select public.set_my_handicap(10, current_date)`), 'anon'), /permission denied/i);
});
