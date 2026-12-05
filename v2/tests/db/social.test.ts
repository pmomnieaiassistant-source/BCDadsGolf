// Feed and following on real Postgres: the server switch, follows and live alerts, comments (cleaned, retried safely,
// removed for real), reactions, feed events, notifications, and concealment of sealed rounds and private challenges.
import { beforeEach, describe, expect, it } from 'vitest';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, CARA = 3, EVE = 4;
const R1 = '71000000-0000-4000-8000-000000000001', R2 = '71000000-0000-4000-8000-000000000002', R3 = '71000000-0000-4000-8000-000000000003';
const C1 = '71000000-0000-4000-8000-0000000000c1', C2 = '71000000-0000-4000-8000-0000000000c2';
const CH = '71000000-0000-4000-8000-0000000000aa';
let db: PG, ids: Record<number, string>, mem: Record<number, string>, layout: string;
const card = Array.from({ length: 9 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: 4, si: i + 1 }));
const q = <T = Record<string, unknown>>(who: number, sql: string, args: unknown[] = []) => as(db, ids[who]!, () => rows<T>(db, sql, args));
const one = async <T = unknown>(who: number, sql: string, args: unknown[] = []) => (await q<{ x: T }>(who, sql, args))[0]!.x;
const service = (sql: string, args: unknown[] = []) => as(db, null, () => rows(db, sql, args), 'service_role');
const socialOn = () => rows(db, `update press.features set enabled = true where id = 'social'`);
const start = (who: number, id: string, visibility: 'club' | 'private') =>
  q(who, 'select press.start_round($1::jsonb)', [JSON.stringify({ id, layout_id: layout, play_date: '2026-06-01', visibility, players: [{ pid: 'p', kind: 'member', member_id: mem[who] }] })]);
const finish = (who: number, id: string) => q(who, `select press.set_round_status($1, 'finished', $2)`, [id, `fin-${id}`]);
type Events = Array<{ kind: string; roundId: string | null; challengeId: string | null; actor: string | null; comments: number; reactions: number }>;
type Notes = { unread: number; items: Array<{ id: number; kind: string; roundId: string; actor: string; course: string; read: boolean }> };
type Social = { comments: Array<{ id: string; author: string; mine: boolean; body: string; removed: boolean }>; reactions: Record<string, { n: number; mine: boolean }> };

