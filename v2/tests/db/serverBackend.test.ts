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
    expect(st.rejected).toEqual([{ seq: 2, roundId: R, code: 'invalid', reason: 'This round is finished. Reopen it to change a score.', holeId: 'h5', participantId: 'p1', mine: 7 }]);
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
    expect(await api.ghostPool()).toEqual([]); // not finished yet
    await api.command(R, { type: 'status', requestId: 'f', status: 'finished', at: '' });
    const [mine] = await api.ghostPool();
    expect(mine).toMatchObject({ id: R, ownerId: mem[OLIVE], ownerName: 'Olive', shareable: false, statsCoverage: 0.5, source: 'app' });
    expect(Object.keys(mine!.gross)).toHaveLength(18);
    expect(await bob.ghostPool()).toEqual([]); // private to Olive
    await shim(OLIVE).call('set_round_visibility', { p_round: R, p_visibility: 'club' });
    expect((await bob.ghostPool()).map((r) => r.ownerName)).toEqual(['Olive']);
    // Bob plays against Olive's round; the server copies the card and reveals it hole by hole.
    const B = '10000000-0000-4000-8000-0000000000c2';
    const { chooseGhost } = await import('../../src/domain/ghost/ghost');
    const pool = await bob.ghostPool();
    const g = chooseGhost(pool, { kind: 'specific', roundId: R }, 'seed', d.layout.holes);
    const bd = await draft(bob, B, { players: [{ id: 'b', kind: 'member', name: 'Bob', memberId: mem[BOB]!, index: null }, { id: 'gh', kind: 'ghost', name: 'Olive', memberId: null, index: g.indexAtPlay, ghost: g }], games: [] });
    await bob.startRound(bd);
    const r = await bob.command(B, { type: 'score', requestId: 'b1', participantId: 'b', holeId: 'h1', patch: { gross: 6 }, at: '' });
    expect(r.ghosts.gh!.gross).toEqual({ h1: 4 }); // the server's copy: only the hole Bob has played
    // A simulated golfer goes to the server as its seed, model and card, and comes back labelled.
    const { simulatedGhost } = await import('../../src/domain/ghost/simulated');
    const S = '10000000-0000-4000-8000-0000000000c3';
    const sg = simulatedGhost({ layoutId: d.layout.layoutId, courseId: null, holes: d.layout.holes, tee: d.layout.tee }, 18.5, 'sim-1', '2026-06-01');
    const sd = await draft(bob, S, { players: [{ id: 'b', kind: 'member', name: 'Bob', memberId: mem[BOB]!, index: null }, { id: 'sim', kind: 'ghost', name: 'Simulated · 18.5', memberId: null, index: 18.5, ghost: sg }], games: [] });
    await bob.startRound(sd);
    const sr = await bob.command(S, { type: 'score', requestId: 'sb1', participantId: 'b', holeId: 'h1', patch: { gross: 5 }, at: '' });
    expect(sr.ghosts.sim).toMatchObject({ tier: 'simulated', sim: { model: 'press-sim-1', index: 18.5, seed: 'sim-1' }, gross: { h1: sg.gross.h1 } });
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
    const location = { lat: 41.7, lng: -69.98, accuracyM: 7, capturedAt: '2026-06-01T10:00:00.000Z' };
    const note = { id: '40000000-0000-4000-8000-000000000001', roundId: R, holeId: 'h1', text: 'Three-putt from the fringe.', createdAt: '2026-06-01T10:00:00Z', updatedAt: '2026-06-01T10:00:00Z', location };
    expect(await bob.saveNote(note)).toHaveLength(1);
    expect(await bob.journal(R)).toHaveLength(1);
    expect((await bob.journal(R))[0]?.location).toEqual(location);
    net.up = true;
    await bob.sync();
    expect(await bob.syncState()).toMatchObject({pending:0});
    expect((await new ServerBackend(shim(BOB), new MemoryKV()).journal(R)).map((n) => n.text)).toEqual(['Three-putt from the fringe.']);
    expect((await new ServerBackend(shim(BOB), new MemoryKV()).journal(R))[0]?.location).toEqual(location);
    expect(await olive.journal(R)).toEqual([]);
    // Old clients and text edits do not relocate an existing note.
    await shim(BOB).call('save_journal_note', { p_id: note.id, p_round: R, p_hole: 'h1', p_body: 'Edited note' });
    expect((await new ServerBackend(shim(BOB), new MemoryKV()).journal(R))[0]?.location).toEqual(location);
    await expect(shim(OLIVE).call('save_journal_note_location', { p_id: note.id, p_round: R, p_hole: 'h1', p_body: 'Not mine', p_location: location })).rejects.toThrow();
    await expect(shim(BOB).call('save_journal_note_location', { p_id: note.id, p_round: R, p_hole: 'h1', p_body: 'Bad fix', p_location: { ...location, lat: 91 } })).rejects.toThrow();
    expect(await olive.journal(R)).toEqual([]);

    const feed = await bob.feed();
    expect(feed.map((x) => [x.roundId, x.status, x.lines.map((l) => l.name)])).toEqual([[R, 'in_progress', ['Olive', 'Bob', 'Gus']]]);
  });

  it('two phones score the same hole: the second change is a conflict, not a silent overwrite, and the golfer chooses', async () => {
    const a = new ServerBackend(shim(OLIVE), new MemoryKV());
    await a.startRound(await draft(a, R));
    const bNet = { up: false };
    const b = new ServerBackend(shim(OLIVE, bNet), new MemoryKV()); // the same golfer's second phone
    bNet.up = true; await b.me(); await b.round(R); bNet.up = false; // it has the card, then loses signal
    await b.command(R, { type: 'score', requestId: 'b1', participantId: 'p1', holeId: 'h1', patch: { gross: 6 }, at: '' }); // queued
    await a.command(R, { type: 'score', requestId: 'a1', participantId: 'p1', holeId: 'h1', patch: { gross: 4 }, at: '' }); // reaches the card first
    await b.command(R, { type: 'score', requestId: 'b2', participantId: 'p1', holeId: 'h2', patch: { gross: 5 }, at: '' }); // a different hole: no conflict
    bNet.up = true; await b.sync();
    const st = await b.syncState();
    expect(st.pending).toBe(0);
    expect(st.rejected).toEqual([expect.objectContaining({ roundId: R, code: 'conflict', holeId: 'h1', participantId: 'p1', mine: 6 })]);
    expect(st.rejected[0]!.reason).toContain('Hole 1: changed on another phone');
    const card = (await a.round(R))!;
    expect([card.scores.p1!.h1!.gross, card.scores.p1!.h2!.gross]).toEqual([4, 5]); // nothing overwritten; the other hole arrived
    // The same value from both phones is not a conflict.
    await a.command(R, { type: 'score', requestId: 'a3', participantId: 'p1', holeId: 'h3', patch: { gross: 3 }, at: '' });
    bNet.up = false;
    await b.command(R, { type: 'score', requestId: 'b3', participantId: 'p1', holeId: 'h3', patch: { gross: 3 }, at: '' });
    bNet.up = true; await b.sync();
    expect((await b.syncState()).rejected).toHaveLength(1);
    // Keep this phone's 6: sent again on top of the card.
    await b.resolve(st.rejected[0]!.seq, 'mine');
    expect((await b.syncState()).rejected).toEqual([]);
    expect((await a.round(R))!.scores.p1!.h1!.gross).toBe(6);
  });

  it('keeping the card’s value drops this phone’s change; sign-out forgets everything except unsent changes', async () => {
    const kv = new MemoryKV();
    const a = new ServerBackend(shim(OLIVE), new MemoryKV());
    await a.startRound(await draft(a, R));
    const net = { up: true };
    const b = new ServerBackend(shim(OLIVE, net), kv);
    await b.me(); await b.round(R); await b.courses(); await b.members();
    net.up = false;
    await b.command(R, { type: 'score', requestId: 'b1', participantId: 'p1', holeId: 'h1', patch: { gross: 7 }, at: '' });
    await a.command(R, { type: 'score', requestId: 'a1', participantId: 'p1', holeId: 'h1', patch: { gross: 5 }, at: '' });
    net.up = true; await b.sync();
    const [issue] = (await b.syncState()).rejected;
    await b.resolve(issue!.seq, 'theirs');
    expect((await b.round(R))!.scores.p1!.h1!.gross).toBe(5);
    expect((await a.round(R))!.scores.p1!.h1!.gross).toBe(5);

    net.up = false;
    await b.command(R, { type: 'score', requestId: 'b9', participantId: 'p1', holeId: 'h9', patch: { gross: 4 }, at: '' });
    expect(await b.forget()).toEqual({ kept: 1 });
    expect((await kv.keys('')).filter((k) => !k.startsWith('sync:'))).toEqual([`round:${R}`]); // profile, club and courses gone
    net.up = true; await b.sync();
    expect((await a.round(R))!.scores.p1!.h9!.gross).toBe(4); // the unsent score still arrived
  });

  it('weak signal: sends that fail before or after reaching the server still land every score exactly once', async () => {
    const base = shim(OLIVE);
    let n = 0;
    // A fixed pattern (no randomness): every third call fails before arriving, every fifth arrives but its answer is lost.
    const flaky: Rpc = { async call<T>(fn: string, args?: Record<string, unknown>) {
      n++;
      if (fn !== 'my_profile' && n % 3 === 0) throw new RpcError('network', 'No signal.', true);
      const out = await base.call<T>(fn, args);
      if (fn !== 'my_profile' && n % 5 === 0) throw new RpcError('network', 'No signal.', true);
      return out;
    } };
    const api = new ServerBackend(flaky, new MemoryKV());
    await api.me();
    await api.startRound(await draft(api, R)).catch(() => undefined);
    const typed: Record<string, number> = {};
    for (let i = 1; i <= 18; i++) {
      typed[`h${i}`] = 3 + (i % 4);
      await api.command(R, { type: 'score', requestId: `s${i}`, participantId: 'p1', holeId: `h${i}`, patch: { gross: typed[`h${i}`] }, at: '' }).catch(() => undefined);
    }
    for (let i = 0; i < 40 && (await api.syncState()).pending > 0; i++) await api.sync();
    expect(await api.syncState()).toEqual({ pending: 0, rejected: [] });
    const card = (await new ServerBackend(shim(OLIVE), new MemoryKV()).round(R))!;
    expect(Object.fromEntries(Object.entries(card.scores.p1!).map(([k, v]) => [k, v.gross]))).toEqual(typed);
    const audit = await rows<{ n: number; d: number }>(db, `select count(*)::int n, count(distinct request_id)::int d from press.round_audit where round_id = $1 and kind = 'score'`, [R]);
    expect(audit[0]).toEqual({ n: 18, d: 18 }); // each score recorded once, however many times it was sent
  });
});
