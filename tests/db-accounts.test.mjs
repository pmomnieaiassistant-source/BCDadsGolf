// Accounts: the admin's list of member accounts and merging a duplicate into one, tested on the real SQL. See _db.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { skip, ADMIN, DAD, NEW1, NEW2, NEW3, STRANGER, freshDb, as, fails, q } from './_db.mjs';

const PAST = fs.readFileSync(new URL('../supabase/migrations/20261129150000_past_rounds.sql', import.meta.url), 'utf8');
const rpc = (db, who, fn, args) => as(db, who, () => q(db, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args)).then((r) => r[0].r);
const list = (db, who) => as(db, who, () => q(db, 'select * from public.admin_accounts()'));

async function setup() {
  const db = await freshDb();
  for (const [id, name] of [[NEW1, 'Paul'], [NEW2, 'Mike'], [NEW3, 'Steve']]) await as(db, id, () => db.query(`select public.join_group('CHANGE-ME-INVITE', $1)`, [name]));
  await db.exec(PAST); // the GHIN rounds land on the oldest admin (ADMIN)
  return db;
}

test('accounts: only the admin sees the list, with counts and whether an email is saved', { skip }, async () => {
  const db = await setup();
  await q(db, `update auth.users set email = 'p@example.com' where id = $1`, [ADMIN]);
  const rows = await list(db, ADMIN);
  assert.equal(rows.length, 5);
  const a = rows.find((r) => r.id === ADMIN);
  assert.equal(a.is_admin, true); assert.equal(a.has_email, true); assert.equal(a.past_rounds, 37); assert.equal(a.merged_into, null);
  assert.equal(rows.find((r) => r.id === DAD).has_email, false);
  await fails(list(db, DAD), /Only the admin/);
  await fails(list(db, STRANGER), /Only the admin/);
  await fails(as(db, null, () => q(db, 'select * from public.admin_accounts()'), 'anon'), /permission denied/i);
});

test("merge: an old account's posts, likes, ledger entries, GHIN rounds and handicap move to the kept account", { skip }, async () => {
  const db = await setup();
  // NEW1 is Paul on his phone. The old admin account (ADMIN) has the GHIN rounds, an idea, a like, a ledger entry and a handicap.
  const idea = (await q(db, `insert into public.ideas (author_id, title, body) values ($1, 'Old idea', 'b') returning id`, [ADMIN]))[0].id;
  await q(db, `insert into public.idea_likes (idea_id, member_id) values ($1, $2), ($1, $3)`, [idea, ADMIN, NEW1]); // both liked it: one stays put
  await rpc(db, ADMIN, 'add_ledger_entry', [ADMIN, NEW2, 10, 'Lunch']);
  await rpc(db, ADMIN, 'set_my_handicap', [17.9, '2026-11-18']);
  await q(db, `update public.members set is_admin = true where id = $1`, [NEW1]); // Paul's phone joined with the admin code

  await fails(rpc(db, DAD, 'admin_merge_accounts', [ADMIN, DAD]), /Only the admin/);
  const res = await rpc(db, NEW1, 'admin_merge_accounts', [ADMIN, NEW1]);
  assert.equal(res.skipped, 1); // the duplicate like
  assert.ok(res.moved >= 37 + 1 + 1 + 1 + 1);
  assert.equal((await q(db, 'select count(*)::int n from public.past_rounds where member_id = $1', [NEW1]))[0].n, 37);
  assert.equal((await q(db, 'select author_id from public.ideas where id = $1', [idea]))[0].author_id, NEW1);
  assert.equal((await q(db, 'select from_member from public.ledger_entries where note = $1', ['Lunch']))[0].from_member, NEW1);
  const kept = (await q(db, 'select handicap_index h, handicap_as_of d from public.members where id = $1', [NEW1]))[0];
  assert.equal(kept.h, '17.9'); assert.equal(kept.d.toISOString().slice(0, 10), '2026-11-18');
  assert.equal((await q(db, 'select merged_into from public.members where id = $1', [ADMIN]))[0].merged_into, NEW1);
  assert.equal((await q(db, 'select count(*)::int n from public.handicap_history where member_id = $1', [NEW1]))[0].n, 1);
  // nothing is removed: the old account and the skipped like are still there
  assert.equal((await q(db, 'select count(*)::int n from public.members'))[0].n, 5);
  assert.equal((await q(db, 'select count(*)::int n from public.idea_likes where member_id = $1', [ADMIN]))[0].n, 1);
  await fails(rpc(db, NEW1, 'admin_merge_accounts', [ADMIN, NEW1]), /already merged/);
  await fails(rpc(db, NEW1, 'admin_merge_accounts', [NEW2, ADMIN]), /itself merged/);
  await fails(rpc(db, NEW1, 'admin_merge_accounts', [NEW1, NEW1]), /two different/);
});

