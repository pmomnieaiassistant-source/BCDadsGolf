// Challenges and sealed async matches through the `compete` server function, on real Postgres (spec §10, §19.4).
// Synthetic people only. The sentinel score 97 on the first golfer's last hole must never reach the other golfer early.
import { beforeEach, describe, expect, it } from 'vitest';
import { compete, CompeteError, type CompeteCommand, type Deps } from '../../server/compete';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CAROL = 3, EVE = 4;
const R1 = '10000000-0000-4000-8000-0000000000a1', R2 = '10000000-0000-4000-8000-0000000000b2';
let db: PG, ids: Record<number, string>, mem: Record<number, string>, layout: string;
let n = 0;

const SENTINEL = /"(aGross|bGross|own|gross)":97\b/; // Olive's hole 18, in any score field
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const card = () => PARS.map((par, i) => ({ id: `h${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1 }));
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const deps = (who: number): Deps => ({
  service: { q: (s, a = []) => as(db, null, () => rows(db, s, a), 'service_role') as never },
  asUser: { q: (s, a = []) => as(db, ids[who]!, () => rows(db, s, a)) as never },
  authUid: ids[who]!, now: () => new Date().toISOString(), uuid: () => `30000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
});
const call = (who: number, cmd: CompeteCommand) => compete(deps(who), cmd) as Promise<any>;
const terms = (over: Record<string, unknown> = {}) => ({
  holes: 'all', course: { kind: 'same', layoutId: layout }, teePolicy: 'same', allowancePct: 100, timing: 'async', firstPoster: 'proposer',
  tie: 'halved', spectators: 'scores', reuseRound: false, deadline: new Date(Date.now() + 14 * 864e5).toISOString(), ...over,
}) as never;
const startRound = (who: number, id: string) => q(ids[who]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: mem[who] }] })]);
const score = (who: number, round: string, hole: string, gross: number) => q(ids[who]!, `select press.set_score($1, 'me', $2, $3::jsonb, $4)`, [round, hole, JSON.stringify({ gross }), `${round}:${hole}:${gross}`]);
const finish = (who: number, round: string) => q(ids[who]!, `select press.set_round_status($1, 'finished', $2)`, [round, `fin:${round}`]);

