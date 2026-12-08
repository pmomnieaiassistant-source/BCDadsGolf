// Rounds, scores, games and ghosts on real Postgres (spec §4, §6.1, §7, §8, §18). Synthetic people and courses only.
import { beforeEach, describe, expect, it } from 'vitest';
import { courseHandicap, ratingFor } from '../../src/domain/golf/handicap';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OWNER = 1, BOB = 2, CAROL = 3, EVE = 4;
let db: PG;
let ids: Record<number, string>;
let mem: Record<number, string>;
let layout: string;

const R1 = '10000000-0000-4000-8000-000000000001';
const R2 = '10000000-0000-4000-8000-000000000002';
const R3 = '10000000-0000-4000-8000-000000000003';
const G1 = '20000000-0000-4000-8000-000000000001';

const card = (n = 18) => Array.from({ length: n }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: i === 17 ? 4 : [4, 3, 5][i % 3]!, si: ((i * 7) % n) + 1, ...(i === 17 ? { altPar: 5 } : {}) }));
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const one = async <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => (await q<T>(uid, sql, args))[0]!;

async function join(n: number, email: string, name: string) {
  const inv = await one<{ token: string }>(ids[OWNER]!, 'select * from press.issue_invitation($1)', [email]);
  return (await one<{ m: string }>(ids[n]!, 'select press.redeem_invitation($1, $2) m', [inv.token, name])).m;
}
const start = (uid: string, p: Record<string, unknown>) => one<{ id: string }>(uid, 'select press.start_round($1::jsonb) id', [JSON.stringify(p)]);
const score = (uid: string, round: string, pid: string, hole: string, patch: Record<string, unknown>, req: string, expected: number | null = null) =>
  one<{ v: number }>(uid, 'select press.set_score($1, $2, $3, $4::jsonb, $5, $6) v', [round, pid, hole, JSON.stringify(patch), req, expected]).then((r) => r.v);
const state = (uid: string, round: string) => one<{ s: any }>(uid, 'select press.round_state($1) s', [round]).then((r) => r.s);
const status = (uid: string, round: string, s: string, req: string) => one(uid, 'select press.set_round_status($1, $2, $3)', [round, s, req]);

