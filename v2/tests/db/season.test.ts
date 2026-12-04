// Championships through the `compete` server function, on real Postgres (spec §13). Synthetic people only.
import { beforeEach, describe, expect, it } from 'vitest';
import { compete, type CompeteCommand, type Deps } from '../../server/compete';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CAROL = 3, EVE = 4;
const R1 = '10000000-0000-4000-8000-0000000000a1', R2 = '10000000-0000-4000-8000-0000000000b2';
let db: PG, ids: Record<number, string>, mem: Record<number, string>, layout: string;
let n = 0;
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const card = () => PARS.map((par, i) => ({ id: `h${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1 }));
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const deps = (who: number): Deps => ({
  service: { q: (s, a = []) => as(db, null, () => rows(db, s, a), 'service_role') as never },
  asUser: { q: (s, a = []) => as(db, ids[who]!, () => rows(db, s, a)) as never },
  authUid: ids[who]!, now: () => new Date().toISOString(), uuid: () => `40000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
});
const call = (who: number, cmd: CompeteCommand) => compete(deps(who), cmd) as Promise<any>;
const today = () => new Date().toISOString().slice(0, 10);
const config = (o: Record<string, unknown> = {}) => ({ startDate: today(), weeks: 3, weekDays: 7, holes: 'all', course: { kind: 'same', layoutId: layout }, allowancePct: 100, points: { win: 2, tie: 1, loss: 0 }, playoffSize: 2, bestOf: 1, timeZone: 'UTC', ...o }) as never;
const startRound = (who: number, id: string) => q(ids[who]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: mem[who] }] })]);
const score = (who: number, round: string, hole: string, gross: number) => q(ids[who]!, `select press.set_score($1, 'me', $2, $3::jsonb, $4)`, [round, hole, JSON.stringify({ gross }), `${round}:${hole}:${gross}`]);
const finish = (who: number, round: string) => q(ids[who]!, `select press.set_round_status($1, 'finished', $2)`, [round, `fin:${round}`]);