describe.skipIf(!hasPg)('challenges and sealed matches', () => {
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

  it('offer, counter, accept: only the two golfers can see or move it', async () => {
    const c = await call(OLIVE, { action: 'offer', requestId: 'o1', opponent: mem[BOB]!, terms: terms() });
    expect(await call(OLIVE, { action: 'offer', requestId: 'o1', opponent: mem[BOB]!, terms: terms() })).toMatchObject({ id: c.id }); // retry
    expect(c).toMatchObject({ status: 'offered', waitingOn: mem[BOB] });
    await expect(call(OLIVE, { action: 'accept', requestId: 'a0', challengeId: c.id, version: 1 })).rejects.toThrow('the other golfer accepts');
    await expect(call(CAROL, { action: 'accept', requestId: 'a0', challengeId: c.id, version: 1 })).rejects.toThrow('No such challenge');
    await expect(call(EVE, { action: 'list' })).rejects.toThrow('Members only');
    const v2 = await call(BOB, { action: 'counter', requestId: 'c1', challengeId: c.id, terms: terms({ allowancePct: 90 }) });
    expect(v2.versions).toHaveLength(2);
    await expect(call(OLIVE, { action: 'accept', requestId: 'a1', challengeId: c.id, version: 1 })).rejects.toThrow('terms changed');
    const ok = await call(OLIVE, { action: 'accept', requestId: 'a2', challengeId: c.id, version: 2 });
    expect(ok).toMatchObject({ status: 'accepted', acceptedVersion: 2 });
    // Members read their own challenges directly; nobody else can, and nobody writes the table.
    expect(await q(ids[BOB]!, 'select status from press.challenges')).toEqual([{ status: 'accepted' }]);
    expect(await q(ids[CAROL]!, 'select status from press.challenges')).toEqual([]);
    await expect(q(ids[BOB]!, `update press.challenges set status = 'decided'`)).rejects.toThrow(/permission denied/i);
    // Different courses are open (owner's choice); each golfer then plays their own tees.
    expect(await call(OLIVE, { action: 'offer', requestId: 'o2', opponent: mem[BOB]!, terms: terms({ course: { kind: 'any' }, teePolicy: 'own' }) })).toMatchObject({ status: 'offered' });
    await expect(call(OLIVE, { action: 'offer', requestId: 'o4', opponent: mem[BOB]!, terms: terms({ course: { kind: 'any' }, teePolicy: 'same' }) })).rejects.toThrow('own tees');
    await expect(call(OLIVE, { action: 'offer', requestId: 'o3', opponent: mem[OLIVE]!, terms: terms() })).rejects.toThrow('someone else');
  });

  it('a sealed async match: the first card stays hidden, each chase hole releases exactly one pair', async () => {
    const c = await call(OLIVE, { action: 'offer', requestId: 'o', opponent: mem[BOB]!, terms: terms() });
    await call(BOB, { action: 'accept', requestId: 'a', challengeId: c.id, version: 1 });
    await startRound(OLIVE, R1);
    await call(OLIVE, { action: 'declare', requestId: 'd1', challengeId: c.id, roundId: R1 });
    // Olive plays: bogey everywhere and the sentinel 97 on the last hole. She shares the round with the club.
    for (let i = 1; i <= 17; i++) await score(OLIVE, R1, `h${i}`, PARS[i - 1]! + 1);
    await score(OLIVE, R1, 'h18', 97);
    await finish(OLIVE, R1);
    await q(ids[OLIVE]!, `select press.set_round_visibility($1, 'club')`, [R1]);
    // The seal beats the sharing setting: Bob and Carol cannot read Olive's round at all.
    for (const who of [BOB, CAROL]) {
      expect(await q(ids[who]!, 'select * from press.hole_scores where round_id = $1', [R1])).toEqual([]);
      await expect(q(ids[who]!, 'select press.round_state($1)', [R1])).rejects.toThrow('No such round');
    }
    await expect(call(OLIVE, { action: 'post_card', requestId: 'p0', challengeId: c.id })).rejects.toThrow('Both golfers must declare');
    await startRound(BOB, R2);
    await expect(call(BOB, { action: 'declare', requestId: 'dx', challengeId: c.id, roundId: R1 })).rejects.toThrow('your own rounds');
    await call(BOB, { action: 'declare', requestId: 'd2', challengeId: c.id, roundId: R2 });
    await expect(call(BOB, { action: 'post_card', requestId: 'p1', challengeId: c.id })).rejects.toThrow('Only the first golfer');
    let v = await call(OLIVE, { action: 'post_card', requestId: 'p2', challengeId: c.id });
    expect(v.status).toBe('first_submitted');
    expect(v.cells.every((x: any) => x.kind === 'concealed' && x.own != null)).toBe(true); // her own card is hers

    // Nobody reads the match table or the seals; the view is the only door.
    for (const t of ['matches', 'round_seals']) await expect(q(ids[BOB]!, `select * from press.${t}`)).rejects.toThrow(/permission denied/i);
    v = (await call(BOB, { action: 'view', challengeId: c.id })).match;
    expect(v.cells.every((x: any) => x.kind === 'concealed' && x.own === null)).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(SENTINEL);

    // Out of order, wrong golfer, stale copy: refused, and the refused hole leaves no score on Bob's card.
    await expect(call(BOB, { action: 'chase', requestId: 'x1', challengeId: c.id, expectedRevision: v.revision, holeId: 'h2', gross: 4 })).rejects.toThrow('not your next hole');
    expect(await q(ids[BOB]!, `select gross from press.hole_scores where round_id = $1`, [R2])).toEqual([]);
    await expect(call(OLIVE, { action: 'chase', requestId: 'x2', challengeId: c.id, expectedRevision: v.revision, holeId: 'h1', gross: 4 })).rejects.toThrow('Only the second golfer');
    await expect(call(BOB, { action: 'chase', requestId: 'x3', challengeId: c.id, expectedRevision: v.revision + 5, holeId: 'h1', gross: 4 })).rejects.toThrow('changed on another device');

    // Bob makes par on each hole. Every step reveals one pair, never the rest, and a retry changes nothing.
    let hole = 1;
    while (v.status !== 'match_decided') {
      const next = await call(BOB, { action: 'chase', requestId: `c${hole}`, challengeId: c.id, expectedRevision: v.revision, holeId: `h${hole}`, gross: PARS[hole - 1]! });
      expect(next.cells.filter((x: any) => x.kind === 'released')).toHaveLength(hole);
      expect(await call(BOB, { action: 'chase', requestId: `c${hole}`, challengeId: c.id, expectedRevision: v.revision, holeId: `h${hole}`, gross: PARS[hole - 1]! })).toEqual(next);
      if (next.status !== 'match_decided') expect(JSON.stringify(next)).not.toMatch(SENTINEL);
      v = next; hole++;
    }
    expect(v.result.winner).toBe('B');
    expect(hole - 1).toBeLessThan(18); // decided before the sentinel hole
    expect(JSON.stringify(v)).not.toMatch(SENTINEL);
    // Bob's own card got each committed hole through the normal round rules.
    expect((await q(ids[BOB]!, `select count(*)::int n from press.hole_scores where round_id = $1`, [R2]))[0]).toEqual({ n: hole - 1 });
    // The challenge is decided and the seal is lifted: the club can now read Olive's shared round.
    const done = await call(OLIVE, { action: 'view', challengeId: c.id });
    expect(done.challenge).toMatchObject({ status: 'decided', result: { winner: mem[BOB] } });
    expect((await q(ids[CAROL]!, 'select count(*)::int n from press.hole_scores where round_id = $1', [R1]))[0]).toEqual({ n: 18 });
  });

  it('a declared round cannot be swapped, reused, or one already started', async () => {
    const c = await call(OLIVE, { action: 'offer', requestId: 'o', opponent: mem[BOB]!, terms: terms() });
    await call(BOB, { action: 'accept', requestId: 'a', challengeId: c.id, version: 1 });
    await startRound(OLIVE, R1);
    await score(OLIVE, R1, 'h1', 5);
    await expect(call(OLIVE, { action: 'declare', requestId: 'd', challengeId: c.id, roundId: R1 })).rejects.toThrow('before you play');
    await startRound(OLIVE, R2);
    await call(OLIVE, { action: 'declare', requestId: 'd1', challengeId: c.id, roundId: R2 });
    await expect(call(OLIVE, { action: 'declare', requestId: 'd2', challengeId: c.id, roundId: R2 })).rejects.toThrow('already declared');
    const c2 = await call(OLIVE, { action: 'offer', requestId: 'o2', opponent: mem[CAROL]!, terms: terms() });
    await call(CAROL, { action: 'accept', requestId: 'a2', challengeId: c2.id, version: 1 });
    await expect(call(OLIVE, { action: 'declare', requestId: 'd3', challengeId: c2.id, roundId: R2 })).rejects.toThrow('another challenge');
  });

  it('a same-day challenge is scored by the server once both rounds are finished', async () => {
    const c = await call(OLIVE, { action: 'offer', requestId: 'o', opponent: mem[BOB]!, terms: terms({ timing: 'same_time', firstPoster: 'first_declared', spectators: 'result_only' }) });
    await call(BOB, { action: 'accept', requestId: 'a', challengeId: c.id, version: 1 });
    await startRound(OLIVE, R1); await startRound(BOB, R2);
    await call(OLIVE, { action: 'declare', requestId: 'd1', challengeId: c.id, roundId: R1 });
    await call(BOB, { action: 'declare', requestId: 'd2', challengeId: c.id, roundId: R2 });
    for (let i = 1; i <= 18; i++) { await score(OLIVE, R1, `h${i}`, PARS[i - 1]!); await score(BOB, R2, `h${i}`, PARS[i - 1]! + 2); }
    await expect(call(BOB, { action: 'settle', requestId: 's0', challengeId: c.id })).rejects.toThrow('must be finished');
    await finish(OLIVE, R1); await finish(BOB, R2);
    const s = await call(BOB, { action: 'settle', requestId: 's1', challengeId: c.id });
    expect(s).toMatchObject({ status: 'decided', result: { winner: mem[OLIVE] } });
    expect(s.result.label).toMatch(/& \d+$/);
    expect(await call(BOB, { action: 'settle', requestId: 's1', challengeId: c.id })).toEqual(s); // retry
  });

  it('played together: one round names both golfers, then settles like two', async () => {
    const c = await call(OLIVE, { action: 'offer', requestId: 'o', opponent: mem[BOB]!, terms: terms({ timing: 'same_time', firstPoster: 'first_declared', spectators: 'result_only' }) });
    const both = (id: string) => q(ids[OLIVE]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: mem[OLIVE] }, { pid: 'p2', kind: 'member', member_id: mem[BOB] }] })]);
    await both(R1);
    await expect(call(OLIVE, { action: 'play_together', requestId: 'p0', challengeId: c.id, roundId: R1 })).rejects.toThrow('Accept the terms');
    await call(BOB, { action: 'accept', requestId: 'a', challengeId: c.id, version: 1 });
    await expect(call(CAROL, { action: 'play_together', requestId: 'p1', challengeId: c.id, roundId: R1 })).rejects.toThrow('No such challenge');
    await expect(call(BOB, { action: 'play_together', requestId: 'p2', challengeId: c.id, roundId: R1 })).rejects.toThrow('keep score for'); // Olive's round
    await startRound(OLIVE, R2);
    await expect(call(OLIVE, { action: 'play_together', requestId: 'p3', challengeId: c.id, roundId: R2 })).rejects.toThrow('Both golfers');
    const named = await call(OLIVE, { action: 'play_together', requestId: 'p4', challengeId: c.id, roundId: R1 });
    expect(named.declared.sort()).toEqual([mem[OLIVE], mem[BOB]].sort());
    expect(await call(OLIVE, { action: 'play_together', requestId: 'p4', challengeId: c.id, roundId: R1 })).toEqual(named); // retry
    await expect(call(BOB, { action: 'play_together', requestId: 'p5', challengeId: c.id, roundId: R1 })).rejects.toThrow('already named');
    for (let i = 1; i <= 18; i++) {
      await score(OLIVE, R1, `h${i}`, PARS[i - 1]!);
      await q(ids[OLIVE]!, `select press.set_score($1, 'p2', $2, $3::jsonb, $4)`, [R1, `h${i}`, JSON.stringify({ gross: PARS[i - 1]! + 2 }), `b:${i}`]);
    }
    await finish(OLIVE, R1);
    expect(await call(BOB, { action: 'settle', requestId: 's', challengeId: c.id })).toMatchObject({ status: 'decided', result: { winner: mem[OLIVE] } });
  });

  it('errors carry a code the app can act on', async () => {
    const e = await call(CAROL, { action: 'view', challengeId: '30000000-0000-4000-8000-000000000999' }).catch((x) => x);
    expect(e).toBeInstanceOf(CompeteError);
    expect(e.code).toBe('not_found');
  });
});
