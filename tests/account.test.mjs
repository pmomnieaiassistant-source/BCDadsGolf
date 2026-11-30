// Run with: node --test tests/account.test.mjs
// The email sign-in function (supabase/functions/account), with an in-memory stand-in for Supabase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, normEmail, LIMITS } from '../supabase/functions/account/handler.ts';

function make() {
  const users = new Map([['u-paul', { token: 'tok-paul', email: null }], ['u-dave', { token: 'tok-dave', email: 'dave@example.com' }], ['u-stranger', { token: 'tok-x', email: null }]]);
  const members = new Map([['u-paul', { id: 'u-paul', merged_into: null }], ['u-dave', { id: 'u-dave', merged_into: null }]]);
  const tries = new Map(), logs = [], minted = [];
  const deps = {
    userIdFromToken: async (t) => [...users].find(([, u]) => u.token === t)?.[0] || null,
    memberOf: async (id) => members.get(id) || null,
    userByEmail: async (e) => [...users].find(([, u]) => u.email === e)?.[0] || null,
    setEmail: async (id, e) => { users.get(id).email = e; },
    createMember: async (id, name) => { members.set(id, { id, name, merged_into: null }); },
    signInToken: async (e) => { minted.push(e); return 'hash-' + e; },
    attempt: async (k) => { tries.set(k, (tries.get(k) || 0) + 1); return tries.get(k); },
    log: (event, d) => logs.push({ event, ...d }),
  };
  return { deps, users, members, logs, minted };
}
const call = (deps, body, { token, ip = '1.2.3.4', method = 'POST' } = {}) => handle(new Request('https://x/functions/v1/account', {
  method, headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, ...(token ? { authorization: 'Bearer ' + token } : {}) },
  body: method === 'POST' ? JSON.stringify(body) : undefined,
}), deps).then(async (r) => ({ status: r.status, body: r.status === 204 ? null : await r.json() }));

test('emails are trimmed, lower-cased and checked', () => {
  assert.equal(normEmail('  Paul@Example.COM '), 'paul@example.com');
  for (const bad of ['', 'paul', 'paul@', 'paul@example', 'a b@c.d', 42, null, 'x'.repeat(250) + '@e.com']) assert.equal(normEmail(bad), null, String(bad));
});

test('save_email: saves on your own account, sends nothing, refuses an email someone else saved', async () => {
  const { deps, users, logs } = make();
  assert.equal((await call(deps, { action: 'save_email', email: 'paul@example.com' })).status, 401);
  assert.equal((await call(deps, { action: 'save_email', email: 'p@e.com' }, { token: 'tok-x' })).status, 403); // not a member
  assert.equal((await call(deps, { action: 'save_email', email: 'nope' }, { token: 'tok-paul' })).status, 400);
  const ok = await call(deps, { action: 'save_email', email: ' Paul@Example.com' }, { token: 'tok-paul' });
  assert.equal(ok.status, 200); assert.equal(ok.body.email, 'paul@example.com'); assert.equal(users.get('u-paul').email, 'paul@example.com');
  const taken = await call(deps, { action: 'save_email', email: 'dave@example.com' }, { token: 'tok-paul' });
  assert.equal(taken.status, 409); assert.match(taken.body.error, /already saved on another account/);
  assert.equal((await call(deps, { action: 'save_email', email: 'dave@example.com' }, { token: 'tok-dave' })).status, 200); // your own: fine
  assert.ok(logs.every((l) => !JSON.stringify(l).includes('@')), 'emails never go in the log');
});

test('sign_in: an email that was saved signs in to that account; an unknown one does not', async () => {
  const { deps, minted, members } = make();
  const ok = await call(deps, { action: 'sign_in', email: 'DAVE@example.com' });
  assert.equal(ok.status, 200); assert.equal(ok.body.token_hash, 'hash-dave@example.com'); assert.deepEqual(minted, ['dave@example.com']);
  const no = await call(deps, { action: 'sign_in', email: 'who@example.com' });
  assert.equal(no.status, 404); assert.equal(no.body.new_here, true);
  members.delete('u-dave'); // a user who is not (or no longer) a member
  assert.equal((await call(deps, { action: 'sign_in', email: 'dave@example.com' })).status, 404);
});

test('sign_in: too many tries from one place are slowed down', async () => {
  const { deps } = make();
  for (let i = 0; i < LIMITS.signInPerIp; i++) assert.notEqual((await call(deps, { action: 'sign_in', email: 'who@example.com' })).status, 429);
  assert.equal((await call(deps, { action: 'sign_in', email: 'dave@example.com' })).status, 429);
  assert.equal((await call(deps, { action: 'sign_in', email: 'dave@example.com' }, { ip: '9.9.9.9' })).status, 200); // somewhere else: fine
});

test('the door: browsers can ask first, POST only, JSON only, unknown actions refused, failures stay plain', async () => {
  const { deps } = make();
  assert.equal((await call(deps, null, { method: 'OPTIONS' })).status, 204);
  assert.equal((await call(deps, null, { method: 'GET' })).status, 405);
  assert.equal((await handle(new Request('https://x', { method: 'POST', body: 'not json' }), deps)).status, 400);
  assert.equal((await call(deps, { action: 'make_me_admin' })).status, 400);
  const broken = { ...deps, signInToken: async () => { throw new Error('boom secret detail'); } };
  const r = await call(broken, { action: 'sign_in', email: 'dave@example.com' });
  assert.equal(r.status, 500); assert.equal(r.body.error, 'Something went wrong. Try again.');
});

test('join: a fresh visitor joins with an email and a name, never as an admin; a used email or a member is refused', async () => {
  const { deps, users, members } = make();
  users.set('u-new', { token: 'tok-new', email: null });
  assert.equal((await call(deps, { action: 'join', email: 'new@example.com', name: 'Mike' })).status, 401);
  assert.equal((await call(deps, { action: 'join', email: 'new@example.com', name: 'M' }, { token: 'tok-new' })).status, 400);
  assert.equal((await call(deps, { action: 'join', email: 'bad', name: 'Mike' }, { token: 'tok-new' })).status, 400);
  const used = await call(deps, { action: 'join', email: 'dave@example.com', name: 'Mike' }, { token: 'tok-new' });
  assert.equal(used.status, 409); assert.match(used.body.error, /already has an account/);
  const ok = await call(deps, { action: 'join', email: ' New@Example.com ', name: '  Mike   Smith ' }, { token: 'tok-new' });
  assert.equal(ok.status, 200);
  assert.deepEqual(members.get('u-new'), { id: 'u-new', name: 'Mike Smith', merged_into: null });
  assert.equal(users.get('u-new').email, 'new@example.com');
  assert.equal((await call(deps, { action: 'join', email: 'other@example.com', name: 'Mike' }, { token: 'tok-new' })).status, 409); // already a member
});

test('join: at most a few new accounts an hour from one place', async () => {
  const { deps, users } = make();
  for (let i = 0; i < LIMITS.joinPerIp; i++) { users.set('u' + i, { token: 't' + i, email: null }); assert.equal((await call(deps, { action: 'join', email: `n${i}@example.com`, name: 'Name' + i }, { token: 't' + i })).status, 200); }
  users.set('u9', { token: 't9', email: null });
  assert.equal((await call(deps, { action: 'join', email: 'n9@example.com', name: 'Nine' }, { token: 't9' })).status, 429);
});
