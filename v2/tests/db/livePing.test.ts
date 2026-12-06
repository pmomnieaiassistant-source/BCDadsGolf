// The live ping on the real schema: a score change sends one tiny message on the round's channel, holding only the
// new version number; only people who may see the round may listen; and a failing ping never blocks a score.
// PGlite has no Supabase Realtime, so a stand-in `realtime` schema records what would be sent and applies the listening rule.
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryKV } from '../../src/data/kv';
import type { Rpc } from '../../src/data/rpc';
import { ServerBackend } from '../../src/data/server';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CAL = 3;
const R = '10000000-0000-4000-8000-0000000000d1';
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const card = () => PARS.map((par, i) => ({ id: `h${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1 }));
const migration = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'db', 'migrations', '20270101180000_live_ping.sql'), 'utf8');

describe.skipIf(!hasPg)('live ping', () => {
  let db: PG, ids: Record<number, string>, mem: Record<number, string>;
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAL]: await user(db, CAL, 'cal@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    mem = { [OLIVE]: (await as(db, ids[OLIVE]!, () => rows<{ id: string }>(db, 'select id from press.members')))[0]!.id };
    for (const [n, email, name] of [[BOB, 'bob@example.test', 'Bob'], [CAL, 'cal@example.test', 'Cal']] as const) {
      const t = (await as(db, ids[OLIVE]!, () => rows<{ token: string }>(db, `select token from press.issue_invitation($1)`, [email])))[0]!.token;
      mem[n] = (await as(db, ids[n]!, () => rows<{ m: string }>(db, `select press.redeem_invitation($1, $2) m`, [t, name])))[0]!.m;
    }
    const course = (await as(db, ids[OLIVE]!, () => rows<{ c: string }>(db, `select press.add_course('Harbor Links', 'Coast') c`)))[0]!.c;
    await as(db, ids[OLIVE]!, () => rows(db, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128)`, [course, JSON.stringify(card())]));
  });

  /** A stand-in for Supabase Realtime: send() records the message; the policy is the one in the migration. */
  async function fakeRealtime(failing = false) {
    await db.exec(`
      create schema realtime;
      create table realtime.messages (id serial primary key, topic text not null, extension text not null default 'broadcast', event text, payload jsonb, private boolean);
      create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
      create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$
        begin ${failing ? `raise exception 'realtime is down';` : `insert into realtime.messages (topic, event, payload, private) values (topic, event, payload, private);`} end $$;
      alter table realtime.messages enable row level security;
      grant usage on schema realtime to authenticated; grant select on realtime.messages to authenticated; grant execute on function realtime.topic() to authenticated;
    `);
    await db.exec(migration); // again, now that realtime exists: the same file the live project will run
  }

  async function startRound(who: number) {
    const rpc: Rpc = { async call<T>(fn: string, args: Record<string, unknown> = {}) {
      const keys = Object.keys(args);
      const named = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
      const vals = keys.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' && (!Array.isArray(v) || v.some((x) => x !== null && typeof x === 'object')) ? JSON.stringify(v) : v; });
      return (await as(db, ids[who]!, () => rows<{ v: T }>(db, `select press.${fn}(${named}) v`, vals)))[0]!.v;
    } };
    return new ServerBackend(rpc, new MemoryKV());
  }
  const score = (api: ServerBackend, n: number, gross: number) => api.command(R, { type: 'score', requestId: `s${n}`, participantId: 'p1', holeId: `h${n}`, patch: { gross }, at: '' });
  async function begin() {
    const api = await startRound(OLIVE);
    const me = await api.me(); const c = (await api.courses())[0]!; const t = c.tees[0]!;
    await api.startRound({ id: R, createdBy: me.id, createdAt: new Date().toISOString(), playDate: '2026-06-01', timeZone: 'UTC', scope: 'all',
      layout: { layoutId: t.layoutId!, version: 1, courseName: c.name, holes: t.holes, tee: t.tee },
      players: [{ id: 'p1', kind: 'member', name: me.name, memberId: me.id, index: 10 }, { id: 'p2', kind: 'member', name: 'Bob', memberId: mem[BOB]!, index: null }], games: [] });
    return api;
  }

  it('a score sends one message on the round’s channel, holding only the new version number', async () => {
    await fakeRealtime();
    const api = await begin();
    await db.exec('delete from realtime.messages');
    await score(api, 1, 5);
    const sent = await rows<{ topic: string; event: string; payload: unknown; private: boolean }>(db, 'select topic, event, payload, private from realtime.messages');
    expect(sent).toHaveLength(1);
    const rev = (await rows<{ revision: number }>(db, 'select revision from press.rounds where id = $1', [R]))[0]!.revision;
    expect(sent[0]).toEqual({ topic: `press-round:${R}`, event: 'revision', payload: { revision: rev }, private: true });
    await score(api, 2, 4);
    expect(await rows(db, 'select 1 from realtime.messages')).toHaveLength(2);
  });

  it('a score that is sent again (the same request) changes nothing and sends nothing', async () => {
    await fakeRealtime();
    const api = await begin();
    await score(api, 1, 5);
    const n = (await rows(db, 'select 1 from realtime.messages')).length;
    await score(api, 1, 5);
    expect((await rows(db, 'select 1 from realtime.messages')).length).toBe(n);
  });

  it('only people who may see the round may listen', async () => {
    await fakeRealtime();
    await begin(); // private round: Olive made it, Bob plays in it, Cal is only in the club
    const listen = (who: number, topic: string) => as(db, ids[who]!, async () => { await db.exec(`select set_config('realtime.topic', '${topic}', false)`); return (await rows(db, 'select 1 from realtime.messages')).length; });
    await db.exec(`select realtime.send('{"revision": 9}'::jsonb, 'revision', 'press-round:${R}', true); select realtime.send('{}'::jsonb, 'revision', 'press-round:not-an-id', true)`);
    expect(await listen(OLIVE, `press-round:${R}`)).toBeGreaterThan(0);
    expect(await listen(BOB, `press-round:${R}`)).toBeGreaterThan(0);
    expect(await listen(CAL, `press-round:${R}`)).toBe(0);
    expect(await listen(OLIVE, 'press-round:not-an-id')).toBe(0);
    expect(await listen(OLIVE, 'something-else')).toBe(0);
    await db.exec(`select set_config('realtime.topic', '', false)`);
  });

  it('a ping that fails never stops a score being saved', async () => {
    await fakeRealtime(true);
    const api = await begin();
    const after = await score(api, 1, 5);
    expect(after.scores.p1!.h1).toMatchObject({ gross: 5 });
    expect((await rows<{ gross: number }>(db, `select gross from press.hole_scores where round_id = $1 and hole_id = 'h1'`, [R]))[0]!.gross).toBe(5);
  });

  it('without Supabase Realtime (the local database) scoring works and the file runs twice', async () => {
    const api = await begin();
    await score(api, 1, 5);
    await db.exec(migration);
    await score(api, 2, 4);
    expect((await rows(db, 'select 1 from press.hole_scores where round_id = $1', [R])).length).toBe(2);
  });
});
