// A ghost from anywhere (owner's request, 2026-12-05) on real Postgres: other tees of this course, another course, and
// a simulated golfer. The server copies a real round's scores itself, checks the hole match, and works out the ghost's
// handicap the same way as the app. Synthetic people and courses only.
import { beforeEach, describe, expect, it } from 'vitest';
import { fitRound, ghostCourseHandicap, type PastRound } from '../../src/domain/ghost/ghost';
import { simulatedGhost } from '../../src/domain/ghost/simulated';
import type { HoleSpec } from '../../src/domain/golf/types';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2;
let db: PG, ids: Record<number, string>, mem: Record<number, string>;
let harbor: string, blue: string, white: string, pine: string;
const R1 = '40000000-0000-4000-8000-000000000001', R2 = '40000000-0000-4000-8000-000000000002', R3 = '40000000-0000-4000-8000-000000000003', R4 = '40000000-0000-4000-8000-000000000004';
// Harbor Links (par 71): Blue and White are the same holes by number with their own ids; hole 18 can play 4 or 5.
const PARS = Array.from({ length: 18 }, (_, i) => (i === 17 ? 4 : [4, 3, 5][i % 3]!));
const blueCard: HoleSpec[] = PARS.map((par, i) => ({ id: `h${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1, ...(i === 17 ? { altPar: 5 } : {}) }));
const whiteCard: HoleSpec[] = PARS.map((par, i) => ({ id: `w${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1 }));
// Pine Ridge (par 71): a different course.
const PINE = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 3, 4, 4, 4];
const pineCard: HoleSpec[] = PINE.map((par, i) => ({ id: `p${i + 1}`, number: i + 1, par, si: [5, 1, 17, 9, 3, 13, 15, 7, 11, 6, 2, 18, 4, 10, 16, 12, 8, 14][i]! }));

const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const one = async <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => (await q<T>(uid, sql, args))[0]!;
const start = (uid: string, p: Record<string, unknown>) => one(uid, 'select press.start_round($1::jsonb) id', [JSON.stringify(p)]);
const state = (uid: string, r: string) => one<{ s: any }>(uid, 'select press.round_state($1) s', [r]).then((x) => x.s);
const score = (uid: string, r: string, pid: string, h: string, gross: number, req: string) => q(uid, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [r, pid, h, JSON.stringify({ gross }), req]);
const blueTee = { teeId: 'blue', name: 'Blue', holes: 18 as const, rating: 71.2, slope: 128, par: 71 };

/** Bob plays a finished club round on a card, scoring `base + hole number` on each hole (sentinel values). */
async function bobPlays(id: string, layout: string, card: HoleSpec[], base: number, visibility = 'club') {
  await start(ids[BOB]!, { id, layout_id: layout, play_date: '2026-05-01', visibility, players: [{ pid: 'b', kind: 'member', member_id: mem[BOB] }] });
  for (const h of card) await score(ids[BOB]!, id, 'b', h.id, base + h.number, `${id}-${h.id}`);
  await q(ids[BOB]!, `select press.set_round_status($1, 'finished', $2)`, [id, `fin-${id}`]);
}
const teeOff = (ghost: Record<string, unknown>, id = R1) => start(ids[OLIVE]!, { id, layout_id: blue, players: [{ pid: 'me', kind: 'member', member_id: mem[OLIVE] }, { pid: 'gh', kind: 'ghost', ...ghost }] });

