// Guest scorecard links on real Postgres: a guest with a link (no sign-in) sees the round and enters only their own
// scores, while the round is in progress; the link stops 30 days after the round is finished. Made-up golfers only.
import { beforeEach, describe, expect, it } from 'vitest';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OWNER = 1, BOB = 2, CAROL = 3;
const R1 = '74000000-0000-4000-8000-000000000001';
const card = Array.from({ length: 9 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: [4, 3, 5][i % 3]!, si: i + 1 }));
const today = new Date().toISOString().slice(0, 10);
let db: PG, ids: Record<number, string>, mem: Record<number, string>, layout: string;

const q = <T = Record<string, unknown>>(uid: string | null, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const one = async <T = Record<string, unknown>>(uid: string | null, sql: string, args: unknown[] = []) => (await q<T>(uid, sql, args))[0]!;
const su = (sql: string, args: unknown[] = []) => rows(db, sql, args); // the database owner, for setting the clock and switches
const makeLink = (uid: string, pid = 'g1') => one<{ t: string }>(uid, 'select press.guest_link_create($1, $2) t', [R1, pid]).then((r) => r.t);
const view = (token: string, uid: string | null = null) => one<{ v: any }>(uid, 'select press.guest_view($1) v', [token]).then((r) => r.v);
const gscore = (token: string, hole: string, patch: Record<string, unknown>, req: string, before: Record<string, unknown> | null = null) =>
  one<{ v: any }>(null, 'select press.guest_set_score($1, $2, $3::jsonb, $4, $5::jsonb) v', [token, hole, JSON.stringify(patch), req, before && JSON.stringify(before)]).then((r) => r.v);
const mscore = (uid: string, pid: string, hole: string, gross: number, req: string) =>
  one(uid, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R1, pid, hole, JSON.stringify({ gross }), req]);
const status = (uid: string, s: string, req: string) => one(uid, 'select press.set_round_status($1, $2, $3)', [R1, s, req]);

async function join(n: number, email: string, name: string) {
  const inv = await one<{ token: string }>(ids[OWNER]!, 'select * from press.issue_invitation($1)', [email]);
  return (await one<{ m: string }>(ids[n]!, 'select press.redeem_invitation($1, $2) m', [inv.token, name])).m;
}

