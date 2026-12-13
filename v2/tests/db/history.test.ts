// Course cards, imported rounds, the private journal, handicap history and the club feed on real Postgres.
// Synthetic people and courses only.
import { beforeEach, describe, expect, it } from 'vitest';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OWNER = 1, BOB = 2, CAROL = 3;
let db: PG;
let ids: Record<number, string>;
let mem: Record<number, string>;
let layout: string;

const R1 = '10000000-0000-4000-8000-000000000001';
const R2 = '10000000-0000-4000-8000-000000000002';
const I1 = '30000000-0000-4000-8000-000000000001';
const I2 = '30000000-0000-4000-8000-000000000002';
const N1 = '40000000-0000-4000-8000-000000000001';

const card = (n = 18) => Array.from({ length: n }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: [4, 3, 5][i % 3]!, si: ((i * 7) % n) + 1 }));
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const one = async <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => (await q<T>(uid, sql, args))[0]!;
const j = (uid: string, sql: string, args: unknown[] = []) => one<{ j: any }>(uid, sql, args).then((r) => r.j);

async function join(n: number, email: string, name: string) {
  const inv = await one<{ token: string }>(ids[OWNER]!, 'select * from press.issue_invitation($1)', [email]);
  return (await one<{ m: string }>(ids[n]!, 'select press.redeem_invitation($1, $2) m', [inv.token, name])).m;
}
const imp = (over: Record<string, unknown> = {}) => JSON.stringify({ id: I1, playDate: '2026-06-01', courseName: 'Harbor Links', teeName: 'Blue', holesCount: 18, kind: 'total', total: 88, totalKind: 'gross', indexAtPlay: 14.2, source: 'paper', sourceNote: 'Club card', sourceRef: null, ...over });

