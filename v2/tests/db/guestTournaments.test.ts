// Guest links for tournaments, on real Postgres: a guest on a team sees the whole tournament with no member ids,
// opens their own card in the round their match is scored from, and enters only their own scores. Made-up golfers only.
import { beforeEach, describe, expect, it } from 'vitest';
import { compete, type CompeteCommand, type Deps, type TourPlan } from '../../server/compete';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CAROL = 3, EVE = 4;
const SAM = 'guest-sam00001', KIT = 'guest-kit00002';
const R = '61000000-0000-4000-8000-000000000001', R2 = '61000000-0000-4000-8000-000000000002';
const today = new Date().toISOString().slice(0, 10);
const card = Array.from({ length: 18 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: [4, 3, 5][i % 3]!, si: ((i * 7) % 18) + 1 }));
let db: PG, ids: Record<number, string>, mem: Record<number, string>, tour: string, layout: string, n = 0;

const q = <T = Record<string, unknown>>(uid: string | null, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const one = async <T = Record<string, unknown>>(uid: string | null, sql: string, args: unknown[] = []) => (await q<T>(uid, sql, args))[0]!;
const su = (sql: string, args: unknown[] = []) => rows(db, sql, args);
const deps = (who: number): Deps => ({
  service: { q: (s, a = []) => as(db, null, () => rows(db, s, a), 'service_role') as never },
  asUser: { q: (s, a = []) => as(db, ids[who]!, () => rows(db, s, a)) as never },
  authUid: ids[who]!, now: () => new Date().toISOString(), uuid: () => `51000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
});
const call = (who: number, cmd: CompeteCommand) => compete(deps(who), cmd) as Promise<any>;
const makeLink = (who: number, guest = SAM) => one<{ t: string }>(ids[who]!, 'select press.tour_guest_link_create($1, $2) t', [tour, guest]).then((r) => r.t);
const view = (token: string) => one<{ v: any }>(null, 'select press.tour_guest_view($1) v', [token]).then((r) => r.v);
const roundOf = (token: string, round = R) => one<{ v: any }>(null, 'select press.tour_guest_round($1, $2) v', [token, round]).then((r) => r.v);
const gscore = (token: string, hole: string, gross: number, req: string, round = R) =>
  one<{ v: any }>(null, 'select press.tour_guest_set_score($1, $2, $3, $4::jsonb, $5) v', [token, round, hole, JSON.stringify({ gross }), req]).then((r) => r.v);

describe.skipIf(!hasPg)('guest links for tournaments', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const join = async (who: number, email: string, name: string) => {
      const t = (await q<{ token: string }>(ids[OLIVE]!, 'select token from press.issue_invitation($1)', [email]))[0]!.token;
      return (await q<{ m: string }>(ids[who]!, 'select press.redeem_invitation($1, $2) m', [t, name]))[0]!.m;
    };
    mem = { [OLIVE]: (await one<{ id: string }>(ids[OLIVE]!, 'select id from press.members')).id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol'), [EVE]: await join(EVE, 'eve@example.test', 'Eve') };
    const plan: TourPlan = {
      name: 'Club Cup', startDate: today, endDate: today,
      teams: [{ name: 'Red', captain: mem[OLIVE]!, players: [mem[OLIVE]!, mem[BOB]!] }, { name: 'Blue', captain: mem[CAROL]!, players: [mem[CAROL]!, SAM, KIT] }],
      guests: [{ id: SAM, name: 'Sam Guest' }, { id: KIT, name: 'Kit Guest' }],
      sessions: [{ id: 's1', name: 'Singles', date: today, format: 'singles', holes: 'front', points: 1, matches: [
        { id: 'm1', sides: [[mem[OLIVE]!], [SAM]], result: null }, { id: 'm2', sides: [[mem[BOB]!], [mem[CAROL]!]], result: null }] }],
    };
    tour = (await call(OLIVE, { action: 'tour_create', requestId: 'c1', plan })).tournament.id;
    const course = (await one<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links', 'Coast') c`)).c;
    layout = (await one<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(card)])).l;
    for (const who of [OLIVE, BOB, CAROL]) await q(ids[who]!, 'select press.set_my_index(10.0, $1)', ['2026-01-01']);
    // Olive keeps score for Olive and Sam (a guest in the round, place "x"), plus Eve (a member not in the tournament).
    await q(ids[OLIVE]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R, layout_id: layout, scope: 'front', play_date: today,
      players: [{ pid: 'o', kind: 'member', member_id: mem[OLIVE] }, { pid: 'x', kind: 'guest', name: 'Sam', index: 10.0 }, { pid: 'e', kind: 'member', member_id: mem[EVE] }, { pid: 'y', kind: 'guest', name: 'Pat' }] })]);
    await call(OLIVE, { action: 'tour_link', requestId: 'l1', tournamentId: tour, matchId: 'm1', roundId: R, guestPids: { [SAM]: 'x' } });
    await su(`update press.features set enabled = true where id = 'guest_links'`);
  });

  it('a guest sees the whole tournament with names and no member ids', async () => {
    const t = await makeLink(CAROL); // a captain
    await q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, 'o', 'h1', JSON.stringify({ gross: 4 }), 's1']);
    await q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, 'e', 'h1', JSON.stringify({ gross: 9 }), 's2']);
    const v = await view(t);
    expect(v.guestId).toBe(SAM);
    expect(v.tournament.name).toBe('Club Cup');
    expect(v.tournament.seen).toBeUndefined();
    const text = JSON.stringify(v);
    for (const id of Object.values(mem)) expect(text).not.toContain(id);
    expect(v.tournament.organizer).toMatch(/^member-\d{4}$/);
    expect(v.names[v.tournament.organizer]).toBe('Olive');
    expect(Object.values(v.names).sort()).toEqual(['Bob', 'Carol', 'Olive']); // never Eve: she is not in it
    // The linked round: only the tournament's golfers, with their scores.
    const r = v.rounds[R];
    expect(r.players.map((p: any) => p.name)).toEqual(['Olive', 'Sam']);
    expect(r.gross).toEqual({ o: { h1: 4 }, x: {} });
    expect(v.cards).toEqual([{ matchId: 'm1', session: 'Singles', roundId: R, pid: 'x' }]);
  });

  it('a guest opens their card in their match\'s round and enters only their own scores', async () => {
    const t = await makeLink(OLIVE);
    const card = await roundOf(t);
    expect(card.pid).toBe('x');
    expect(card.round.createdBy).toBe('');
    expect(JSON.stringify(card)).not.toContain(mem[OLIVE]!);
    const after = await gscore(t, 'h1', 3, 'g1');
    expect(after.round.scores.x.h1.gross).toBe(3);
    const audit = await su(`select actor, guest_link, tour_guest_link, pid from press.round_audit where request_id = 'g1'`);
    expect(audit[0]).toMatchObject({ actor: mem[OLIVE], pid: 'x', guest_link: null });
    expect(audit[0]!.tour_guest_link).toBeTruthy();
    // A round that is not one of their matches: refused, even in the same club.
    await q(ids[BOB]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R2, layout_id: layout, scope: 'front', play_date: today, players: [{ pid: 'b', kind: 'member', member_id: mem[BOB] }, { pid: 'x', kind: 'guest', name: 'Sam' }] })]);
    await expect(roundOf(t, R2)).rejects.toThrow('not one of your matches');
    await expect(gscore(t, 'h1', 3, 'g2', R2)).rejects.toThrow('not one of your matches');
    // Kit has no round yet: their link shows the tournament but no card.
    const k = await makeLink(OLIVE, KIT);
    expect((await view(k)).cards).toEqual([]);
    await expect(roundOf(k)).rejects.toThrow('not one of your matches');
  });

  it('the match result comes from the round as the guest scores it', async () => {
    const t = await makeLink(OLIVE);
    for (const h of [1, 2, 3, 4, 5]) {
      await gscore(t, `h${h}`, card[h - 1]!.par - 1, `gs${h}`);
      await q(ids[OLIVE]!, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R, 'o', `h${h}`, JSON.stringify({ gross: card[h - 1]!.par }), `os${h}`]);
    }
    const v = await call(BOB, { action: 'tour_view', tournamentId: tour });
    expect(v.tournament.sessions[0].matches[0].result).toMatchObject({ winner: 1, label: '5 & 4', by: 'round' });
    const g = await view(t);
    expect(g.tournament.sessions[0].matches[0].result).toMatchObject({ winner: 1, label: '5 & 4', by: 'round' });
    expect(g.rounds[R]).toBeUndefined(); // decided: no round needed
  });

  it('who makes, sees and turns off links', async () => {
    await expect(makeLink(EVE)).rejects.toThrow('Only the organiser'); // a member, but not in it
    await expect(makeLink(OLIVE, 'guest-nobody00')).rejects.toThrow();
    await expect(one(ids[OLIVE]!, 'select press.tour_guest_link_create($1, $2)', [tour, 'guest-zzzzzzzz'])).rejects.toThrow('not in this tournament');
    const t1 = await makeLink(BOB);
    const t2 = await makeLink(BOB);
    await expect(view(t1)).rejects.toThrow('expired or been turned off');
    const list = (await one<{ l: any }>(ids[EVE]!, 'select press.tour_guest_link_list($1) l', [tour])).l;
    expect(list.links).toEqual([expect.objectContaining({ pid: SAM, by: 'Bob', mine: false })]);
    await expect(q(ids[CAROL]!, 'select press.tour_guest_link_stop($1, $2)', [tour, SAM])).rejects.toThrow();
    await q(ids[OLIVE]!, 'select press.tour_guest_link_stop($1, $2)', [tour, SAM]); // the organiser
    await expect(view(t2)).rejects.toThrow('turned off');
    await expect(q(ids[OLIVE]!, 'select * from press.tour_guest_links')).rejects.toThrow(/permission denied/);
  });

  it('the link stops 30 days after the later of the last day and the last round finished; removing the guest stops it', async () => {
    const t = await makeLink(OLIVE);
    await su(`update press.tournaments set doc = jsonb_set(jsonb_set(doc, '{endDate}', to_jsonb((current_date - 29)::text)), '{startDate}', to_jsonb((current_date - 29)::text))`);
    expect((await view(t)).guestId).toBe(SAM);
    await su(`update press.tournaments set doc = jsonb_set(jsonb_set(doc, '{endDate}', to_jsonb((current_date - 40)::text)), '{startDate}', to_jsonb((current_date - 40)::text))`);
    await expect(view(t)).rejects.toThrow('expired');
    // ...unless one of its rounds finished less than 30 days ago
    await q(ids[OLIVE]!, 'select press.set_round_status($1, $2, $3)', [R, 'finished', 'f1']);
    expect((await view(t)).guestId).toBe(SAM);
    await su(`update press.round_audit set at = now() - interval '31 days' where kind = 'status'`);
    await expect(view(t)).rejects.toThrow('expired');
    await su(`update press.round_audit set at = now() where kind = 'status'`);
    await su(`update press.tournaments set doc = doc - 'guests'`);
    await expect(view(t)).rejects.toThrow('expired');
  });

  it('a finished round is read-only; the switch off stops everything; bad tokens get one plain answer', async () => {
    const t = await makeLink(OLIVE);
    await q(ids[OLIVE]!, 'select press.set_round_status($1, $2, $3)', [R, 'finished', 'f1']);
    await expect(gscore(t, 'h1', 4, 'z1')).rejects.toThrow('finished');
    expect((await roundOf(t)).round.status).toBe('finished');
    for (const bad of ['', 'abc', 'f'.repeat(64)]) await expect(view(bad)).rejects.toThrow('expired or been turned off');
    await su(`update press.features set enabled = false where id = 'guest_links'`);
    await expect(view(t)).rejects.toThrow('switched off');
    await expect(makeLink(OLIVE)).rejects.toThrow('switched off');
  });

  it('a sealed round shows nothing', async () => {
    const t = await makeLink(OLIVE);
    await su('set session_replication_role = replica');
    await su(`insert into press.round_seals (round_id, challenge_id) values ('${R}', gen_random_uuid())`);
    await su('set session_replication_role = origin');
    expect((await view(t)).rounds[R]).toEqual({ id: R, sealed: true });
    await expect(roundOf(t)).rejects.toThrow('not one of your matches');
  });
});
