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

  it('a singles match scored from the golfers\' round: linked by a golfer in it, live status, result once decided (Phase 2)', async () => {
    const t = (await call(OLIVE, { action: 'tour_create', requestId: 'tl', plan: plan() })).tournament;
    const card = Array.from({ length: 18 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: [4, 3, 5][i % 3]!, si: ((i * 7) % 18) + 1 }));
    const course = (await q<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links', 'Coast') c`))[0]!.c;
    const layout = (await q<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(card)]))[0]!.l;
    for (const who of [OLIVE, CAROL]) await q(ids[who]!, 'select press.set_my_index(10.0, $1)', ['2026-01-01']);
    const R = '60000000-0000-4000-8000-000000000001', R18 = '60000000-0000-4000-8000-000000000002';
    const startRound = (id: string, scope: string) => q(ids[OLIVE]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id, layout_id: layout, scope, play_date: '2027-06-06',
      players: [{ pid: 'o', kind: 'member', member_id: mem[OLIVE] }, { pid: 'c', kind: 'member', member_id: mem[CAROL] }] })]);
    await startRound(R, 'front');
    await startRound(R18, 'all');
    const link = (who: number, matchId: string, roundId: string | null, rq: string) => call(who, { action: 'tour_link', requestId: rq, tournamentId: t.id, matchId, roundId });
    await expect(link(DAN, 'm2', R, 'l1')).rejects.toMatchObject({ code: 'forbidden' }); // not in the match, not a captain
    await expect(link(BOB, 'm3', R, 'l2')).rejects.toThrow('a round you are playing in');
    await expect(link(OLIVE, 'm2', R18, 'l3')).rejects.toThrow('front nine');
    await expect(link(OLIVE, 'm1', R, 'l4')).rejects.toThrow(); // four-ball over 18, and Bob and Dan are not in this round
    let v = await link(CAROL, 'm2', R, 'l5');
    expect(v.tournament.sessions[1].matches[0].roundId).toBe(R);
    expect(v.live.m2).toEqual({ state: 'waiting', headline: 'Not started' });
    const score = (pid: string, hole: number, gross: number) => q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, pid, `h${hole}`, JSON.stringify({ gross }), `${pid}${hole}`]);
    // Same handicaps, so no strokes. Olive makes birdies on 1 to 5, Carol pars: 2 up through 2, then 5 & 4 after 5.
    for (const h of [1, 2]) { await score('o', h, card[h - 1]!.par - 1); await score('c', h, card[h - 1]!.par); }
    v = await call(DAN, { action: 'tour_view', tournamentId: t.id });
    expect(v.live.m2).toEqual({ state: 'live', headline: 'Red 2 up through 2' });
    expect(v.tournament.sessions[1].matches[0].result).toBeNull();
    for (const h of [3, 4, 5]) { await score('o', h, card[h - 1]!.par - 1); await score('c', h, card[h - 1]!.par); }
    v = await call(DAN, { action: 'tour_view', tournamentId: t.id });
    expect(v.tournament.sessions[1].matches[0].result).toMatchObject({ winner: 0, label: '5 & 4', by: 'round' });
    expect(v.tournament.history.at(-1).what).toBe('Singles: result from the round');
    // recorded once: viewing again changes nothing, and a hand-entered result is refused now
    const again = await call(OLIVE, { action: 'tour_view', tournamentId: t.id });
    expect(again.tournament.history.length).toBe(v.tournament.history.length);
    await expect(call(CAROL, { action: 'tour_result', requestId: 'r9', tournamentId: t.id, matchId: 'm2', winner: 1, label: '1 up' })).rejects.toMatchObject({ code: 'state' });
    await expect(link(CAROL, 'm2', null, 'l6')).rejects.toThrow('already has a result');
  });

  it('a guest on a team: their match is scored from a round where the linker says which golfer they are', async () => {
    const SAM = 'guest-sam00001';
    const p = plan();
    p.teams[1].players.push(SAM);
    p.sessions = [{ id: 's3', name: 'Singles', date: '2027-06-06', format: 'singles', holes: 'front', points: 1, matches: [{ id: 'g1', sides: [[mem[OLIVE]!], [SAM]], result: null }] }];
    const parsed = parseCommand({ action: 'tour_create', requestId: 'tg', plan: { ...p, guests: [{ id: SAM, name: 'Sam Guest', extra: 1 }] } }) as any;
    expect(parsed.plan.guests).toEqual([{ id: SAM, name: 'Sam Guest' }]);
    const t = (await call(OLIVE, parsed)).tournament;
    expect(t.guests).toEqual([{ id: SAM, name: 'Sam Guest' }]);
    // A guest id not on the plan's own list is refused; a made-up id shape is refused by the parser.
    await expect(call(OLIVE, { action: 'tour_create', requestId: 'tg2', plan: p })).rejects.toThrow('missing');
    expect(() => parseCommand({ action: 'tour_create', requestId: 'a', plan: { ...p, teams: [p.teams[0], { ...p.teams[1], players: ['guest-X'] }] } })).toThrow('A golfer is not valid.');

    const card = Array.from({ length: 18 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: [4, 3, 5][i % 3]!, si: ((i * 7) % 18) + 1 }));
    const course = (await q<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links', 'Coast') c`))[0]!.c;
    const layout = (await q<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(card)]))[0]!.l;
    await q(ids[OLIVE]!, 'select press.set_my_index(10.0, $1)', ['2026-01-01']);
    const R = '60000000-0000-4000-8000-000000000009';
    await q(ids[OLIVE]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R, layout_id: layout, scope: 'front', play_date: '2027-06-06',
      players: [{ pid: 'o', kind: 'member', member_id: mem[OLIVE] }, { pid: 'x', kind: 'guest', name: 'Sam', index: 10.0 }] })]);
    const link = (guestPids: Record<string, string> | undefined, rq: string) => call(OLIVE, { action: 'tour_link', requestId: rq, tournamentId: t.id, matchId: 'g1', roundId: R, ...(guestPids ? { guestPids } : {}) });
    await expect(link(undefined, 'l1')).rejects.toThrow('which golfer in that round');
    await expect(link({ [SAM]: 'o' }, 'l2')).rejects.toThrow('which golfer in that round'); // a member's place, not a guest's
    const v = await link({ [SAM]: 'x' }, 'l3');
    expect(v.tournament.sessions[0].matches[0]).toMatchObject({ roundId: R, guestPids: { [SAM]: 'x' } });
    const score = (pid: string, hole: number, gross: number) => q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, pid, `h${hole}`, JSON.stringify({ gross }), `${pid}${hole}`]);
    // Equal handicaps. Sam birdies 1 to 5, Olive pars: Blue win 5 & 4.
    for (const h of [1, 2, 3, 4, 5]) { await score('x', h, card[h - 1]!.par - 1); await score('o', h, card[h - 1]!.par); }
    const done = await call(DAN, { action: 'tour_view', tournamentId: t.id });
    expect(done.tournament.sessions[0].matches[0].result).toMatchObject({ winner: 1, label: '5 & 4', by: 'round' });
  });

  it('a foursomes match is scored hole by hole on the match card kept in the tournament', async () => {
    const p = plan();
    p.sessions.push({ id: 's3', name: 'Foursomes', date: '2027-06-06', format: 'foursomes', holes: 'back', points: 1, matches: [{ id: 'm4', sides: [[mem[OLIVE]!, mem[BOB]!], [mem[CAROL]!, mem[DAN]!]], result: null }] });
    const t = (await call(OLIVE, { action: 'tour_create', requestId: 't1', plan: p })).tournament;
    const card = (who: number, rq: string, hole: number, won: 0 | 1 | 'h' | null) => call(who, { action: 'tour_card', requestId: rq, tournamentId: t.id, matchId: 'm4', hole, won });
    await expect(call(EVE, { action: 'tour_card', requestId: 'x', tournamentId: t.id, matchId: 'm4', hole: 1, won: 0 })).rejects.toThrow('Members only');
    await expect(card(BOB, 'k0', 2, 0)).rejects.toThrow('Mark hole 10 first');
    await card(BOB, 'k1', 1, 0);
    await card(CAROL, 'k2', 2, 'h');
    expect((await card(CAROL, 'k2', 2, 'h')).tournament.sessions[2].matches[0].card).toEqual([0, 'h']); // retry
    await card(CAROL, 'k3', 2, null); // takes back the last hole
    for (const [i, rq] of [[2, 'a'], [3, 'b'], [4, 'c'], [5, 'd']] as const) await card(OLIVE, rq, i, 0);
    // Five up with four to play after hole 14: decided, and the result goes in by itself.
    const m = (await call(DAN, { action: 'tour_view', tournamentId: t.id })).tournament.sessions[2].matches[0];
    expect(m.card).toEqual([0, 0, 0, 0, 0]);
    expect(m.result).toMatchObject({ winner: 0, label: '5 & 4' });
    await expect(card(OLIVE, 'e', 6, 0)).rejects.toMatchObject({ code: 'state' });
    expect(parseCommand({ action: 'tour_card', requestId: 'r', tournamentId: t.id, matchId: 'm4', hole: 1, won: 'h' })).toMatchObject({ won: 'h' });
    expect(() => parseCommand({ action: 'tour_card', requestId: 'r', tournamentId: t.id, matchId: 'm4', hole: 19, won: 0 })).toThrow();
    expect(() => parseCommand({ action: 'tour_card', requestId: 'r', tournamentId: t.id, matchId: 'm4', hole: 1, won: 2 })).toThrow();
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
