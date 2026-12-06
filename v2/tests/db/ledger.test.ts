// The money ledger on real Postgres. Made-up golfers: Olive (owner), Bob, Carol and Eve.
import { beforeEach, describe, expect, it } from 'vitest';
import { compete, type CompeteCommand, type Deps } from '../../server/compete';
import { balancesFor, betNet, type Net } from '../../src/domain/ledger/ledger';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CAROL = 3, EVE = 4;
const R = '71000000-0000-4000-8000-000000000001', G = '71000000-0000-4000-8000-0000000000aa';
const E = (n: number) => `72000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const today = new Date().toISOString().slice(0, 10);
const card = Array.from({ length: 18 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: [4, 3, 5][i % 3]!, si: ((i * 7) % 18) + 1 }));
let db: PG, ids: Record<number, string>, mem: Record<number, string>, n = 0;

const q = <T = Record<string, unknown>>(uid: string | null, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const one = async <T = Record<string, unknown>>(uid: string | null, sql: string, args: unknown[] = []) => (await q<T>(uid, sql, args))[0]!;
const v = (who: number, sql: string, args: unknown[] = []) => one<{ v: any }>(ids[who]!, `select ${sql} v`, args).then((r) => r.v);
const deps = (who: number): Deps => ({
  service: { q: (s, a = []) => as(db, null, () => rows(db, s, a), 'service_role') as never },
  asUser: { q: (s, a = []) => as(db, ids[who]!, () => rows(db, s, a)) as never },
  authUid: ids[who]!, now: () => new Date().toISOString(), uuid: () => `73000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
});
const call = (who: number, cmd: CompeteCommand) => compete(deps(who), cmd) as Promise<any>;
const cost = (who: number, id: string, amount: number, payer: number, shares: Record<number, number>, round: string | null = null) =>
  v(who, 'press.ledger_add_cost($1, $2, $3, $4, $5::jsonb, $6)', [id, 'Beers', amount, mem[payer], JSON.stringify(Object.fromEntries(Object.entries(shares).map(([k, c]) => [mem[Number(k)], c]))), round]);
const bet = (who: number, id: string, amount: number, sides: number[][], round: string | null = null) =>
  v(who, 'press.ledger_add_bet($1, $2, $3, $4::jsonb, $5)', [id, 'Back nine', amount, JSON.stringify(sides.map((s) => s.map((x) => mem[x]))), round]);
const home = (who: number) => v(who, 'press.ledger_home()');
const balances = async (who: number) => {
  const h = await home(who);
  const name = Object.fromEntries(Object.entries(mem).map(([k, id]) => [id, Number(k)]));
  const b = balancesFor(mem[who]!, h.entries.filter((e: any) => e.status !== 'void').map((e: any) => e.net as Net));
  return Object.fromEntries(Object.entries(b).map(([id, c]) => [name[id], c]));
};