describe.skipIf(!hasPg)('rounds on the server', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OWNER]: await user(db, OWNER, 'owner@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OWNER]]), 'service_role');
    mem = { [OWNER]: (await one<{ id: string }>(ids[OWNER]!, 'select id from press.members')).id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol') };
    await q(ids[OWNER]!, 'select press.set_my_index(12.4, $1)', ['2026-01-01']);
    await q(ids[BOB]!, 'select press.set_my_index(20.0, $1)', ['2026-01-01']);
    const course = (await one<{ c: string }>(ids[OWNER]!, `select press.add_course('Harbor Links', 'Coast') c`)).c;
    layout = (await one<{ l: string }>(ids[OWNER]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(card())])).l;
  });

  const teeOff = (uid = ids[OWNER]!, extra: Record<string, unknown> = {}) => start(uid, {
    id: R1, layout_id: layout, scope: 'all', play_date: '2026-06-01', time_zone: 'America/New_York',
    players: [{ pid: 'p1', kind: 'member', member_id: mem[OWNER] }, { pid: 'p2', kind: 'member', member_id: mem[BOB] }, { pid: 'p3', kind: 'guest', name: 'Gus', index: 8.1 }],
    ...extra,
  });

  it('course handicaps agree with the app on a grid, including .5 boundaries and plus handicaps', async () => {
    const tees = [{ rating: 71.2, slope: 128, par: 72, holes: 18 }, { rating: 34.1, slope: 117, par: 36, holes: 9 }, { rating: 69.0, slope: 113, par: 70, holes: 18 }] as const;
    for (const t of tees) for (const index of [-3.4, 0, 2.5, 9.9, 12.4, 18.1, 26.5, 36, 54]) for (const played of t.holes === 9 ? [9] : [9, 18]) {
      const sql = (await one<{ ch: number | null }>(ids[OWNER]!, 'select press.course_handicap($1, $2, $3, $4, $5, $6) ch', [index, t.rating, t.slope, t.par, t.holes, played])).ch;
      expect(sql, `${index} ${JSON.stringify(t)} ${played}`).toBe(courseHandicap({ index, tee: { teeId: 'x', name: 'x', ...t }, holesPlayed: played as 9 | 18 }));
    }
  });

  it('a bad card is refused in plain words; a correction is a new version', async () => {
    const course = (await one<{ id: string }>(ids[BOB]!, 'select id from press.courses')).id;
    const bad = card(); bad[3] = { ...bad[3]!, si: bad[4]!.si };
    await expect(q(ids[BOB]!, `select press.save_layout($1, 'White', $2::jsonb)`, [course, JSON.stringify(bad)])).rejects.toThrow('same stroke index');
    await expect(q(ids[BOB]!, `select press.save_layout($1, 'White', $2::jsonb, 70)`, [course, JSON.stringify(card())])).rejects.toThrow('both the rating and the slope');
    const v2 = (await one<{ l: string }>(ids[BOB]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.0, 127) l`, [course, JSON.stringify(card())])).l;
    expect(await q(ids[BOB]!, 'select version, rating::float r from press.layouts order by version')).toEqual([{ version: 1, r: 71.2 }, { version: 2, r: 71 }]);
    expect(v2).not.toBe(layout);
    await expect(q(ids[BOB]!, `update press.layouts set rating = 60`)).rejects.toThrow(/permission denied/i);
  });

  it('tee off snapshots handicaps from the server, is safe to retry, and is private by default', async () => {
    expect((await teeOff()).id).toBe(R1);
    expect((await teeOff()).id).toBe(R1); // retried Tee off
    const s = await state(ids[OWNER]!, R1);
    expect(s.participants.map((p: any) => [p.name, p.index, p.courseHandicap])).toEqual([['Olive', 12.4, 14], ['Bob', 20, 23], ['Gus', 8.1, 9]]); // par 71, 71.2 / 128
    expect(s.unresolved).toEqual(['h18']);
    // a phone cannot slip in a different index for a member
    await expect(start(ids[BOB]!, { id: R2, layout_id: layout, players: [{ pid: 'x', kind: 'member', member_id: mem[OWNER], index: 0 }] })).resolves.toBeTruthy();
    expect((await state(ids[BOB]!, R2)).participants[0].index).toBe(12.4);
    // the same id from someone else is refused
    await expect(start(ids[CAROL]!, { id: R1, layout_id: layout, players: [{ pid: 'c', kind: 'member', member_id: mem[CAROL] }] })).rejects.toThrow('already used');
    // Carol is a member but not in the round: it is private
    expect(await q(ids[CAROL]!, 'select id from press.rounds where id = $1', [R1])).toEqual([]);
    await expect(state(ids[CAROL]!, R1)).rejects.toThrow('No such round');
    await q(ids[OWNER]!, `select press.set_round_visibility($1, 'club')`, [R1]);
    expect(await q(ids[CAROL]!, 'select id from press.rounds where id = $1', [R1])).toEqual([{ id: R1 }]);
    // never an outsider
    expect(await q(ids[EVE]!, 'select id from press.rounds')).toEqual([]);
    await expect(start(ids[EVE]!, { id: R3, layout_id: layout, players: [] })).rejects.toThrow('Members only');
  });

  it('scores: one value per player and hole, idempotent, audited, with stale-revision and permission checks', async () => {
    await teeOff();
    const v1 = await score(ids[OWNER]!, R1, 'p1', 'h1', { gross: 5, putts: 2 }, 'a');
    expect(await score(ids[OWNER]!, R1, 'p1', 'h1', { gross: 5, putts: 2 }, 'a')).toBe(v1); // retry: no new revision
    // Bob writes his own card; the scorekeeper writes anyone's; Bob cannot write Olive's.
    await score(ids[BOB]!, R1, 'p2', 'h1', { gross: 6 }, 'b');
    await score(ids[OWNER]!, R1, 'p3', 'h1', { gross: 4 }, 'c');
    await expect(score(ids[BOB]!, R1, 'p1', 'h1', { gross: 3 }, 'd')).rejects.toThrow("cannot change this player's card");
    // a phone working from an old copy is told to refresh
    await expect(score(ids[BOB]!, R1, 'p2', 'h2', { gross: 4 }, 'e', v1)).rejects.toThrow('changed on another device');
    // validation in plain words
    await expect(score(ids[OWNER]!, R1, 'p1', 'h2', { gross: 0 }, 'f')).rejects.toThrow('1 to 99');
    await expect(score(ids[OWNER]!, R1, 'p1', 'h2', { gross: 3, putts: 4 }, 'g')).rejects.toThrow('Putts cannot be more');
    await expect(score(ids[OWNER]!, R1, 'p1', 'h99', { gross: 3 }, 'h')).rejects.toThrow('not part of this round');
    await expect(score(ids[OWNER]!, R1, 'p1', 'h2', { money: 5 }, 'i')).rejects.toThrow('Unknown score field');
    // an edit keeps history; green in regulation is worked out unless stated
    await score(ids[OWNER]!, R1, 'p1', 'h1', { gross: 4 }, 'j');
    const s = await state(ids[OWNER]!, R1);
    expect(s.scores.p1.h1).toMatchObject({ gross: 4, putts: 2, gir: { value: true, source: 'derived' }, revision: 2 });
    expect(s.scores.p1.h1.teeDirection).toBe('unknown');
    expect(await q(ids[OWNER]!, `select before, after from press.round_audit where pid = 'p1' order by id`)).toEqual([{ before: null, after: 5 }, { before: 5, after: 4 }]);
    // nobody writes tables directly
    await expect(q(ids[OWNER]!, `update press.hole_scores set gross = 1`)).rejects.toThrow(/permission denied/i);
    await expect(q(ids[OWNER]!, `delete from press.round_audit`)).rejects.toThrow(/permission denied/i);
    // a finished round refuses changes until the scorekeeper reopens it
    await expect(status(ids[BOB]!, R1, 'finished', 'k')).rejects.toThrow('Only the scorekeeper');
    await status(ids[OWNER]!, R1, 'finished', 'l');
    await expect(score(ids[BOB]!, R1, 'p2', 'h2', { gross: 4 }, 'm')).rejects.toThrow('finished');
    await status(ids[OWNER]!, R1, 'in_progress', 'n');
    await score(ids[BOB]!, R1, 'p2', 'h2', { gross: 4 }, 'm');
  });

  it('Snake cannot finish with missing scoped putts or an unresolved last-putter decision', async () => {
    await teeOff(undefined,{games:[{game_id:G1,format_id:'snake',ruleset:'snake-1',settings:{penalty:1},player_ids:['p1','p2'],hole_ids:['h1']}]});
    await expect(status(ids[OWNER]!,R1,'finished','fin')).rejects.toThrow('Enter putts');
    await score(ids[OWNER]!,R1,'p1','h1',{gross:5,putts:3},'sp1');
    await score(ids[OWNER]!,R1,'p2','h1',{gross:5,putts:3},'sp2');
    await expect(status(ids[OWNER]!,R1,'finished','fin')).rejects.toThrow('Resolve who putted last');
    await q(ids[OWNER]!,`select press.add_game_event($1,$2,'{"type":"snakeOrder","holeId":"h1","holder":"p2"}','order')`,[R1,G1]);
    await status(ids[OWNER]!,R1,'finished','fin');
    expect((await state(ids[OWNER]!,R1)).status).toBe('finished');
  });

  it('classic games are registered but off until the owner enables them; server checks player counts', async () => {
    await teeOff();
    const add=(players:string[])=>q(ids[OWNER]!,`select press.add_game($1,$2,'nines','nines-1','{"net":false}', $3::text[],null,'newgame')`,[R1,G1,players]);
    await expect(add(['p1','p2','p3'])).rejects.toThrow('not switched on yet');
    await rows(db,`update press.game_formats set enabled=true where id='nines'`);
    await expect(add(['p1','p2'])).rejects.toThrow('exactly 3');
    await add(['p1','p2','p3']);
    expect((await state(ids[OWNER]!,R1)).games[0].formatId).toBe('nines');
  });

  it('a slash hole is asked once and its par is part of the round, not the course', async () => {
    await teeOff();
    await expect(q(ids[OWNER]!, `select press.choose_par($1, 'h18', 6, 'p')`, [R1])).rejects.toThrow('not one of its choices');
    await expect(q(ids[BOB]!, `select press.choose_par($1, 'h18', 5, 'p')`, [R1])).rejects.toThrow('Only the scorekeeper');
    await q(ids[OWNER]!, `select press.choose_par($1, 'h18', 5, 'p')`, [R1]);
    const s = await state(ids[OWNER]!, R1);
    expect(s.holes[17].par).toBe(5);
    expect(s.unresolved).toEqual([]);
    expect((await one<{ h: any }>(ids[OWNER]!, 'select holes h from press.layouts where id = $1', [layout])).h[17].par).toBe(4);
  });

  it('games: players and holes must be in the round, a ghost cannot make Wolf calls, calls come from players only', async () => {
    await teeOff(undefined, { games: [{ game_id: G1, format_id: 'skins', ruleset: 'skins@1', settings: { net: true }, player_ids: ['p1', 'p2', 'p3'] }] });
    let s = await state(ids[OWNER]!, R1);
    expect(s.games).toHaveLength(1);
    expect(s.games[0].holeIds).toHaveLength(18);
    expect(s.revision).toBe(1);
    const G2 = '20000000-0000-4000-8000-000000000002';
    await expect(q(ids[OWNER]!, `select press.add_game($1, $2, 'match', 'match@1', '{}', array['p1','zz'], null, 'g')`, [R1, G2])).rejects.toThrow('not in this round');
    await expect(q(ids[OWNER]!, `select press.add_game($1, $2, 'match', 'match@1', '{}', array['p1','p2'], array['h1','h40'], 'g')`, [R1, G2])).rejects.toThrow('not part of this round');
    await expect(q(ids[OWNER]!, `select press.add_game($1, $2, 'poker', 'x', '{}', array['p1','p2'], null, 'g')`, [R1, G2])).rejects.toThrow();
    await q(ids[OWNER]!, `select press.add_game($1, $2, 'nassau', 'nassau@1', '{}', array['p1','p2'], null, 'g')`, [R1, G2]);
    await q(ids[BOB]!, `select press.add_game_event($1, $2, '{"type":"press","holeId":"h4","by":"ignored"}', 'e1')`, [R1, G2]);
    await expect(q(ids[CAROL]!, `select press.add_game_event($1, $2, '{"type":"press","holeId":"h5"}', 'e2')`, [R1, G2])).rejects.toThrow('No such round');
    await expect(q(ids[BOB]!, `select press.add_game_event($1, $2, '{"type":"bet","holeId":"h5"}', 'e3')`, [R1, G2])).rejects.toThrow('Unknown game call');
    s = await state(ids[BOB]!, R1);
    expect(s.games[1].events).toHaveLength(1);
    expect(s.games[1].events[0].by).toBe(mem[BOB]); // the server records who made the call
  });

  it('a ghost replays a finished card, its holes stay sealed until the live players score them', async () => {
    // Bob's finished round on the same tees
    await start(ids[BOB]!, { id: R2, layout_id: layout, play_date: '2026-05-01', players: [{ pid: 'b', kind: 'member', member_id: mem[BOB] }] });
    for (let i = 1; i <= 18; i++) await score(ids[BOB]!, R2, 'b', `h${i}`, { gross: 70 + i }, `s${i}`); // sentinel values 71..88
    const ghostOf = (uid: string, id: string) => start(uid, { id, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: uid === ids[OWNER] ? mem[OWNER] : mem[CAROL] }, { pid: 'gh', kind: 'ghost', ghost_round: R2, ghost_pid: 'b' }] });
    await expect(ghostOf(ids[OWNER]!, R1)).rejects.toThrow('cannot be used as a ghost'); // not finished yet
    await status(ids[BOB]!, R2, 'finished', 'fin');
    await expect(ghostOf(ids[OWNER]!, R1)).rejects.toThrow('cannot be used as a ghost'); // private to Bob
    await q(ids[BOB]!, `select press.set_round_visibility($1, 'club')`, [R2]);
    await ghostOf(ids[OWNER]!, R1);
    let s = await state(ids[OWNER]!, R1);
    expect(s.participants[1]).toMatchObject({ kind: 'ghost', name: 'Bob', index: 20, canScore: false });
    expect(s.ghosts.gh.gross).toEqual({});
    // the ghost's card is in a table nobody can read, and its scores never appear early
    await expect(q(ids[OWNER]!, 'select * from press.ghost_cards')).rejects.toThrow(/permission denied/i);
    expect(JSON.stringify(s)).not.toMatch(/"gross":7[2-9]|"gross":8\d/);
    await expect(score(ids[OWNER]!, R1, 'gh', 'h1', { gross: 1 }, 'x')).rejects.toThrow("cannot change this player's card");
    await score(ids[OWNER]!, R1, 'me', 'h1', { gross: 4 }, 'y');
    s = await state(ids[OWNER]!, R1);
    expect(s.ghosts.gh.gross).toEqual({ h1: 71 });
    expect(JSON.stringify(s.ghosts)).not.toMatch(/:(7[2-9]|8\d)\b/); // nothing past hole 1
    // a ghost needs a live golfer
    await expect(start(ids[CAROL]!, { id: R3, layout_id: layout, players: [{ pid: 'gh', kind: 'ghost', ghost_round: R2, ghost_pid: 'b' }] })).rejects.toThrow('someone to play against');
    // Wolf with a ghost is refused
    await expect(q(ids[OWNER]!, `select press.add_game($1, $2, 'wolf', 'wolf@1', '{}', array['me','gh'], null, 'w')`, [R1, G1])).rejects.toThrow('ghost cannot make live decisions');
  });

  it('a ghost from my own hole-by-hole past round, with extra strokes and how it was chosen kept (Phase 2)', async () => {
    const P1 = '30000000-0000-4000-8000-000000000001', P2 = '30000000-0000-4000-8000-000000000002';
    const gross = Object.fromEntries(card().map((h, i) => [h.id, 11 + (i % 9)])); // sentinel values 11..19
    const imp = (id: string, extra: Record<string, unknown>) => JSON.stringify({ id, playDate: '2026-04-10', courseName: 'Harbor Links', teeName: 'Blue', holesCount: 18,
      indexAtPlay: 15.0, source: 'paper', sourceNote: 'club card', ...extra });
    await q(ids[OWNER]!, 'select press.save_import($1::jsonb)', [imp(P1, { kind: 'holes', layoutId: layout, gross })]);
    await q(ids[OWNER]!, 'select press.save_import($1::jsonb)', [imp(P2, { kind: 'total', total: 90, totalKind: 'gross' })]);
    // the pool: my hole-by-hole round is there for me only; a total-only round never is
    const pool = (uid: string) => one<{ j: any[] }>(uid, 'select press.ghost_rounds($1) j', [layout]).then((r) => r.j);
    expect((await pool(ids[OWNER]!)).map((r) => [r.id, r.source, r.shareable])).toEqual([[P1, 'import_holes', false]]);
    expect(await pool(ids[BOB]!)).toEqual([]);
    const teeOffWith = (uid: string, member: string, ghost: Record<string, unknown>) =>
      start(uid, { id: R1, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: member }, { pid: 'gh', kind: 'ghost', ...ghost }] });
    await expect(teeOffWith(ids[BOB]!, mem[BOB]!, { ghost_past: P1 })).rejects.toThrow('cannot be used as a ghost'); // private to its owner
    await expect(teeOffWith(ids[OWNER]!, mem[OWNER]!, { ghost_past: P2 })).rejects.toThrow('cannot be used as a ghost'); // a total only
    await expect(teeOffWith(ids[OWNER]!, mem[OWNER]!, { ghost_past: P1, ghost_strokes: 19 })).rejects.toThrow('-18 to 18');
    await teeOffWith(ids[OWNER]!, mem[OWNER]!, { ghost_past: P1, ghost_strokes: 3,
      ghost_draw: { policy: { kind: 'weighted_recent', n: 500, note: 'ignore me' }, seed: 's-1', other: 'dropped' } });
    let s = await state(ids[OWNER]!, R1);
    const base = (await one<{ ch: number }>(ids[OWNER]!, `select press.course_handicap(15.0, 71.2, 128, l.par, 18, 18) ch from press.layouts l where l.id = $1`, [layout])).ch;
    expect(s.participants[1]).toMatchObject({ kind: 'ghost', name: 'Olive', index: 15, courseHandicap: base + 3, canScore: false });
    expect(s.ghosts.gh).toMatchObject({ roundId: P1, strokes: 3, policy: { kind: 'weighted_recent', n: 50 }, seed: 's-1', gross: {} });
    expect(JSON.stringify(s)).not.toMatch(/ignore me|dropped/);
    expect(JSON.stringify(s)).not.toMatch(/"h\d+":1\d/); // no hole of the ghost shown before it is played
    await score(ids[OWNER]!, R1, 'me', 'h1', { gross: 5 }, 'a');
    s = await state(ids[OWNER]!, R1);
    expect(s.ghosts.gh.gross).toEqual({ h1: 11 });
    // a ghost from an app round still works, with no extra strokes
    expect((await rows<{ n: number }>(db, `select count(*)::int n from press.round_players where kind = 'ghost' and ghost_strokes = 3 and ghost_past is not null`))[0]!.n).toBe(1);
    // only a ghost can have extra strokes
    await expect(rows(db, `update press.round_players set ghost_strokes = 2 where kind = 'member'`)).rejects.toThrow(/ghost_strokes_only_ghosts/);
  });

  it('games come from the server\'s list; a game switched off is refused until the owner turns it on (Phase 2)', async () => {
    await teeOff();
    const add = (format: string, game: string, players: string[]) =>
      q(ids[OWNER]!, `select press.add_game($1, $2, $3, $4, '{}', $5, null, $6)`, [R1, game, format, `${format}-1`, players, `g-${game}`]);
    // four-ball and Sixes were switched on by the owner (2026-12-06); a game switched off is refused
    expect((await one<{ g: string[] }>(ids[BOB]!, 'select press.games_on() g')).g).toEqual(['fourball', 'match', 'nassau', 'sixes', 'skins', 'snake', 'stableford', 'stroke', 'vegas', 'wolf']);
    await rows(db, `update press.game_formats set enabled = false where id = 'fourball'`);
    await expect(add('fourball', G1, ['p1', 'p2', 'p3'])).rejects.toThrow('not switched on yet');
    await expect(add('poker', G1, ['p1', 'p2'])).rejects.toThrow('Unknown game');
    // members can read the list but not change it
    await expect(q(ids[OWNER]!, `update press.game_formats set enabled = true where id = 'fourball'`)).rejects.toThrow(/permission denied/i);
    await rows(db, `update press.game_formats set enabled = true where id = 'fourball'`); // the owner's switch, run by the database job
    await add('fourball', G1, ['p1', 'p2', 'p3']);
    expect((await state(ids[OWNER]!, R1)).games.map((g: any) => g.formatId)).toEqual(['fourball']);
  });

  it('the server refuses a simulated opponent or any unknown kind of player', async () => {
    await expect(start(ids[OWNER]!, { id: R3, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: mem[OWNER] }, { pid: 'sim', kind: 'simulated', index: 12 }] })).rejects.toThrow('Unknown kind of player');
  });

  it('a two-way hole with a second rating: needed at tee off, picks the rating, and a change moves course handicaps', async () => {
    const course = (await one<{ id: string }>(ids[OWNER]!, 'select id from press.courses')).id;
    await expect(q(ids[OWNER]!, `select press.save_layout($1, 'Gold', $2::jsonb, 70.8, 137, 71.0)`, [course, JSON.stringify(card())])).rejects.toThrow('second rating and its slope');
    await expect(q(ids[OWNER]!, `select press.save_layout($1, 'Gold', $2::jsonb, null, null, 71.0, 138)`, [course, JSON.stringify(card())])).rejects.toThrow('needs the normal rating');
    const plain = card().map(({ altPar: _a, ...h }) => h);
    await expect(q(ids[OWNER]!, `select press.save_layout($1, 'Gold', $2::jsonb, 70.8, 137, 71.0, 138)`, [course, JSON.stringify(plain)])).rejects.toThrow('two-way hole');
    await expect(q(ids[OWNER]!, `select press.save_course_card($1, null, null, 'Gold', $2::jsonb, 70.8, 137, 91.0, 138)`, [course, JSON.stringify(card())])).rejects.toThrow('looks wrong for 18');
    const gold = (await one<{ j: { layoutId: string } }>(ids[OWNER]!, `select press.save_course_card($1, null, null, 'Gold', $2::jsonb, 70.8, 137, 71.0, 138) j`, [course, JSON.stringify(card())])).j.layoutId;
    const lib = (await one<{ l: any[] }>(ids[BOB]!, 'select press.course_library() l')).l;
    const tee = lib[0].tees.find((t: any) => t.tee.name === 'Gold').tee;
    expect(tee).toMatchObject({ rating: 70.8, slope: 137, par: 71, long: { rating: 71.0, slope: 138, par: 72 } });
    expect(lib[0].tees.find((t: any) => t.tee.name === 'Blue').tee.long).toBeUndefined();

    // The database and the app agree on which rating applies.
    const h18 = (par: number) => card().map((h) => (h.id === 'h18' ? { ...h, par } : h));
    for (const played of [h18(4), h18(5), h18(5).slice(0, 9), h18(5).slice(9)]) {
      const sql = await one<{ rating: number; slope: number; par: number }>(ids[OWNER]!, 'select rating::float rating, slope, par from press.rating_for($1::jsonb, $2::jsonb)', [JSON.stringify(tee), JSON.stringify(played)]);
      const app = ratingFor(tee, played)!;
      expect(sql).toEqual({ rating: app.rating, slope: app.slope, par: app.par });
    }

    const players = [{ pid: 'p1', kind: 'member', member_id: mem[OWNER] }, { pid: 'p2', kind: 'guest', name: 'Gus', index: 17.9 }];
    await expect(start(ids[OWNER]!, { id: R1, layout_id: gold, scope: 'all', players })).rejects.toThrow('Say whether hole 18 plays as par 4 or par 5 today');
    await start(ids[OWNER]!, { id: R1, layout_id: gold, scope: 'all', players, par_choices: { h18: 4 } });
    const ch = async () => (await state(ids[OWNER]!, R1)).participants.map((p: any) => p.courseHandicap);
    // 12.4 x 137/113 + (70.8 - 71) = 14.83 -> 15; 17.9 x 137/113 - 0.2 = 21.50 -> 22
    expect(await ch()).toEqual([15, 22]);
    await q(ids[OWNER]!, 'select press.choose_par($1, $2, $3, $4)', [R1, 'h18', 5, 'c1']);
    // 12.4 x 138/113 + (71.0 - 72) = 14.14 -> 14; 17.9 x 138/113 - 1 = 20.86 -> 21
    expect(await ch()).toEqual([14, 21]);
    // The front nine has no two-way hole: no choice needed, the normal rating.
    await start(ids[OWNER]!, { id: R2, layout_id: gold, scope: 'front', players });
    expect((await state(ids[OWNER]!, R2)).participants.map((p: any) => p.courseHandicap)).toEqual([7, 11]);
  });

  it('my rounds lists the rounds I play in, newest first', async () => {
    await teeOff();
    await start(ids[BOB]!, { id: R2, layout_id: layout, play_date: '2026-07-01', players: [{ pid: 'b', kind: 'member', member_id: mem[BOB] }] });
    await score(ids[BOB]!, R1, 'p2', 'h1', { gross: 5 }, 'z');
    expect(await q(ids[BOB]!, 'select id, course_name, tee_name, players, holes, scored from press.my_rounds()')).toEqual([
      { id: R2, course_name: 'Harbor Links', tee_name: 'Blue', players: ['Bob'], holes: 18, scored: 0 },
      { id: R1, course_name: 'Harbor Links', tee_name: 'Blue', players: ['Olive', 'Bob', 'Gus'], holes: 18, scored: 1 },
    ]);
    expect(await q(ids[CAROL]!, 'select id from press.my_rounds()')).toEqual([]);
  });

  it('handicap history: members set their own index, read the club, cannot write rows', async () => {
    await q(ids[BOB]!, 'select press.set_my_index(18.6)');
    // Club members read each other's index through the member list; the helper itself is not open to callers.
    const club = await one<{ m: Array<{ id: string; index: number }> }>(ids[CAROL]!, 'select press.club_members() m');
    expect(club.m.find((x) => x.id === mem[BOB])!.index).toBe(18.6);
    await expect(q(ids[CAROL]!, 'select press.current_index($1)', [mem[BOB]])).rejects.toThrow(/permission denied/i);
    await expect(q(ids[BOB]!, 'select press.set_my_index(60)')).rejects.toThrow('+10 to 54');
    await expect(q(ids[BOB]!, `insert into press.handicap_history (member_id, index_value, effective_on) values ($1, 1, current_date)`, [mem[BOB]])).rejects.toThrow(/permission denied/i);
    expect(await q(ids[EVE]!, 'select * from press.handicap_history')).toEqual([]);
  });
});