describe.skipIf(!hasPg)('a ghost from anywhere', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const t = (await one<{ token: string }>(ids[OLIVE]!, 'select token from press.issue_invitation($1)', ['bob@example.test'])).token;
    mem = { [OLIVE]: (await one<{ id: string }>(ids[OLIVE]!, 'select id from press.members')).id, [BOB]: (await one<{ m: string }>(ids[BOB]!, 'select press.redeem_invitation($1, $2) m', [t, 'Bob'])).m };
    await q(ids[OLIVE]!, 'select press.set_my_index(12.4, $1)', ['2026-01-01']);
    await q(ids[BOB]!, 'select press.set_my_index(20.0, $1)', ['2026-01-01']);
    harbor = (await one<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links', 'Coast') c`)).c;
    blue = (await one<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [harbor, JSON.stringify(blueCard)])).l;
    white = (await one<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'White', $2::jsonb, 69.0, 120) l`, [harbor, JSON.stringify(whiteCard)])).l;
    const pc = (await one<{ c: string }>(ids[OLIVE]!, `select press.add_course('Pine Ridge', 'Hills') c`)).c;
    pine = (await one<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'White', $2::jsonb, 70.4, 126) l`, [pc, JSON.stringify(pineCard)])).l;
  });

  it('the pool holds rounds from every course, with where they were played; never a private round of someone else', async () => {
    await bobPlays(R2, white, whiteCard, 40);
    await bobPlays(R4, pine, pineCard, 60);
    await bobPlays(R3, pine, pineCard, 80, 'private');
    const pool = (await one<{ j: PastRound[] }>(ids[OLIVE]!, 'select press.ghost_rounds_all() j')).j;
    expect(pool.map((r) => [r.id, r.course, r.courseId === harbor])).toEqual([[R2, 'Harbor Links · White', true], [R4, 'Pine Ridge · White', false]]);
    expect(pool.map((r) => r.id)).not.toContain(R3);
    // Bob sees his own private round
    expect((await one<{ j: PastRound[] }>(ids[BOB]!, 'select press.ghost_rounds_all() j')).j.map((r) => r.id)).toContain(R3);
  });

  it('other tees: hole for hole by number, the handicap worked out for the tees it played, and it follows a par choice', async () => {
    await bobPlays(R2, white, whiteCard, 40);
    const byNumber = Object.fromEntries(blueCard.map((h) => [h.id, `w${h.number}`]));
    await expect(teeOff({ ghost_round: R2, ghost_pid: 'b' })).rejects.toThrow('cannot be matched'); // no map from other tees
    await expect(teeOff({ ghost_round: R2, ghost_pid: 'b', ghost_map: { ...byNumber, h1: 'w2', h2: 'w1' } })).rejects.toThrow('same hole numbers');
    await expect(teeOff({ ghost_round: R2, ghost_pid: 'b', ghost_map: { ...byNumber, h1: 'w2' } })).rejects.toThrow('cannot be matched'); // w2 twice
    await expect(teeOff({ ghost_round: R2, ghost_pid: 'b', ghost_map: { ...byNumber, h1: 'nope' } })).rejects.toThrow('cannot be matched');
    await teeOff({ ghost_round: R2, ghost_pid: 'b', ghost_map: byNumber });
    let s = await state(ids[OLIVE]!, R1);
    // Index 20 on White 69.0 / 120 / par 71: 20 x 120/113 - 2 = 19.24 -> 19 (on Blue it would be 20 x 128/113 + 0.2 = 22.85 -> 23).
    expect(s.participants[1]).toMatchObject({ kind: 'ghost', name: 'Bob', index: 20, courseHandicap: 19 });
    expect(s.ghosts.gh).toMatchObject({ tier: 'other_tees', course: 'Harbor Links · White', gross: {} });
    // The app works it out the same way.
    const fit = fitRound({ id: R2, ownerId: '', ownerName: 'Bob', playDate: '2026-05-01', layoutId: white, courseId: harbor, tee: { teeId: white, name: 'White', holes: 18, rating: 69, slope: 120, par: 71 }, holes: whiteCard, indexAtPlay: 20, gross: Object.fromEntries(whiteCard.map((h) => [h.id, 40 + h.number])), statsCoverage: 0, source: 'app', shareable: true },
      { layoutId: blue, courseId: harbor, holes: blueCard, tee: blueTee });
    if ('reason' in fit) throw new Error(fit.reason);
    expect(ghostCourseHandicap(fit, 20, blueTee, blueCard)).toBe(19);
    // Scores come from Bob's real card, shown once Olive has played the hole.
    await score(ids[OLIVE]!, R1, 'me', 'h5', 5, 'o5');
    s = await state(ids[OLIVE]!, R1);
    expect(s.ghosts.gh.gross).toEqual({ h5: 45 });
    // Hole 18 played as a par 5 today: par 72 here against its 71, so one stroke fewer: 18.
    await q(ids[OLIVE]!, `select press.choose_par($1, 'h18', 5, 'p18')`, [R1]);
    expect((await state(ids[OLIVE]!, R1)).participants[1].courseHandicap).toBe(18);
  });

  it('another course: any one-to-one match the app worked out; scores from the real round; handicap from that course', async () => {
    await bobPlays(R4, pine, pineCard, 60);
    const pool = (await one<{ j: PastRound[] }>(ids[OLIVE]!, 'select press.ghost_rounds_all() j')).j;
    const fit = fitRound(pool.find((r) => r.id === R4)!, { layoutId: blue, courseId: harbor, holes: blueCard.map((h) => ({ ...h, altPar: null })), tee: blueTee });
    if ('reason' in fit) throw new Error(fit.reason);
    await teeOff({ ghost_round: R4, ghost_pid: 'b', ghost_map: fit.map });
    const s = await state(ids[OLIVE]!, R1);
    // Index 20 on Pine White 70.4 / 126 / par 71: 20 x 126/113 - 0.6 = 21.70 -> 22; its holes par 71, here par 71 too: 22.
    expect(s.participants[1].courseHandicap).toBe(22);
    expect(ghostCourseHandicap(fit, 20, blueTee, blueCard)).toBe(22);
    expect(s.ghosts.gh).toMatchObject({ tier: 'other_course', course: 'Pine Ridge · White' });
    expect(s.ghosts.gh.rated.holes).toHaveLength(18);
    for (const h of blueCard) await score(ids[OLIVE]!, R1, 'me', h.id, 4, `o-${h.id}`);
    const shown = (await state(ids[OLIVE]!, R1)).ghosts.gh.gross;
    for (const h of blueCard) expect(shown[h.id]).toBe(60 + Number(fit.map[h.id]!.slice(1)));
  });

  it('a simulated golfer: its card is checked for shape and range, labelled, and plays off its own index here', async () => {
    const live = { layoutId: blue, courseId: harbor, holes: blueCard, tee: blueTee };
    const g = simulatedGhost(live, 15, 'sim-seed', '2026-06-01');
    const sim = (over: Record<string, unknown> = {}) => ({ ghost_sim: { model: 'press-sim-1', index: 15, seed: 'sim-seed', gross: g.gross, ...over } });
    await expect(teeOff(sim({ model: 'tour-pro' }))).rejects.toThrow('Unknown simulated golfer');
    await expect(teeOff(sim({ index: 60 }))).rejects.toThrow('+10.0 to 54.0');
    await expect(teeOff(sim({ gross: { ...g.gross, h3: 16 } }))).rejects.toThrow('covers every hole');
    const { h4: _gone, ...short } = g.gross;
    await expect(teeOff(sim({ gross: short }))).rejects.toThrow('covers every hole');
    await teeOff(sim());
    const s = await state(ids[OLIVE]!, R1);
    const base = (await one<{ ch: number }>(ids[OLIVE]!, 'select press.course_handicap(15.0, 71.2, 128, 71, 18, 18) ch')).ch;
    expect(s.participants[1]).toMatchObject({ kind: 'ghost', name: 'Simulated', index: 15, courseHandicap: base });
    expect(s.ghosts.gh).toMatchObject({ tier: 'simulated', sim: { model: 'press-sim-1', index: 15, seed: 'sim-seed' }, gross: {} });
    await score(ids[OLIVE]!, R1, 'me', 'h1', 4, 'o1');
    expect((await state(ids[OLIVE]!, R1)).ghosts.gh.gross).toEqual({ h1: g.gross.h1 });
    // Only ghosts carry ghost details.
    await expect(rows(db, `update press.round_players set ghost_tier = 'simulated' where kind = 'member'`)).rejects.toThrow(/ghost_fields_only_ghosts/);
  });
});