describe.skipIf(!hasPg)('guest scorecard links', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OWNER]: await user(db, OWNER, 'owner@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OWNER]]), 'service_role');
    mem = { [OWNER]: (await one<{ id: string }>(ids[OWNER]!, 'select id from press.members')).id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol') };
    const course = (await one<{ c: string }>(ids[OWNER]!, `select press.add_course('Harbor Links', 'Coast') c`)).c;
    layout = (await one<{ l: string }>(ids[OWNER]!, `select press.save_layout($1, 'Blue', $2::jsonb, 35.6, 125) l`, [course, JSON.stringify(card)])).l;
    await one(ids[OWNER]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R1, layout_id: layout, play_date: today, players: [
      { pid: 'o', kind: 'member', member_id: mem[OWNER] }, { pid: 'b', kind: 'member', member_id: mem[BOB] },
      { pid: 'g1', kind: 'guest', name: 'Gus', index: 8.1 }, { pid: 'g2', kind: 'guest', name: 'Gil' }] })]);
    await su(`update press.features set enabled = true where id = 'guest_links'`);
  });

  it('is refused everywhere while the switch is off', async () => {
    const t = await makeLink(ids[OWNER]!);
    await su(`update press.features set enabled = false where id = 'guest_links'`);
    await expect(view(t)).rejects.toThrow('switched off');
    await expect(gscore(t, 'h1', { gross: 4 }, 'x1')).rejects.toThrow('switched off');
    await expect(makeLink(ids[OWNER]!)).rejects.toThrow('switched off');
    await expect(q(ids[OWNER]!, 'select press.guest_link_list($1)', [R1])).rejects.toThrow('switched off');
  });

  it('only the scorekeeper or a golfer in the round makes one, and only for a guest; the token is stored only as a hash', async () => {
    const t = await makeLink(ids[BOB]!); // a golfer in the round
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    await expect(makeLink(ids[CAROL]!)).rejects.toThrow(); // not in the round (and it is private)
    await expect(makeLink(ids[OWNER]!, 'b')).rejects.toThrow('Only a guest');
    const stored = await su('select token_hash from press.guest_links');
    expect(JSON.stringify(stored)).not.toContain(t);
    await expect(q(ids[OWNER]!, 'select * from press.guest_links')).rejects.toThrow(/permission denied/);
  });

  it('a guest sees the whole round with no member ids, and enters only their own scores', async () => {
    const t = await makeLink(ids[OWNER]!);
    await mscore(ids[BOB]!, 'b', 'h1', 5, 'm1');
    const v = await view(t);
    expect(v.pid).toBe('g1');
    expect(v.round.scores.b.h1.gross).toBe(5); // everyone's card
    expect(v.round.createdBy).toBe('');
    expect(v.round.participants.map((p: any) => p.name)).toEqual(['Olive', 'Bob', 'Gus', 'Gil']);
    expect(JSON.stringify(v)).not.toContain(mem[OWNER]!);
    expect(JSON.stringify(v)).not.toContain(mem[BOB]!);

    const after = await gscore(t, 'h1', { gross: 4, putts: 2 }, 'g-1');
    expect(after.round.scores.g1.h1).toMatchObject({ gross: 4, putts: 2, gir: { value: true, source: 'derived' } });
    // The same request again changes nothing (a retry after a lost reply).
    const rev = after.round.revision;
    expect((await gscore(t, 'h1', { gross: 9 }, 'g-1')).round.revision).toBe(rev);
    // The same checks as a member's score.
    await expect(gscore(t, 'h1', { gross: 0 }, 'g-2')).rejects.toThrow('whole number');
    await expect(gscore(t, 'h99', { gross: 4 }, 'g-3')).rejects.toThrow('not part of this round');
    await expect(gscore(t, 'h1', { owner: 1 }, 'g-4')).rejects.toThrow('Unknown score field');
    // The audit names the link the change came through.
    const audit = await su(`select actor, guest_link, pid from press.round_audit where request_id = 'g-1'`);
    expect(audit[0]).toMatchObject({ actor: mem[OWNER], pid: 'g1' });
    expect(audit[0]!.guest_link).toBeTruthy();
  });

  it('a guest can only ever write their own card, whatever they send', async () => {
    const t = await makeLink(ids[OWNER]!);
    await gscore(t, 'h2', { gross: 3 }, 'g-a');
    const s = (await view(t)).round.scores;
    expect(s.g1.h2.gross).toBe(3);
    expect(s.g2.h2).toBeUndefined();
    expect(s.b.h2).toBeUndefined();
    // There is no argument naming whose card: the function takes the guest from the link.
    const args = await su(`select pg_get_function_identity_arguments('press.guest_set_score(text, text, jsonb, text, jsonb)'::regprocedure) a`);
    expect(args[0]!.a).not.toMatch(/pid/);
  });

  it('a change on top of another phone\'s newer score is a conflict, as for members', async () => {
    const t = await makeLink(ids[OWNER]!);
    await mscore(ids[OWNER]!, 'g1', 'h3', 6, 'm-x'); // the scorekeeper typed the guest's score
    await expect(gscore(t, 'h3', { gross: 5 }, 'g-c', { gross: null })).rejects.toThrow('changed on another phone');
    expect((await gscore(t, 'h3', { gross: 5 }, 'g-d', { gross: 6 })).round.scores.g1.h3.gross).toBe(5);
  });

  it('a finished round is read-only for the guest; the link stops 30 days after it finished', async () => {
    const t = await makeLink(ids[OWNER]!);
    await status(ids[OWNER]!, 'finished', 's1');
    await expect(gscore(t, 'h1', { gross: 4 }, 'g-f')).rejects.toThrow('finished');
    expect((await view(t)).round.status).toBe('finished');
    await su(`update press.round_audit set at = now() - interval '29 days' where kind = 'status'`);
    expect((await view(t)).round.status).toBe('finished');
    await su(`update press.round_audit set at = now() - interval '31 days' where kind = 'status'`);
    await expect(view(t)).rejects.toThrow('expired or been turned off');
    await expect(makeLink(ids[OWNER]!)).rejects.toThrow('more than 30 days');
  });

  it('a deleted round stops its links at once', async () => {
    const t = await makeLink(ids[OWNER]!);
    await status(ids[OWNER]!, 'abandoned', 's-del');
    await expect(view(t)).rejects.toThrow('expired or been turned off');
  });

  it('a round never finished stops its links 30 days after its play date', async () => {
    const t = await makeLink(ids[OWNER]!);
    await su(`update press.rounds set play_date = current_date - 29`);
    expect((await view(t)).pid).toBe('g1');
    await su(`update press.rounds set play_date = current_date - 32`);
    await expect(view(t)).rejects.toThrow('expired');
  });

  it('a new link turns the old one off; the scorekeeper or its maker can turn one off, nobody else', async () => {
    const t1 = await makeLink(ids[BOB]!);
    const t2 = await makeLink(ids[BOB]!);
    await expect(view(t1)).rejects.toThrow('expired or been turned off');
    expect((await view(t2)).pid).toBe('g1');
    const list = (await one<{ l: any }>(ids[OWNER]!, 'select press.guest_link_list($1) l', [R1])).l;
    expect(list.links).toHaveLength(1);
    expect(list.links[0]).toMatchObject({ pid: 'g1', by: 'Bob', mine: false });
    await expect(q(ids[CAROL]!, 'select press.guest_link_stop($1, $2)', [R1, 'g1'])).rejects.toThrow();
    await q(ids[OWNER]!, 'select press.guest_link_stop($1, $2)', [R1, 'g1']); // the scorekeeper
    await expect(view(t2)).rejects.toThrow('turned off');
    const t3 = await makeLink(ids[BOB]!);
    await q(ids[BOB]!, 'select press.guest_link_stop($1, $2)', [R1, 'g1']); // its maker
    await expect(view(t3)).rejects.toThrow('turned off');
  });

  it('a wrong, empty or made-up token gets the same plain answer', async () => {
    await makeLink(ids[OWNER]!);
    for (const bad of ['', 'abc', 'f'.repeat(64), "'; drop table press.rounds; --"]) await expect(view(bad)).rejects.toThrow('expired or been turned off');
    await expect(one(null, 'select press.guest_view(null) v')).rejects.toThrow('expired or been turned off');
  });

  it('a sealed match round shows nothing through a link and cannot get one', async () => {
    const t = await makeLink(ids[OWNER]!);
    await su('set session_replication_role = replica');
    await su(`insert into press.round_seals (round_id, challenge_id) values ('${R1}', gen_random_uuid())`);
    await su('set session_replication_role = origin');
    await expect(view(t)).rejects.toThrow('expired or been turned off');
    await expect(makeLink(ids[OWNER]!)).rejects.toThrow('sealed');
  });

  it('a link stops if the member who made it is suspended', async () => {
    const t = await makeLink(ids[BOB]!);
    await q(ids[OWNER]!, `select press.set_member_status($1, 'suspended')`, [mem[BOB]]);
    await expect(view(t)).rejects.toThrow('expired or been turned off');
  });

  it('members\' own scoring and reading work as before; only the scorekeeper changes a guest\'s card', async () => {
    await mscore(ids[OWNER]!, 'g2', 'h1', 4, 'm-1');
    await expect(mscore(ids[BOB]!, 'g2', 'h1', 5, 'm-2')).rejects.toThrow('cannot change'); // was allowed before this fix
    await su(`update press.rounds set visibility = 'club'`);
    await expect(mscore(ids[CAROL]!, 'g2', 'h1', 5, 'm-3')).rejects.toThrow('cannot change'); // any club member, before
    await mscore(ids[BOB]!, 'b', 'h1', 5, 'm-4');
    await su(`update press.rounds set visibility = 'private'`);
    const s = (await one<{ s: any }>(ids[BOB]!, 'select press.round_state($1) s', [R1])).s;
    expect(s.createdBy).toBe(mem[OWNER]);
    expect(s.scores.g2.h1.gross).toBe(4);
    await expect(q(ids[CAROL]!, 'select press.round_state($1)', [R1])).rejects.toThrow('No such round');
  });
});