describe.skipIf(!hasPg)('feed and following', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [CARA]: await user(db, CARA, 'cara@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await service(`select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]);
    mem = { [OLIVE]: (await q<{ id: string }>(OLIVE, 'select id from press.members'))[0]!.id };
    for (const [who, email, name] of [[BOB, 'bob@example.test', 'Bob'], [CARA, 'cara@example.test', 'Cara']] as const) {
      const t = (await q<{ token: string }>(OLIVE, 'select token from press.issue_invitation($1)', [email]))[0]!.token;
      mem[who] = await one<string>(who, 'select press.redeem_invitation($1, $2) x', [t, name]);
    }
    const course = await one<string>(OLIVE, `select press.add_course('Harbor Links', 'Coast') x`);
    layout = await one<string>(OLIVE, `select press.save_layout($1, 'Blue', $2::jsonb, 35.1, 120) x`, [course, JSON.stringify(card)]);
  });

  it('is switched off on the server: every call refuses and nothing is recorded', async () => {
    for (const sql of [
      'select press.follow($1, true)', 'select press.my_follows()', 'select press.club_events()', 'select press.my_notifications()',
      `select press.react('${R1}', 'nice', true)`, `select press.add_comment('${C1}', '${R1}', 'hi')`, `select press.round_social('${R1}')`,
    ]) await expect(q(OLIVE, sql, sql.includes('$1') ? [mem[BOB]] : [])).rejects.toThrow('switched off');
    await start(BOB, R1, 'club');
    await finish(BOB, R1);
    expect(await rows(db, 'select * from press.feed_events')).toEqual([]);
    expect(await rows(db, 'select * from press.notifications')).toEqual([]);
    // Members can neither switch it on nor reach the tables directly.
    await expect(q(BOB, `update press.features set enabled = true where id = 'social'`)).rejects.toThrow(/permission denied/i);
    for (const t of ['follows', 'round_comments', 'round_reactions', 'feed_events', 'notifications']) {
      await expect(q(BOB, `select * from press.${t}`)).rejects.toThrow(/permission denied/i);
    }
    await expect(as(db, null, () => rows(db, 'select press.club_events()'), 'anon')).rejects.toThrow(/permission denied/i);
  });

  it('following: live alerts when a followed golfer starts and finishes a club round, never for a private one', async () => {
    await socialOn();
    await expect(q(OLIVE, 'select press.follow($1, true)', [mem[OLIVE]])).rejects.toThrow('cannot follow yourself');
    await expect(q(OLIVE, 'select press.follow($1, true)', ['71000000-0000-4000-8000-00000000dead'])).rejects.toThrow('not in the club');
    const f = await one<{ following: Array<{ name: string; liveAlerts: boolean }>; followers: number }>(OLIVE, 'select press.follow($1, true) x', [mem[BOB]]);
    expect(f).toEqual({ following: [{ memberId: mem[BOB], name: 'Bob', liveAlerts: true }], followers: 0 });
    await q(CARA, 'select press.follow($1, true, false)', [mem[BOB]]); // Cara follows without alerts
    expect((await one<{ followers: number }>(BOB, 'select press.my_follows() x')).followers).toBe(2);

    await start(BOB, R2, 'private');
    await start(BOB, R1, 'club');
    const ev = await one<Events>(OLIVE, 'select press.club_events() x');
    expect(ev.map((e) => [e.kind, e.roundId, e.actor])).toEqual([['round_started', R1, 'Bob']]);
    let n = await one<Notes>(OLIVE, 'select press.my_notifications() x');
    expect(n.unread).toBe(1);
    expect(n.items.map((i) => [i.kind, i.roundId, i.actor, i.course])).toEqual([['followed_started', R1, 'Bob', 'Harbor Links']]);
    expect((await one<Notes>(CARA, 'select press.my_notifications() x')).items).toEqual([]);
    expect((await one<Notes>(BOB, 'select press.my_notifications() x')).items).toEqual([]);

    await finish(BOB, R1);
    // Reopening and finishing again does not repeat anything.
    await q(BOB, `select press.set_round_status($1, 'in_progress', 'reopen')`, [R1]);
    await finish(BOB, R1);
    expect((await one<Events>(OLIVE, 'select press.club_events() x')).map((e) => e.kind)).toEqual(['round_finished', 'round_started']);
    n = await one<Notes>(OLIVE, 'select press.my_notifications() x');
    expect(n.items.map((i) => i.kind)).toEqual(['followed_finished', 'followed_started']);
    n = await one<Notes>(OLIVE, 'select press.mark_notifications_read($1) x', [n.items[0]!.id]);
    expect(n.unread).toBe(0);
    expect(n.items.every((i) => i.read)).toBe(true);

    await q(OLIVE, 'select press.follow($1, false)', [mem[BOB]]);
    expect((await one<{ following: unknown[] }>(OLIVE, 'select press.my_follows() x')).following).toEqual([]);
  });

  it('comments: cleaned, retried safely, tell the golfers, and removed for real', async () => {
    await socialOn();
    await start(BOB, R1, 'club');
    await start(OLIVE, R3, 'private');
    let s = await one<Social>(OLIVE, 'select press.add_comment($1, $2, $3) x', [C1, R1, '  Great\nputt\u0007 on   4  ']);
    expect(s.comments).toEqual([expect.objectContaining({ id: C1, author: 'Olive', mine: true, body: 'Great putt on 4', removed: false })]);
    // The same request again adds nothing; someone else reusing the id is refused.
    s = await one<Social>(OLIVE, 'select press.add_comment($1, $2, $3) x', [C1, R1, 'Great putt on 4']);
    expect(s.comments).toHaveLength(1);
    await expect(q(CARA, 'select press.add_comment($1, $2, $3)', [C1, R1, 'mine now'])).rejects.toThrow('already used');
    await expect(q(CARA, 'select press.add_comment($1, $2, $3)', [C2, R1, ' \n\t '])).rejects.toThrow('Write something');
    // Long text is cut to 500 characters; text is stored, never run.
    s = await one<Social>(CARA, 'select press.add_comment($1, $2, $3) x', [C2, R1, `<b>${'x'.repeat(600)}`]);
    expect(s.comments[1]!.body).toHaveLength(500);
    expect(s.comments[1]!.body.startsWith('<b>')).toBe(true);
    // Bob, whose round it is, is told twice; the writers are not told about their own comments.
    expect((await one<Notes>(BOB, 'select press.my_notifications() x')).items.map((i) => [i.kind, i.actor])).toEqual([['comment', 'Cara'], ['comment', 'Olive']]);
    expect((await one<Notes>(OLIVE, 'select press.my_notifications() x')).items).toEqual([]);
    // Nobody can comment on a round they cannot see; a non-member cannot comment at all.
    await expect(q(BOB, 'select press.add_comment($1, $2, $3)', ['71000000-0000-4000-8000-0000000000c3', R3, 'peek'])).rejects.toThrow('not available');
    await expect(q(EVE, 'select press.round_social($1)', [R1])).rejects.toThrow('Members only');
    // Only the writer or an admin removes; the text is gone, not hidden.
    await expect(q(BOB, 'select press.remove_comment($1)', [C2])).rejects.toThrow('Only the writer');
    s = await one<Social>(CARA, 'select press.remove_comment($1) x', [C2]);
    expect(s.comments[1]).toMatchObject({ body: '', removed: true });
    await one(OLIVE, 'select press.remove_comment($1) x', [C1]); // Olive is the owner, and the writer
    expect(await rows(db, `select body from press.round_comments where body <> ''`)).toEqual([]);
    expect((await one<Events>(BOB, 'select press.club_events() x'))[0]!.comments).toBe(0);
  });

  it('reactions: one of each kind per golfer, counted', async () => {
    await socialOn();
    await start(BOB, R1, 'club');
    await q(OLIVE, `select press.react($1, 'nice', true)`, [R1]);
    await q(OLIVE, `select press.react($1, 'nice', true)`, [R1]);
    await q(CARA, `select press.react($1, 'nice', true)`, [R1]);
    let s = await one<Social>(OLIVE, `select press.react($1, 'clap', true) x`, [R1]);
    expect(s.reactions).toEqual({ nice: { n: 2, mine: true }, clap: { n: 1, mine: true } });
    s = await one<Social>(OLIVE, `select press.react($1, 'nice', false) x`, [R1]);
    expect(s.reactions).toEqual({ nice: { n: 1, mine: false }, clap: { n: 1, mine: true } });
    await expect(q(OLIVE, `select press.react($1, 'money', true)`, [R1])).rejects.toThrow('Unknown reaction');
    expect((await one<Events>(BOB, 'select press.club_events() x'))[0]!.reactions).toBe(2);
  });

  it('a sealed round leaves the feed, comments and notifications until it is revealed; challenges stay between their golfers', async () => {
    await socialOn();
    await q(OLIVE, 'select press.follow($1, true)', [mem[BOB]]);
    await start(BOB, R1, 'club');
    await q(OLIVE, 'select press.add_comment($1, $2, $3)', [C1, R1, 'Go on Bob']);
    await service(`insert into press.challenges (id, club_id, proposer, opponent, status, doc) select $1, club_id, $2, $3, 'accepted', '{}' from press.members where id = $2`, [CH, mem[BOB], mem[CARA]]);
    await service('insert into press.round_seals (round_id, challenge_id) values ($1, $2)', [R1, CH]);

    expect(await one<Events>(OLIVE, 'select press.club_events() x')).toEqual([]);
    expect(await one<Notes>(OLIVE, 'select press.my_notifications() x')).toEqual({ unread: 0, items: [] });
    expect((await one<Notes>(BOB, 'select press.my_notifications() x')).items).toEqual([]);
    for (const who of [OLIVE, BOB]) {
      await expect(q(who, 'select press.round_social($1)', [R1])).rejects.toThrow('not available');
      await expect(q(who, `select press.react($1, 'nice', true)`, [R1])).rejects.toThrow('not available');
      await expect(q(who, 'select press.add_comment($1, $2, $3)', [C2, R1, 'Bob made a 3 on 1'])).rejects.toThrow('not available');
    }
    // Finishing while sealed records nothing for the club.
    await finish(BOB, R1);
    expect((await rows<{ kind: string }>(db, 'select kind from press.feed_events order by id')).map((e) => e.kind)).toEqual(['round_started']);

    // Revealed: it comes back. The match result is shown only to the two golfers in it.
    await service('update press.round_seals set active = false, lifted_at = now() where round_id = $1', [R1]);
    await service(`update press.challenges set status = 'decided' where id = $1`, [CH]);
    expect((await one<Events>(OLIVE, 'select press.club_events() x')).map((e) => e.kind)).toEqual(['round_finished', 'round_started']);
    expect((await one<Events>(CARA, 'select press.club_events() x')).map((e) => [e.kind, e.challengeId])).toEqual([['challenge_decided', CH], ['round_finished', null], ['round_started', null]]);
    expect((await one<Events>(BOB, 'select press.club_events() x')).map((e) => e.kind)).toEqual(['challenge_decided', 'round_finished', 'round_started']);
    expect((await one<Notes>(OLIVE, 'select press.my_notifications() x')).items.map((i) => i.kind)).toEqual(['followed_finished', 'followed_started']);
    expect((await one<Social>(OLIVE, 'select press.round_social($1) x', [R1])).comments).toHaveLength(1);
  });
});
