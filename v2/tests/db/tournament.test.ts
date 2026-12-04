// Tournaments through the `compete` server function, on real Postgres (spec §12). Synthetic people only.
import { beforeEach, describe, expect, it } from 'vitest';
import { compete, type CompeteCommand, type Deps, type TourPlan } from '../../server/compete';
import { parseCommand } from '../../server/http';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CAROL = 3, DAN = 4, EVE = 5;
let db: PG, ids: Record<number, string>, mem: Record<number, string>;
let n = 0;
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const deps = (who: number): Deps => ({
  service: { q: (s, a = []) => as(db, null, () => rows(db, s, a), 'service_role') as never },
  asUser: { q: (s, a = []) => as(db, ids[who]!, () => rows(db, s, a)) as never },
  authUid: ids[who]!, now: () => '2027-06-05T12:00:00.000Z', uuid: () => `50000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
});
const call = (who: number, cmd: CompeteCommand) => compete(deps(who), cmd) as Promise<any>;
const plan = (): TourPlan => ({
  name: 'Club Cup', startDate: '2027-06-05', endDate: '2027-06-06',
  teams: [{ name: 'Red', captain: mem[OLIVE]!, players: [mem[OLIVE]!, mem[BOB]!] }, { name: 'Blue', captain: mem[CAROL]!, players: [mem[CAROL]!, mem[DAN]!] }],
  sessions: [
    { id: 's1', name: 'Four-ball', date: '2027-06-05', format: 'fourball', holes: 'all', points: 1, matches: [{ id: 'm1', sides: [[mem[OLIVE]!, mem[BOB]!], [mem[CAROL]!, mem[DAN]!]], result: null }] },
    { id: 's2', name: 'Singles', date: '2027-06-06', format: 'singles', holes: 'front', points: 1, matches: [{ id: 'm2', sides: [[mem[OLIVE]!], [mem[CAROL]!]], result: null }, { id: 'm3', sides: [[mem[BOB]!], [mem[DAN]!]], result: null }] },
  ],
});

describe.skipIf(!hasPg)('tournaments', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test'), [DAN]: await user(db, DAN, 'dan@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const join = async (who: number, email: string, name: string) => {
      const t = (await q<{ token: string }>(ids[OLIVE]!, 'select token from press.issue_invitation($1)', [email]))[0]!.token;
      return (await q<{ m: string }>(ids[who]!, 'select press.redeem_invitation($1, $2) m', [t, name]))[0]!.m;
    };
    mem = { [OLIVE]: (await q<{ id: string }>(ids[OLIVE]!, 'select id from press.members'))[0]!.id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol'), [DAN]: await join(DAN, 'dan@example.test', 'Dan') };
  });

  it('a member sets one up, the club sees it, golfers enter results, the organiser corrects', async () => {
    const created = await call(BOB, { action: 'tour_create', requestId: 't1', plan: plan() });
    const t = created.tournament;
    expect(t).toMatchObject({ name: 'Club Cup', organizer: mem[BOB] });
    expect((await call(BOB, { action: 'tour_create', requestId: 't1', plan: plan() })).tournament.id).toBe(t.id); // retry
    expect(await call(DAN, { action: 'tour_list' })).toEqual([{ id: t.id, name: 'Club Cup', organizer: mem[BOB], startDate: '2027-06-05', endDate: '2027-06-06', teams: ['Red', 'Blue'], units: [0, 0], total: 6, left: 6, winner: null, tied: false }]);

    // Carol plays in m2 and is Blue's captain: she can enter m1 and m2. Dan (in m3 only) cannot enter m2.
    await call(CAROL, { action: 'tour_result', requestId: 'r1', tournamentId: t.id, matchId: 'm1', winner: 1, label: '3 & 2' });
    await expect(call(DAN, { action: 'tour_result', requestId: 'r2', tournamentId: t.id, matchId: 'm2', winner: 1, label: '1 up' })).rejects.toMatchObject({ code: 'forbidden' });
    await call(DAN, { action: 'tour_result', requestId: 'r3', tournamentId: t.id, matchId: 'm3', winner: null, label: 'Halved' });
    await expect(call(OLIVE, { action: 'tour_result', requestId: 'r4', tournamentId: t.id, matchId: 'm3', winner: 0, label: '2 up' })).rejects.toMatchObject({ code: 'state' });
    expect((await call(OLIVE, { action: 'tour_list' }))[0]).toMatchObject({ units: [1, 3], left: 2, winner: null });

    // Only the organiser corrects, and the history keeps the old result.
    await expect(call(CAROL, { action: 'tour_correct', requestId: 'c1', tournamentId: t.id, matchId: 'm1', result: null, reason: 'oops' })).rejects.toMatchObject({ code: 'forbidden' });
    const fixed = await call(BOB, { action: 'tour_correct', requestId: 'c2', tournamentId: t.id, matchId: 'm1', result: { winner: 0, label: '1 up' }, reason: 'card checked' });
    expect(fixed.tournament.history.at(-1).what).toBe('Four-ball: result corrected (was Blue 3 & 2): card checked');
    const v = await call(DAN, { action: 'tour_view', tournamentId: t.id });
    expect(v.tournament.sessions[0].matches[0].result).toMatchObject({ winner: 0, label: '1 up', by: mem[BOB] });

    // The organiser can change the plan, but a match with a result keeps its golfers.
    const p = plan(); p.sessions[1]!.matches = [{ id: 'm2', sides: [[mem[BOB]!], [mem[CAROL]!]], result: null }, { id: 'm3', sides: [[mem[OLIVE]!], [mem[DAN]!]], result: null }];
    await expect(call(BOB, { action: 'tour_update', requestId: 'u1', tournamentId: t.id, plan: p })).rejects.toThrow('keeps its golfers');
    const p2 = { ...plan(), name: 'Club Cup 2027' };
    expect((await call(BOB, { action: 'tour_update', requestId: 'u2', tournamentId: t.id, plan: p2 })).tournament).toMatchObject({ name: 'Club Cup 2027', sessions: [{ matches: [{ result: { label: '1 up' } }] }, {}] });
    await expect(call(OLIVE, { action: 'tour_update', requestId: 'u3', tournamentId: t.id, plan: p2 })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('only club members, only through the function', async () => {
    const bad = plan(); bad.teams[1].players.push('50000000-0000-4000-8000-999999999999');
    await expect(call(OLIVE, { action: 'tour_create', requestId: 'x', plan: bad })).rejects.toThrow('active members');
    await expect(call(EVE, { action: 'tour_list' })).rejects.toThrow('Members only');
    await expect(call(OLIVE, { action: 'tour_create', requestId: 'y', plan: { ...plan(), name: '' } })).rejects.toThrow('name');
    const t = (await call(OLIVE, { action: 'tour_create', requestId: 'z', plan: plan() })).tournament;
    await expect(call(OLIVE, { action: 'tour_view', tournamentId: '50000000-0000-4000-8000-999999999998' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(q(ids[BOB]!, 'select * from press.tournaments')).rejects.toThrow(/permission denied/i);
    await expect(q(ids[OLIVE]!, `update press.tournaments set doc = '{}' where id = $1`, [t.id])).rejects.toThrow(/permission denied/i);
  });

  it('the request parser keeps only the plan’s own fields and refuses odd ones', () => {
    const p = plan() as any;
    p.sessions[0].matches[0].result = { winner: 0, label: '9 & 8' }; p.extra = 'x'; p.sessions[0].note = 'y';
    const c = parseCommand({ action: 'tour_create', requestId: 'a', plan: p }) as any;
    expect(c.plan.extra).toBeUndefined(); expect(c.plan.sessions[0].note).toBeUndefined(); expect(c.plan.sessions[0].matches[0].result).toBeNull();
    expect(() => parseCommand({ action: 'tour_create', requestId: 'a', plan: { ...plan(), sessions: [{ ...plan().sessions[0], format: 'wagers' }] } })).toThrow('A format is not valid.');
    expect(() => parseCommand({ action: 'tour_create', requestId: 'a', plan: { ...plan(), sessions: [{ ...plan().sessions[0], id: 'a b' }] } })).toThrow('A session id is not valid.');
    expect(() => parseCommand({ action: 'tour_result', requestId: 'a', tournamentId: p.id ?? '50000000-0000-4000-8000-000000000001', matchId: 'm1', winner: 2, label: '1 up' })).toThrow('Pick the winner.');
    expect(parseCommand({ action: 'tour_correct', requestId: 'a', tournamentId: '50000000-0000-4000-8000-000000000001', matchId: 'm1', result: null, reason: 'void' })).toMatchObject({ result: null });
  });
});
