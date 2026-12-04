// ServerBackend against the real schema (spec §18): the app's data boundary, offline queue and server truth.
// The REST route is replaced by a shim that calls the same database functions with the same named arguments.
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryKV } from '../../src/data/kv';
import { fromPg, RpcError, type Rpc } from '../../src/data/rpc';
import { ServerBackend } from '../../src/data/server';
import type { RoundDraft } from '../../src/domain/round/round';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2;
let db: PG, ids: Record<number, string>, mem: Record<number, string>;
const SETOF = new Set(['my_rounds', 'invitation_status', 'issue_invitation']);
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const card = () => PARS.map((par, i) => ({ id: `h${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1, ...(i === 17 ? { altPar: 6 } : {}) }));

/** The REST route, for tests: named arguments, objects sent as JSON, Postgres errors mapped the same way. */
function shim(who: number, net = { up: true }): Rpc & { net: { up: boolean } } {
  return {
    net,
    async call<T>(fn: string, args: Record<string, unknown> = {}) {
      if (!net.up) throw new RpcError('network', 'No signal.', true);
      const keys = Object.keys(args);
      const named = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
      const vals = keys.map((k) => { const v = args[k]; return v !== null && typeof v === 'object' && (!Array.isArray(v) || v.some((x) => x !== null && typeof x === 'object')) ? JSON.stringify(v) : v; });
      try {
        if (SETOF.has(fn)) return (await as(db, ids[who]!, () => rows(db, `select * from press.${fn}(${named})`, vals))) as T;
        return (await as(db, ids[who]!, () => rows<{ v: T }>(db, `select press.${fn}(${named}) v`, vals)))[0]!.v;
      } catch (e) {
        if (e instanceof RpcError) throw e;
        throw fromPg((e as { code?: string }).code, (e as Error).message);
      }
    },
  };
}

describe.skipIf(!hasPg)('ServerBackend on the real schema', () => {
  let course: string;
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const t = (await as(db, ids[OLIVE]!, () => rows<{ token: string }>(db, `select token from press.issue_invitation('bob@example.test')`)))[0]!.token;
    mem = { [OLIVE]: (await as(db, ids[OLIVE]!, () => rows<{ id: string }>(db, 'select id from press.members')))[0]!.id, [BOB]: (await as(db, ids[BOB]!, () => rows<{ m: string }>(db, `select press.redeem_invitation($1, 'Bob') m`, [t])))[0]!.m };
    course = (await as(db, ids[OLIVE]!, () => rows<{ c: string }>(db, `select press.add_course('Harbor Links', 'Coast') c`)))[0]!.c;
    await as(db, ids[OLIVE]!, () => rows(db, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128)`, [course, JSON.stringify(card())]));
    await as(db, ids[OLIVE]!, () => rows(db, `select press.save_layout($1, 'Red', $2::jsonb)`, [course, JSON.stringify(card())]));
  });

  async function draft(api: ServerBackend, id: string, extra: Partial<RoundDraft> = {}): Promise<RoundDraft> {
    const me = await api.me();
    const c = (await api.courses())[0]!;
    const t = c.tees.find((x) => x.tee.name === 'Blue')!;
    return {
      id, createdBy: me.id, createdAt: new Date().toISOString(), playDate: '2026-06-01', timeZone: 'UTC', scope: 'all',
      layout: { layoutId: t.layoutId!, version: 1, courseName: c.name, holes: t.holes, tee: t.tee },
      players: [{ id: 'p1', kind: 'member', name: me.name, memberId: me.id, index: me.index }, { id: 'p2', kind: 'member', name: 'Bob', memberId: mem[BOB]!, index: null }, { id: 'g', kind: 'guest', name: 'Gus', index: 9.5 }],
      games: [{ id: '20000000-0000-4000-8000-000000000001', formatId: 'skins', playerIds: ['p1', 'p2', 'g'] }],
      ...extra,
    };
  }
  const R = '10000000-0000-4000-8000-0000000000c1';

  it('profile, members and the course library come from the server in the app’s shapes', async () => {
    const api = new ServerBackend(shim(OLIVE), new MemoryKV());
    expect(await api.me()).toEqual({ id: mem[OLIVE], name: 'Olive', index: null, role: 'owner' });
    expect(await api.saveMe({ index: 11.2 })).toMatchObject({ index: 11.2 });
    expect((await api.members()).map((m) => m.name)).toEqual(['Bob', 'Olive']);
    const [c] = await api.courses();
    expect(c).toMatchObject({ name: 'Harbor Links', place: 'Coast', verified: false });
    expect(c!.tees.map((t) => [t.tee.name, t.unrated, t.tee.rating])).toEqual([['Blue', false, 71.2], ['Red', true, 0]]);
    expect(c!.tees[0]!.layoutId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('Tee off, score and games: the phone and the server agree; a second phone sees the same card', async () => {
    const api = new ServerBackend(shim(OLIVE), new MemoryKV());
    await api.saveMe({ index: 12.4 });
    const r = await api.startRound(await draft(api, R));
    expect(r.participants.map((p) => [p.name, p.courseHandicap])).toEqual([['Olive', 13], ['Bob', null], ['Gus', 10]]); // par 72, 71.2 / 128
    expect(r.unresolved).toEqual(['h18']);
    await api.command(R, { type: 'score', requestId: 's1', participantId: 'p1', holeId: 'h1', patch: { gross: 5, putts: 2 }, at: '' });
    const after = await api.command(R, { type: 'score', requestId: 's2', participantId: 'g', holeId: 'h1', patch: { gross: 4 }, at: '' });
    expect(after.scores.p1!.h1).toMatchObject({ gross: 5, putts: 2, gir: { value: false, source: 'derived' } }); // three to reach a par 4
    expect((await api.syncState()).pending).toBe(0);
    // Bob's phone: the round is listed and the card is the same.
    const bob = new ServerBackend(shim(BOB), new MemoryKV());
    expect((await bob.rounds()).map((x) => [x.id, x.scored])).toEqual([[R, 1]]);
    const seen = (await bob.round(R))!;
    expect(seen.scores).toEqual(after.scores);
    expect(seen.games[0]).toMatchObject({ formatId: 'skins', rulesetVersion: 'skins-1' });
    // Bob may write his own card but not Olive's: refused on his phone before anything is sent.
    await expect(bob.command(R, { type: 'score', requestId: 'b1', participantId: 'p1', holeId: 'h2', patch: { gross: 3 }, at: '' })).rejects.toThrow('cannot change');
    await bob.command(R, { type: 'score', requestId: 'b2', participantId: 'p2', holeId: 'h2', patch: { gross: 6 }, at: '' });
    expect((await api.round(R))!.scores.p2!.h2!.gross).toBe(6);
    // Par for the slash hole, a Nassau and a press, then finish.
    await api.command(R, { type: 'par', requestId: 'par', holeId: 'h18', par: 6, at: '' });
    await api.command(R, { type: 'addGame', requestId: 'g2', gameId: '20000000-0000-4000-8000-000000000002', formatId: 'nassau', playerIds: ['p1', 'p2'], at: '' });
    await bob.command(R, { type: 'gameEvent', requestId: 'e1', gameId: '20000000-0000-4000-8000-000000000002', event: { type: 'press', holeId: 'h4', at: '2026-06-01T10:00:00Z' } as never });
    const fin = await api.command(R, { type: 'status', requestId: 'f', status: 'finished', at: '' });
    expect(fin.status).toBe('finished');
    const truth = (await as(db, ids[OLIVE]!, () => rows<{ s: any }>(db, 'select press.round_state($1) s', [R])))[0]!.s;
    expect(fin.games).toEqual(truth.games);
    expect(truth.holes[17].par).toBe(6);
    expect(truth.games[1].events).toHaveLength(1);
  });

  it('no signal: Tee off and scores wait on the phone, in order, then reach the server', async () => {
    const rpc = shim(OLIVE);
    const api = new ServerBackend(rpc, new MemoryKV());
    await api.me(); await api.courses(); await api.rounds(); // cached while online
    const d = await draft(api, R);
    rpc.net.up = false;
    await api.startRound(d);
    for (let i = 1; i <= 3; i++) await api.command(R, { type: 'score', requestId: `s${i}`, participantId: 'p1', holeId: `h${i}`, patch: { gross: 4 }, at: '' });
    expect((await api.syncState()).pending).toBe(4);
    expect((await api.round(R))!.scores.p1!.h3!.gross).toBe(4); // the phone shows it at once
    expect((await api.rounds()).map((x) => x.id)).toEqual([R]);
    expect(await api.courses()).toHaveLength(1); // from the copy on the phone
    expect(await as(db, ids[OLIVE]!, () => rows(db, 'select id from press.rounds'))).toEqual([]);
    rpc.net.up = true;
    await api.sync();
    expect((await api.syncState()).pending).toBe(0);
    const truth = (await as(db, ids[OLIVE]!, () => rows<{ s: any }>(db, 'select press.round_state($1) s', [R])))[0]!.s;
    expect(Object.keys(truth.scores.p1).sort()).toEqual(['h1', 'h2', 'h3']);
    await api.sync(); // sending again is harmless
    expect((await as(db, ids[OLIVE]!, () => rows<{ n: number }>(db, 'select count(*)::int n from press.round_audit where round_id = $1', [R])))[0]!.n).toBe(4);
  });

  it('a change the server refuses is set aside with its reason, and the phone takes the server’s card', async () => {
    const rpc = shim(OLIVE);
    const api = new ServerBackend(rpc, new MemoryKV());
    await api.startRound(await draft(api, R));
    rpc.net.up = false;
    await api.command(R, { type: 'score', requestId: 'late', participantId: 'p1', holeId: 'h5', patch: { gross: 7 }, at: '' });
    // Meanwhile, on another phone, the round is finished.
    await shim(OLIVE).call('set_round_status', { p_round: R, p_status: 'finished', p_request: 'other-phone' });
    rpc.net.up = true;
    await api.sync();
    const st = await api.syncState();
    expect(st.pending).toBe(0);
    expect(st.rejected).toEqual([{ seq: 2, reason: 'This round is finished. Reopen it to change a score.' }]);
    const r = (await api.round(R))!;
    expect(r.status).toBe('finished');
    expect(r.scores.p1!.h5).toBeUndefined();
  });

  it('ghost pool: my finished rounds and friends’ shared ones on this card, with their scores', async () => {
    const api = new ServerBackend(shim(OLIVE), new MemoryKV());
    const bob = new ServerBackend(shim(BOB), new MemoryKV());
    const d = await draft(api, R, { players: [{ id: 'p1', kind: 'member', name: 'Olive', memberId: mem[OLIVE]!, index: null }], games: [] });
    await api.startRound(d);
    for (let i = 1; i <= 18; i++) await api.command(R, { type: 'score', requestId: `s${i}`, participantId: 'p1', holeId: `h${i}`, patch: { gross: PARS[i - 1]!, ...(i <= 9 ? { putts: 2 } : {}) }, at: '' });
    expect(await api.ghostPool(d.layout.layoutId)).toEqual([]); // not finished yet
    await api.command(R, { type: 'status', requestId: 'f', status: 'finished', at: '' });
    const [mine] = await api.ghostPool(d.layout.layoutId);
    expect(mine).toMatchObject({ id: R, ownerId: mem[OLIVE], ownerName: 'Olive', shareable: false, statsCoverage: 0.5, source: 'app' });
    expect(Object.keys(mine!.gross)).toHaveLength(18);
    expect(await bob.ghostPool(d.layout.layoutId)).toEqual([]); // private to Olive
    await shim(OLIVE).call('set_round_visibility', { p_round: R, p_visibility: 'club' });
    expect((await bob.ghostPool(d.layout.layoutId)).map((r) => r.ownerName)).toEqual(['Olive']);
    // Bob plays against Olive's round; the server copies the card and reveals it hole by hole.
    const B = '10000000-0000-4000-8000-0000000000c2';
    const { chooseGhost } = await import('../../src/domain/ghost/ghost');
    const pool = await bob.ghostPool(d.layout.layoutId);
    const g = chooseGhost(pool, { kind: 'specific', roundId: R }, 'seed', d.layout.holes);
    const bd = await draft(bob, B, { players: [{ id: 'b', kind: 'member', name: 'Bob', memberId: mem[BOB]!, index: null }, { id: 'gh', kind: 'ghost', name: 'Olive', memberId: null, index: g.indexAtPlay, ghost: g }], games: [] });
    await bob.startRound(bd);
    const r = await bob.command(B, { type: 'score', requestId: 'b1', participantId: 'b', holeId: 'h1', patch: { gross: 6 }, at: '' });
    expect(r.ghosts.gh!.gross).toEqual({ h1: 4 }); // the server's copy: only the hole Bob has played
  });

  it('an outsider’s phone gets nothing', async () => {
    const eve = await user(db, 9, 'eve@example.test');
    ids[9] = eve;
    const api = new ServerBackend(shim(9), new MemoryKV());
    await expect(api.me()).rejects.toThrow('Members only');
    expect(await api.round(R)).toBeNull(); // "no such round", whether or not it exists
  });
  it('course cards, imports, the journal (offline first), index history and the feed', async () => {
    const net = { up: true };
    const bob = new ServerBackend(shim(BOB, net), new MemoryKV());
    const olive = new ServerBackend(shim(OLIVE), new MemoryKV());
    const pine = await bob.addCourse({ name: 'Pine Ridge', place: '', teeName: 'White', holes: card(), rating: 70.1, slope: 125 });
    expect(pine.tees.map((t) => [t.tee.name, t.tee.rating])).toEqual([['White', 70.1]]);
    expect((await olive.courses()).map((c) => c.name)).toEqual(['Harbor Links', 'Pine Ridge']);
    const imp = await bob.saveImport({ id: '30000000-0000-4000-8000-000000000001', playDate: '2026-05-01', courseName: 'Pine Ridge', teeName: 'White', layoutId: pine.tees[0]!.layoutId!, holesCount: 18, kind: 'holes', holes: pine.tees[0]!.holes, gross: { h1: 5, h2: 4 }, total: null, totalKind: 'gross', indexAtPlay: 18.2, source: 'paper', sourceNote: 'Card in the bag', sourceRef: null });
    expect(imp).toMatchObject({ playDate: '2026-05-01', scoreTotal: 9, complete: false, indexAtPlay: 18.2 });
    expect(await olive.imports()).toEqual([]);
    await bob.saveMe({ index: 18.4 });
    expect((await bob.indexHistory()).map((x) => x.index)).toEqual([18.4]);

    await olive.startRound(await draft(olive, R, { visibility: 'club' }));
    // Bob writes a note with no signal; it shows at once and is sent when the signal comes back.
    net.up = false;
    const note = { id: '40000000-0000-4000-8000-000000000001', roundId: R, holeId: 'h1', text: 'Three-putt from the fringe.', createdAt: '2026-06-01T10:00:00Z', updatedAt: '2026-06-01T10:00:00Z' };
    expect(await bob.saveNote(note)).toHaveLength(1);
    expect(await bob.journal(R)).toHaveLength(1);
    net.up = true;
    await bob.sync();
    expect((await bob.syncState()).pending).toBe(0);
    expect((await new ServerBackend(shim(BOB), new MemoryKV()).journal(R)).map((n) => n.text)).toEqual(['Three-putt from the fringe.']);
    expect(await olive.journal(R)).toEqual([]);

    const feed = await bob.feed();
    expect(feed.map((x) => [x.roundId, x.status, x.lines.map((l) => l.name)])).toEqual([[R, 'in_progress', ['Olive', 'Bob', 'Gus']]]);
  });
});