describe.skipIf(!hasPg)('championships', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const join = async (who: number, email: string, name: string) => {
      const t = (await q<{ token: string }>(ids[OLIVE]!, 'select token from press.issue_invitation($1)', [email]))[0]!.token;
      return (await q<{ m: string }>(ids[who]!, 'select press.redeem_invitation($1, $2) m', [t, name]))[0]!.m;
    };
    mem = { [OLIVE]: (await q<{ id: string }>(ids[OLIVE]!, 'select id from press.members'))[0]!.id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol') };
    await q(ids[OLIVE]!, `select press.set_my_index(12.4, '2026-01-01')`);
    await q(ids[BOB]!, `select press.set_my_index(14.0, '2026-01-01')`);
    const course = (await q<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links') c`))[0]!.c;
    layout = (await q<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(card())]))[0]!.l;
  });

  it('a member creates a season; each fixture becomes an accepted challenge with fixed terms; the club can see it', async () => {
    const created = await call(CAROL, { action: 'season_create', requestId: 's1', name: 'Summer Cup', players: [mem[OLIVE]!, mem[BOB]!, mem[CAROL]!], config: config({ course: { kind: 'any' } }) });
    expect(await call(CAROL, { action: 'season_create', requestId: 's1', name: 'Summer Cup', players: [mem[OLIVE]!, mem[BOB]!, mem[CAROL]!], config: config() })).toMatchObject({ season: { id: created.season.id } }); // retry
    const s = created.season;
    expect(s).toMatchObject({ name: 'Summer Cup', organizer: mem[CAROL], status: 'regular' });
    expect(s.fixtures).toHaveLength(6); // three golfers, three weeks: one match and one week off each week
    const played = s.fixtures.filter((f: any) => f.challengeId);
    expect(played).toHaveLength(3);
    const mine = await call(OLIVE, { action: 'list' });
    expect(mine.filter((c: any) => c.season?.id === s.id)).toHaveLength(2);
    const c = mine.find((x: any) => x.season)!;
    expect(c).toMatchObject({ status: 'accepted', season: { name: 'Summer Cup' }, versions: [{ course: { kind: 'any' }, teePolicy: 'own', timing: 'async' }] });
    await expect(call(OLIVE, { action: 'cancel', requestId: 'x', challengeId: c.id, reason: 'busy' })).rejects.toThrow('championship match');
    expect((await call(BOB, { action: 'season_list' }))[0]).toMatchObject({ id: s.id, name: 'Summer Cup', week: 1 });
    expect((await call(BOB, { action: 'season_view', seasonId: s.id })).season.fixtures).toHaveLength(6);
    await expect(call(EVE, { action: 'season_list' })).rejects.toThrow('Members only');
    await expect(call(OLIVE, { action: 'season_create', requestId: 's2', name: 'Cup', players: [mem[OLIVE]!, '40000000-0000-4000-8000-999999999999'], config: config() })).rejects.toThrow('active members');
    await expect(call(OLIVE, { action: 'season_create', requestId: 's3', name: '', players: [mem[OLIVE]!, mem[BOB]!], config: config() })).rejects.toThrow('name');
    // Nobody reads or writes the season table directly.
    await expect(q(ids[BOB]!, 'select * from press.seasons')).rejects.toThrow(/permission denied/i);
  });

  it('a played sealed match lands in the standings; the organiser settles one not played; playoffs crown a champion', async () => {
    const { season } = await call(OLIVE, { action: 'season_create', requestId: 's', name: 'Spring Cup', players: [mem[OLIVE]!, mem[BOB]!], config: config({ weeks: 2 }) });
    const [w1, w2] = season.fixtures;
    // Week 1: a sealed match. Olive bogeys every hole, Bob makes par; Bob chases and wins.
    const first = w1.a === mem[OLIVE] ? OLIVE : BOB, second = first === OLIVE ? BOB : OLIVE;
    await startRound(first, R1); await startRound(second, R2);
    await call(first, { action: 'declare', requestId: 'd1', challengeId: w1.challengeId, roundId: R1 });
    await call(second, { action: 'declare', requestId: 'd2', challengeId: w1.challengeId, roundId: R2 });
    for (let i = 1; i <= 18; i++) await score(first, R1, `h${i}`, PARS[i - 1]! + (first === OLIVE ? 1 : 0));
    await finish(first, R1);
    let v = await call(first, { action: 'post_card', requestId: 'p', challengeId: w1.challengeId });
    v = (await call(second, { action: 'view', challengeId: w1.challengeId })).match;
    for (let h = 1; v.status !== 'match_decided'; h++) v = await call(second, { action: 'chase', requestId: `c${h}`, challengeId: w1.challengeId, expectedRevision: v.revision, holeId: `h${h}`, gross: PARS[h - 1]! + (second === OLIVE ? 1 : 0) });
    let s = (await call(CAROL, { action: 'season_view', seasonId: season.id })).season;
    expect(s.fixtures[0].result).toMatchObject({ how: 'played', outcome: w1.a === mem[BOB] ? 'A' : 'B' });

    // Week 2 was not played: only the organiser can settle it, with a reason. Its challenge is closed.
    await expect(call(BOB, { action: 'season_settle', requestId: 'x', seasonId: season.id, fixtureId: w2.id, outcome: 'A', reason: 'no show' })).rejects.toThrow('Only the organiser');
    s = (await call(OLIVE, { action: 'season_settle', requestId: 'st', seasonId: season.id, fixtureId: w2.id, outcome: 'void', reason: 'Rained out all week' })).season;
    expect(s.fixtures[1].result).toMatchObject({ how: 'void', reason: 'Rained out all week' });
    expect((await call(BOB, { action: 'view', challengeId: w2.challengeId })).challenge).toMatchObject({ status: 'cancelled' });

    // Playoffs: Bob (one win) is seeded first. The final is a new championship match between them.
    await expect(call(OLIVE, { action: 'season_playoffs', requestId: 'pw', seasonId: season.id, seeds: [mem[OLIVE]!, mem[BOB]!] })).rejects.toThrow('follow the standings');
    s = (await call(OLIVE, { action: 'season_playoffs', requestId: 'po', seasonId: season.id, seeds: [mem[BOB]!, mem[OLIVE]!] })).season;
    const final = s.fixtures.find((f: any) => f.stage === 'playoff');
    expect(final).toMatchObject({ a: mem[BOB], b: mem[OLIVE], game: 1 });
    expect((await call(BOB, { action: 'view', challengeId: final.challengeId })).challenge).toMatchObject({ status: 'accepted', season: { label: 'Final' } });
    s = (await call(OLIVE, { action: 'season_settle', requestId: 'fs', seasonId: season.id, fixtureId: final.id, outcome: 'B', reason: 'Bob conceded the final' })).season;
    expect([s.status, s.champion]).toEqual(['finished', mem[OLIVE]]);
  });
});