describe.skipIf(!hasPg)('history, journal and feed on the server', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OWNER]: await user(db, OWNER, 'owner@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CAROL]: await user(db, CAROL, 'carol@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OWNER]]), 'service_role');
    mem = { [OWNER]: (await one<{ id: string }>(ids[OWNER]!, 'select id from press.members')).id, [BOB]: await join(BOB, 'bob@example.test', 'Bob'), [CAROL]: await join(CAROL, 'carol@example.test', 'Carol') };
    const res = await j(ids[OWNER]!, `select press.save_course_card(null, 'Harbor Links', 'Coast', 'Blue', $1::jsonb, 71.2, 128) j`, [JSON.stringify(card())]);
    layout = res.layoutId;
  });

  it('a course card is saved in one step; more tees join the same course; bad cards are refused in plain words', async () => {
    const lib = await j(ids[BOB]!, 'select press.course_library() j');
    expect(lib).toHaveLength(1);
    const course = lib[0].id;
    await j(ids[BOB]!, `select press.save_course_card($1, null, null, 'White', $2::jsonb, null, null) j`, [course, JSON.stringify(card())]);
    const tees = (await j(ids[BOB]!, 'select press.course_library() j'))[0].tees;
    expect(tees.map((t: any) => [t.tee.name, t.unrated])).toEqual([['Blue', false], ['White', true]]);
    await expect(q(ids[BOB]!, `select press.save_course_card(null, 'Pine', '', 'Blue', $1::jsonb, 71, 128)`, [JSON.stringify(card(9))])).rejects.toThrow('Course rating looks wrong for 9 holes.');
    await expect(q(ids[BOB]!, `select press.save_course_card(null, 'harbor links', '', 'Blue', $1::jsonb, null, null)`, [JSON.stringify(card())])).rejects.toThrow('already in the library');
    // Nothing half-saved: the refused course did not appear.
    expect(await j(ids[BOB]!, 'select press.course_library() j')).toHaveLength(1);
  });

  it('imports: checked like the app, private to their owner, safe to save twice, duplicates refused', async () => {
    const saved = await j(ids[BOB]!, 'select press.save_import($1::jsonb) j', [imp()]);
    expect(saved).toMatchObject({ id: I1, scoreTotal: 88, complete: true, totalKind: 'gross' });
    await j(ids[BOB]!, 'select press.save_import($1::jsonb) j', [imp({ total: 87 })]);
    expect((await j(ids[BOB]!, 'select press.my_imports() j')).map((x: any) => x.scoreTotal)).toEqual([87]);
    // Nobody else sees it, edits it or removes it; the table itself is closed to members.
    expect(await j(ids[CAROL]!, 'select press.my_imports() j')).toEqual([]);
    await expect(q(ids[CAROL]!, 'select press.save_import($1::jsonb)', [imp()])).rejects.toThrow('No such round.');
    await q(ids[CAROL]!, 'select press.remove_import($1)', [I1]);
    expect(await j(ids[BOB]!, 'select press.my_imports() j')).toHaveLength(1);
    await expect(q(ids[CAROL]!, 'select * from press.past_rounds')).rejects.toThrow(/permission denied/);
    // Plain-words refusals.
    for (const [over, msg] of [[{ total: 30 }, 'A 18-hole total is from 40 to 220.'], [{ playDate: '2999-01-01' }, 'future'], [{ courseName: '  ' }, 'Which course'], [{ sourceNote: '' }, 'where the score comes from'], [{ kind: 'holes', layoutId: null }, 'Pick the course']] as const) {
      await expect(q(ids[BOB]!, 'select press.save_import($1::jsonb)', [imp({ id: I2, ...over })])).rejects.toThrow(msg);
    }
    // Same record twice.
    await j(ids[BOB]!, 'select press.save_import($1::jsonb) j', [imp({ id: I2, source: 'other_app', sourceRef: 'X-1', sourceNote: 'Old app' })]);
    await expect(q(ids[BOB]!, 'select press.save_import($1::jsonb)', [imp({ id: '30000000-0000-4000-8000-000000000003', source: 'other_app', sourceRef: 'x-1', sourceNote: 'Old app' })])).rejects.toThrow('already saved');
    await q(ids[BOB]!, 'select press.remove_import($1)', [I2]);
    expect(await j(ids[BOB]!, 'select press.my_imports() j')).toHaveLength(1);
  });

  it('hole-by-hole imports use the library card, not one sent by the phone', async () => {
    const gross = { h1: 5, h2: 3, h3: 6 };
    const x = await j(ids[BOB]!, 'select press.save_import($1::jsonb) j', [imp({ kind: 'holes', layoutId: layout, gross, total: null, holes: [{ id: 'fake' }] })]);
    expect(x).toMatchObject({ scoreTotal: 14, complete: false, kind: 'holes' });
    expect(x.holes).toHaveLength(18);
    expect(x.holes[0]).toMatchObject({ id: 'h1', par: 4 });
    await expect(q(ids[BOB]!, 'select press.save_import($1::jsonb)', [imp({ id: I2, kind: 'holes', layoutId: layout, gross: { h1: 0 } })])).rejects.toThrow('Hole 1: a score is 1 to 20.');
    await expect(q(ids[BOB]!, 'select press.save_import($1::jsonb)', [imp({ id: I2, kind: 'holes', layoutId: layout, gross: { h99: 4 } })])).rejects.toThrow('not on this card');
    await expect(q(ids[BOB]!, 'select press.save_import($1::jsonb)', [imp({ id: I2, kind: 'holes', layoutId: layout, gross: { h1: 'x' } })])).rejects.toThrow('Hole 1: a score is 1 to 20.');
    await expect(q(ids[BOB]!, 'select press.save_import($1::jsonb)', [imp({ id: I2, kind: 'holes', layoutId: layout, gross: { h1: 4 }, totalKind: 'adjusted' })])).rejects.toThrow('strokes taken');
  });

  it('the journal: only its writer reads it, even when the card is shared with the club', async () => {
    await one(ids[OWNER]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R1, layout_id: layout, scope: 'all', play_date: '2026-06-01', time_zone: 'UTC', visibility: 'club', players: [{ pid: 'p1', kind: 'member', member_id: mem[OWNER] }, { pid: 'p2', kind: 'member', member_id: mem[BOB] }] })]);
    await q(ids[BOB]!, `select press.save_journal_note($1, $2, 'h1', $3)`, [N1, R1, 'Pulled it\u0007 left.\n\n\n\nChipped on.']);
    await q(ids[BOB]!, `select press.save_journal_note($1, $2, 'h1', $3)`, [N1, R1, 'Pulled it left.\n\n\n\nChipped on.']); // safe to resend / edit
    const mine = await j(ids[BOB]!, 'select press.my_journal($1) j', [R1]);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ holeId: 'h1', text: 'Pulled it left.\n\nChipped on.' });
    // The round's other player and a club member can see the card but not the note.
    expect(await j(ids[OWNER]!, 'select press.my_journal($1) j', [R1])).toEqual([]);
    expect(await j(ids[CAROL]!, 'select press.my_journal($1) j', [R1])).toEqual([]);
    expect(JSON.stringify(await j(ids[CAROL]!, 'select press.round_state($1) j', [R1]))).not.toContain('Pulled');
    await expect(q(ids[CAROL]!, 'select * from press.journal_notes')).rejects.toThrow(/permission denied/);
    // Not a player, someone else's note id, a hole that is not in the round.
    await expect(q(ids[CAROL]!, `select press.save_journal_note('40000000-0000-4000-8000-000000000002', $1, null, 'x')`, [R1])).rejects.toThrow('No such round.');
    await expect(q(ids[OWNER]!, `select press.save_journal_note($1, $2, null, 'mine now')`, [N1, R1])).rejects.toThrow('No such note.');
    await expect(q(ids[BOB]!, `select press.save_journal_note('40000000-0000-4000-8000-000000000003', $1, 'h99', 'x')`, [R1])).rejects.toThrow('not in this round');
    // GPS stays private and immutable after the first located save; old clients may still edit text.
    const fix={lat:41.7,lng:-69.9,accuracyM:8,capturedAt:'2026-06-01T12:00:00.000Z'};
    await q(ids[BOB]!, 'select press.save_journal_note_located($1,$2,$3,$4,$5::jsonb)', [N1,R1,'h1','GPS note',JSON.stringify(fix)]);
    expect((await j(ids[BOB]!, 'select press.my_journal($1) j', [R1]))[0]).toMatchObject({location:fix});
    await q(ids[BOB]!, 'select press.save_journal_note_located($1,$2,$3,$4,$5::jsonb)', [N1,R1,'h1','Edit',JSON.stringify({...fix,lat:41.8})]);
    await q(ids[BOB]!, 'select press.save_journal_note($1,$2,$3,$4)', [N1,R1,'h1','Old client edit']);
    expect((await j(ids[BOB]!, 'select press.my_journal($1) j', [R1]))[0]).toMatchObject({location:fix,text:'Old client edit'});
    await expect(q(ids[BOB]!, 'select press.save_journal_note_located($1,$2,$3,$4,$5::jsonb)', [N1,R1,'h1','Bad fix',JSON.stringify({...fix,lat:91})])).rejects.toThrow('Invalid note GPS location');
    await expect(q(ids[OWNER]!, 'select press.save_journal_note_located($1,$2,$3,$4,$5::jsonb)', [N1,R1,'h1','Not mine',JSON.stringify(fix)])).rejects.toThrow('No such note');
    expect(await j(ids[OWNER]!, 'select press.my_journal($1) j', [R1])).toEqual([]);
    expect(await j(ids[CAROL]!, 'select press.my_journal($1) j', [R1])).toEqual([]);
    // Empty text removes it.
    await q(ids[BOB]!, `select press.save_journal_note($1, $2, 'h1', '  ')`, [N1, R1]);
    expect(await j(ids[BOB]!, 'select press.my_journal($1) j', [R1])).toEqual([]);
  });

  it('handicap history is my own, newest first', async () => {
    await q(ids[BOB]!, 'select press.set_my_index(20.0, $1)', ['2026-01-01']);
    await q(ids[BOB]!, 'select press.set_my_index(18.6, $1)', ['2026-05-01']);
    expect((await j(ids[BOB]!, 'select press.my_index_history() j')).map((x: any) => [Number(x.index), x.effectiveOn])).toEqual([[18.6, '2026-05-01'], [20, '2026-01-01']]);
    expect(await j(ids[CAROL]!, 'select press.my_index_history() j')).toEqual([]);
  });

  it('the feed shows club rounds, never private ones or ones sealed in a challenge', async () => {
    const p = (id: string, visibility: string, who: number) => JSON.stringify({ id, layout_id: layout, scope: 'all', play_date: '2026-06-01', time_zone: 'UTC', visibility, players: [{ pid: 'p1', kind: 'member', member_id: mem[who] }] });
    await one(ids[OWNER]!, 'select press.start_round($1::jsonb)', [p(R1, 'club', OWNER)]);
    await one(ids[BOB]!, 'select press.start_round($1::jsonb)', [p(R2, 'private', BOB)]);
    await q(ids[OWNER]!, `select press.set_score($1, 'p1', 'h1', '{"gross":5}'::jsonb, 'q1')`, [R1]);
    const feed = await j(ids[CAROL]!, 'select press.club_feed(30) j');
    expect(feed.map((x: any) => x.round.id)).toEqual([R1]);
    expect(feed[0].round.scores.p1.h1.gross).toBe(5);
    expect((await j(ids[BOB]!, 'select press.club_feed(30) j')).map((x: any) => x.round.id)).toEqual([R1]);
    // A round sealed for a challenge drops out of the feed.
    await as(db, null, async () => {
      const c = (await rows<{ id: string }>(db, `insert into press.challenges (id, club_id, proposer, opponent, status, doc) select gen_random_uuid(), club_id, $1, $2, 'accepted', '{}' from press.members where id = $1 returning id`, [mem[OWNER], mem[BOB]]))[0]!.id;
      await rows(db, 'insert into press.round_seals (round_id, challenge_id, active) values ($1, $2, true)', [R1, c]);
    }, 'service_role');
    expect(await j(ids[CAROL]!, 'select press.club_feed(30) j')).toEqual([]);
  });
});