describe.skipIf(!hasPg)('the money ledger', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const join = async (who: number, email: string, name: string) => {
      const t = (await q<{ token: string }>(ids[OLIVE]!, 'select token from press.issue_invitation($1)', [email]))[0]!.token;
      return (await q<{ m: string }>(ids[who]!, 'select press.redeem_invitation($1, $2) m', [t, name]))[0]!.m;
    };
    mem = { [OLIVE]: (await one<{ id: string }>(ids[OLIVE]!, 'select id from press.members')).id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol'), [EVE]: await join(EVE, 'eve@example.test', 'Eve') };
    await rows(db, `update press.features set enabled = true where id = 'ledger'`);
  });

  it('refuses everything while the switch is off', async () => {
    await rows(db, `update press.features set enabled = false where id = 'ledger'`);
    await expect(home(OLIVE)).rejects.toThrow('not switched on');
    await expect(cost(OLIVE, E(1), 3000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000, [CAROL]: 1000 })).rejects.toThrow('not switched on');
  });

  it('a shared cost counts at once; only the people in it see it; shares must add up', async () => {
    const e = await cost(OLIVE, E(1), 3000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000, [CAROL]: 1000 });
    expect(e.net).toEqual({ [mem[BOB]!]: -1000, [mem[CAROL]!]: -1000, [mem[OLIVE]!]: 2000 });
    expect(e.status).toBe('final');
    expect(await balances(OLIVE)).toEqual({ [BOB]: 1000, [CAROL]: 1000 });
    expect(await balances(BOB)).toEqual({ [OLIVE]: -1000 });
    expect((await home(EVE)).entries).toEqual([]);
    await expect(v(EVE, 'press.ledger_entry($1)', [E(1)])).rejects.toThrow('No such entry');
    await expect(cost(OLIVE, E(2), 3000, OLIVE, { [BOB]: 1000, [CAROL]: 1000 })).rejects.toThrow('add up');
    // an entry with no round or tournament must include whoever adds it
    await expect(cost(OLIVE, E(3), 2000, BOB, { [CAROL]: 1000, [EVE]: 1000 })).rejects.toThrow('part of');
    // a retry with the same id gives the same entry, not a second one
    await cost(OLIVE, E(1), 3000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000, [CAROL]: 1000 });
    expect((await home(OLIVE)).entries).toHaveLength(1);
  });

  it('a bet: anyone in it marks the result; a change is noted; the database splits the pot exactly as the app does', async () => {
    await bet(OLIVE, E(1), 2000, [[OLIVE], [BOB]]);
    expect(await balances(OLIVE)).toEqual({}); // open: no money until the result
    await expect(v(EVE, 'press.ledger_settle_bet($1, 1)', [E(1)])).rejects.toThrow(/someone in the bet/);
    await v(BOB, 'press.ledger_settle_bet($1, 1)', [E(1)]);
    expect(await balances(OLIVE)).toEqual({ [BOB]: -2000 });
    const changed = await v(OLIVE, 'press.ledger_settle_bet($1, null)', [E(1)]);
    expect(changed.net).toEqual({});
    expect(changed.thread.map((c: any) => c.body)).toEqual(['Bob marked it Bob won.', 'Olive marked it halved (changed).']);
    // two against one, 5 cents each: the winners' 5-cent pot splits 3 and 2, spare cent to the first by id
    const sides = [[OLIVE, BOB], [CAROL]];
    const e = await bet(CAROL, E(2), 5, sides);
    const settled = await v(CAROL, 'press.ledger_settle_bet($1, 0)', [e.id]);
    expect(settled.net).toEqual(betNet([sides[0]!.map((x) => mem[x]!), sides[1]!.map((x) => mem[x]!)], 5, 0));
  });

  it('netting: beers, a bet and a payment come out to one balance with each person', async () => {
    await cost(OLIVE, E(1), 3000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000, [CAROL]: 1000 });
    await bet(BOB, E(2), 2000, [[OLIVE], [BOB]]);
    await v(BOB, 'press.ledger_settle_bet($1, 1)', [E(2)]);
    await v(CAROL, 'press.ledger_pay($1, $2, $3, $4)', [E(3), mem[CAROL], mem[OLIVE], 500]);
    expect(await balances(OLIVE)).toEqual({ [BOB]: -1000, [CAROL]: 500 });
    await expect(v(EVE, 'press.ledger_pay($1, $2, $3, $4)', [E(4), mem[CAROL], mem[OLIVE], 500])).rejects.toThrow('two people');
  });

  it('only whoever added an entry voids it, with a reason; it stays in the history and leaves every balance', async () => {
    await cost(OLIVE, E(1), 3000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000, [CAROL]: 1000 });
    await expect(v(BOB, 'press.ledger_void($1, $2)', [E(1), 'Not mine'])).rejects.toThrow('Only whoever added it');
    await expect(v(OLIVE, 'press.ledger_void($1, $2)', [E(1), ' '])).rejects.toThrow('Say why');
    const e = await v(OLIVE, 'press.ledger_void($1, $2)', [E(1), 'Wrong amount']);
    expect(e.status).toBe('void');
    expect(e.thread.at(-1).body).toBe('Olive voided it: Wrong amount');
    expect(await balances(BOB)).toEqual({});
    expect((await home(BOB)).entries[0].status).toBe('void');
  });

  it('comments: anyone who can see an entry can argue it; nobody else', async () => {
    await cost(OLIVE, E(1), 3000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000, [CAROL]: 1000 });
    const e = await v(BOB, 'press.ledger_comment($1, $2, $3)', [E(9), E(1), 'I only had one']);
    expect(e.thread.map((c: any) => [c.name, c.body])).toEqual([['Bob', 'I only had one']]);
    expect(e.comments).toBe(1);
    await expect(v(EVE, 'press.ledger_comment($1, $2, $3)', [E(10), E(1), 'hi'])).rejects.toThrow('No such entry');
  });

  it("a round's money: everyone in the round sees it; only people in the round can be in it", async () => {
    const course = (await one<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links', 'Coast') c`)).c;
    const layout = (await one<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(card)])).l;
    for (const who of [OLIVE, BOB, EVE]) await q(ids[who]!, 'select press.set_my_index(10.0, $1)', ['2026-01-01']);
    await q(ids[OLIVE]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R, layout_id: layout, scope: 'front', play_date: today,
      players: [{ pid: 'o', kind: 'member', member_id: mem[OLIVE] }, { pid: 'b', kind: 'member', member_id: mem[BOB] }, { pid: 'e', kind: 'member', member_id: mem[EVE] }, { pid: 'x', kind: 'guest', name: 'Sam' }] })]);
    await cost(OLIVE, E(1), 2000, OLIVE, { [OLIVE]: 1000, [BOB]: 1000 }, R);
    expect((await v(EVE, 'press.ledger_for($1, null)', [R])).entries.map((e: any) => e.id)).toEqual([E(1)]); // in the round, not in the entry
    await expect(v(CAROL, 'press.ledger_for($1, null)', [R])).rejects.toThrow('Only people in this round');
    await expect(cost(OLIVE, E(2), 2000, OLIVE, { [OLIVE]: 1000, [CAROL]: 1000 }, R)).rejects.toThrow('must be in this round');

    // A stake on match play between Olive and Bob; Eve keeps no score, so cannot set one; a game with a guest cannot carry one.
    await q(ids[OLIVE]!, `select press.add_game($1, $2, 'match', 'match-1', '{"net": false}', $3, null, 'g1')`, [R, G, ['o', 'b']]);
    await expect(v(EVE, 'press.ledger_set_stake($1, $2, 1000)', [R, G])).rejects.toThrow('Only the scorekeeper');
    expect(await v(OLIVE, 'press.ledger_set_stake($1, $2, 1000)', [R, G])).toEqual([{ gameId: G, cents: 1000 }]);
    const G2 = '71000000-0000-4000-8000-0000000000bb';
    await q(ids[OLIVE]!, `select press.add_game($1, $2, 'skins', 'skins-1', '{}', $3, null, 'g2')`, [R, G2, ['o', 'x']]);
    await expect(v(OLIVE, 'press.ledger_set_stake($1, $2, 500)', [R, G2])).rejects.toThrow('every golfer in the game to be a member');

    // Olive wins holes 1 and 2, the rest halved: Olive 2 up. Not paid out until the round is finished.
    for (const [i, h] of card.slice(0, 9).entries()) {
      await q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, 'o', h.id, JSON.stringify({ gross: h.par }), `so${i}`]);
      await q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, 'b', h.id, JSON.stringify({ gross: h.par + (i < 2 ? 1 : 0) }), `sb${i}`]);
    }
    await expect(call(BOB, { action: 'ledger_post', roundId: R })).rejects.toThrow('once the round is finished');
    await q(ids[OLIVE]!, 'select press.set_round_status($1, $2, $3)', [R, 'finished', 'fin']);
    await expect(v(OLIVE, 'press.ledger_set_stake($1, $2, 5000)', [R, G])).rejects.toThrow('before the round is finished');
    await expect(call(CAROL, { action: 'ledger_post', roundId: R })).rejects.toThrow();
    expect(await call(BOB, { action: 'ledger_post', roundId: R })).toEqual({ posted: [G], skipped: [] });
    await call(BOB, { action: 'ledger_post', roundId: R }); // again: nothing new
    const games = (await v(BOB, 'press.ledger_for($1, null)', [R])).entries.filter((e: any) => e.kind === 'game');
    expect(games).toHaveLength(1);
    expect(games[0].net).toEqual({ [mem[BOB]!]: -1000, [mem[OLIVE]!]: 1000 });
    expect(await balances(BOB)).toEqual({ [OLIVE]: -2000 }); // $10 beers + $10 match
    // Only the server writes game money; members cannot.
    await expect(q(ids[BOB]!, 'select press.ledger_put_game($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)', [mem[BOB], R, G, 'x', 'match', '{}', '{}'])).rejects.toThrow(/permission denied/i);
    // A corrected score changes the money, and the thread says so.
    await q(ids[OLIVE]!, 'select press.set_round_status($1, $2, $3)', [R, 'in_progress', 'reopen']);
    await q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, 'b', 'h1', JSON.stringify({ gross: card[0]!.par }), 'fix']);
    await q(ids[OLIVE]!, 'select press.set_round_status($1, $2, $3)', [R, 'finished', 'fin2']);
    await call(OLIVE, { action: 'ledger_post', roundId: R });
    const again = await v(OLIVE, 'press.ledger_entry($1)', [games[0].id]);
    expect(again.net).toEqual({ [mem[BOB]!]: -1000, [mem[OLIVE]!]: 1000 }); // still 1 up: the same $10
    expect(again.thread).toEqual([]);
  });

  it('a Venmo username: checked, shown to the club', async () => {
    await expect(v(BOB, 'press.ledger_set_venmo($1)', ['bob smith'])).rejects.toThrow('Venmo username');
    await one(ids[BOB]!, 'select press.ledger_set_venmo($1)', ['@Bob-Golf']);
    expect((await home(OLIVE)).people.find((p: any) => p.id === mem[BOB]).venmo).toBe('Bob-Golf');
  });
});