test('merge: refuses an account that has played rounds in the app, or has ledger entries with the kept one', { skip }, async () => {
  const db = await setup();
  const cid = await rpc(db, ADMIN, 'save_course', [JSON.stringify({ name: 'Granite Links', location: 'Quincy', holes: 9,
    hole_list: [4, 4, 3, 5, 4, 4, 3, 4, 5].map((par, i) => ({ number: i + 1, par, stroke_index: [5, 3, 9, 7, 1, 2, 8, 4, 6][i] })),
    tees: [{ name: 'Blue', course_rating: 35.6, slope: 128, par_total: 36 }] })]);
  const [tee] = await q(db, 'select id from public.tees where course_id = $1', [cid]);
  await rpc(db, ADMIN, 'start_round', [cid, tee.id, 9, 1, '2026-11-20', JSON.stringify([{ member_id: DAD, tracks_stats: false }])]);
  await fails(rpc(db, ADMIN, 'admin_merge_accounts', [DAD, ADMIN]), /played rounds in the app/);
  await rpc(db, NEW2, 'add_ledger_entry', [NEW2, NEW3, 5, null]);
  await fails(rpc(db, ADMIN, 'admin_merge_accounts', [NEW2, NEW3]), /ledger entries with each other/);
  assert.equal((await q(db, 'select count(*)::int n from public.members where merged_into is not null'))[0].n, 0);
});

test('email sign-in: only the server can look an email up or count tries; admins choose admins, never leaving none', { skip }, async () => {
  const db = await setup();
  await q(db, `update auth.users set email = 'paul@example.com' where id = $1`, [ADMIN]);
  // the server function (service role) finds the account; members and visitors cannot ask
  assert.equal((await as(db, null, () => q(db, `select public.account_user_by_email(' PAUL@example.com') r`), 'service_role'))[0].r, ADMIN);
  assert.equal((await as(db, null, () => q(db, `select public.account_user_by_email('nobody@example.com') r`), 'service_role'))[0].r, null);
  await fails(as(db, DAD, () => q(db, `select public.account_user_by_email('paul@example.com')`)), /permission denied/i);
  await fails(as(db, null, () => q(db, `select public.account_user_by_email('paul@example.com')`), 'anon'), /permission denied/i);
  // tries are counted per key, and only the server can count them or read them
  const tryOnce = () => as(db, null, () => q(db, `select public.account_attempt('ip:abc', 600) n`), 'service_role').then((r) => r[0].n);
  assert.equal(await tryOnce(), 1); assert.equal(await tryOnce(), 2);
  await fails(as(db, DAD, () => q(db, `select public.account_attempt('ip:abc', 600)`)), /permission denied/i);
  await fails(as(db, DAD, () => q(db, 'select * from public.account_attempts')), /permission denied/i);
  // admins
  await fails(rpc(db, DAD, 'admin_set_admin', [DAD, true]), /Only an admin/);
  await rpc(db, ADMIN, 'admin_set_admin', [DAD, true]);
  assert.equal((await q(db, 'select is_admin from public.members where id = $1', [DAD]))[0].is_admin, true);
  await rpc(db, DAD, 'admin_set_admin', [ADMIN, false]); // Dave, now an admin, can take it from Paul...
  await fails(rpc(db, DAD, 'admin_set_admin', [DAD, false]), /at least one admin/); // ...but the last admin stays
  assert.equal((await q(db, 'select count(*)::int n from public.members where is_admin'))[0].n, 1);
});
