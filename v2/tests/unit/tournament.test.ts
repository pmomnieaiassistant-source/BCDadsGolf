// Tournaments: match-play margins, the team score with halves and clinching, the checks, and who may enter or correct
// a result. Made-up golfers only.
import { describe, expect, it } from 'vitest';
import { canRecord, correct, create, margins, pts, record, score, TournamentError, update, validate, type Session, type Tournament } from '../../src/domain/competition/tournament';

const RED = ['ann', 'bob', 'cal', 'dee'];
const BLUE = ['eve', 'fay', 'gus', 'hal'];
const at = '2027-06-05T12:00:00Z';
const sessions = (): Session[] => [
  { id: 's1', name: 'Saturday four-ball', date: '2027-06-05', format: 'fourball', holes: 'all', points: 1, matches: [
    { id: 'm1', sides: [['ann', 'bob'], ['eve', 'fay']], result: null },
    { id: 'm2', sides: [['cal', 'dee'], ['gus', 'hal']], result: null },
  ] },
  { id: 's2', name: 'Sunday singles', date: '2027-06-06', format: 'singles', holes: 'front', points: 1, matches: [
    { id: 'm3', sides: [['ann'], ['eve']], result: null },
    { id: 'm4', sides: [['bob'], ['fay']], result: null },
    { id: 'm5', sides: [['cal'], ['gus']], result: null },
    { id: 'm6', sides: [['dee'], ['hal']], result: null },
  ] },
];
const plan = () => ({ name: ' Club Cup ', startDate: '2027-06-05', endDate: '2027-06-06', teams: [{ name: 'Red', captain: 'ann', players: RED }, { name: 'Blue', captain: 'eve', players: BLUE }] as Tournament['teams'], sessions: sessions() });
const make = () => create({ id: 't1', requestId: 'r0', organizer: 'org', at, ...plan() });
let n = 0;
const rec = (t: Tournament, matchId: string, winner: 0 | 1 | null, label = winner === null ? 'Halved' : '2 & 1', by = 'org') => record(t, by, { requestId: `r${++n}`, matchId, winner, label, at });
const err = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof TournamentError ? `${e.code}: ${e.message}` : String(e); } return 'no error'; };

describe('match-play margins', () => {
  it('lists every result golfers can say over 18 holes, smallest first', () => {
    expect(margins(18)).toEqual(['1 up', '2 up', '2 & 1', '3 & 2', '3 & 1', '4 & 3', '4 & 2', '5 & 4', '5 & 3', '6 & 5', '6 & 4', '7 & 6', '7 & 5', '8 & 7', '8 & 6', '9 & 8', '9 & 7', '10 & 8']);
    // 10 & 8 means winning the first ten holes. 3 & 3 is not over (dormie); 4 & 1 cannot happen: it ended at 3 & 2 or
    // earlier; 11 & 7 cannot happen: 10 & 8 came first.
    for (const no of ['3 & 3', '4 & 1', '11 & 7', '17 & 1', '1 & 0', '3 up']) expect(margins(18)).not.toContain(no);
  });
  it('a nine tops out at 5 & 4', () => {
    expect(margins(9)).toEqual(['1 up', '2 up', '2 & 1', '3 & 2', '3 & 1', '4 & 3', '4 & 2', '5 & 4', '5 & 3']);
    // 6 & 3 cannot happen: five up with four to play had already ended it.
  });
});

describe('the team score', () => {
  it('counts whole and half points, and who has clinched it', () => {
    let t = make();
    expect(score(t)).toMatchObject({ units: [0, 0], total: 12, left: 12, winner: null, tied: false, toWin: 7 }); // 6 points on offer (12 units): 3½ wins
    t = rec(t, 'm1', 0, '3 & 2');
    t = rec(t, 'm2', null);
    expect(score(t)).toMatchObject({ units: [3, 1], left: 8, winner: null });
    expect(pts(3)).toBe('1½'); expect(pts(1)).toBe('½'); expect(pts(0)).toBe('0'); expect(pts(8)).toBe('4');
    t = rec(t, 'm3', 0, '4 & 3');
    t = rec(t, 'm4', 0, '1 up');
    expect(score(t)).toMatchObject({ units: [7, 1], winner: 0 }); // 3½ of 6: Blue can reach 2½ at most
  });
  it('a 3-3 finish is a tie, and a team on exactly half has not won', () => {
    let t = make();
    for (const [m, w] of [['m1', 0], ['m2', 1], ['m3', 0], ['m4', 1], ['m5', 0]] as const) t = rec(t, m, w);
    expect(score(t)).toMatchObject({ units: [6, 4], winner: null, tied: false }); // 3 of 6 is not enough
    t = rec(t, 'm6', 1);
    expect(score(t)).toMatchObject({ units: [6, 6], left: 0, winner: null, tied: true });
  });
  it('a session worth 2 points a match counts double', () => {
    const p = plan(); p.sessions[0]!.points = 2;
    let t = create({ id: 't2', requestId: 'x', organizer: 'org', at, ...p });
    t = rec(t, 'm1', 1);
    expect(score(t)).toMatchObject({ units: [0, 4], total: 16, toWin: 9 }); // 8 points: 4½ wins
  });
});

describe('the headline', () => {
  it('says what it takes, then who has won', async () => {
    const { scoreLine } = await import('../../src/screens/Tournaments');
    const three = { teams: [{ name: 'Red', captain: null, players: [] }, { name: 'Blue', captain: null, players: [] }] as Tournament['teams'], sessions: [{ ...sessions()[1]!, matches: sessions()[1]!.matches.slice(0, 3) }] };
    expect(scoreLine(three)).toBe('2 points wins it. 3 points still to play.');
    three.sessions[0]!.matches[0]!.result = { winner: 1, label: '1 up', by: 'x', at };
    three.sessions[0]!.matches[1]!.result = { winner: null, label: 'Halved', by: 'x', at };
    expect(scoreLine(three)).toBe('2 points wins it. 1 point still to play.');
    three.sessions[0]!.matches[2]!.result = { winner: 1, label: '2 & 1', by: 'x', at };
    expect(scoreLine(three)).toBe('Blue win.');
    expect(scoreLine(make())).toBe('3½ points wins it. 6 points still to play.');
  });
});

describe('the plan', () => {
  it('refuses what cannot be played, in plain words', () => {
    const p = plan();
    expect(validate(p)).toEqual([]);
    expect(validate({ ...p, name: '' })).toContain('Give the tournament a name (up to 60 letters).');
    expect(validate({ ...p, endDate: '2027-06-01' })).toContain('The last day cannot be before the first.');
    expect(validate({ ...p, endDate: '2027-08-01' })[0]).toMatch(/at most a month/);
    expect(validate({ ...p, teams: [p.teams[0], { ...p.teams[1], players: [...BLUE, 'ann'] }] })).toContain('A golfer cannot be on both teams.');
    expect(validate({ ...p, teams: [{ ...p.teams[0], captain: 'eve' }, p.teams[1]] })).toContain('Team 1’s captain must be on the team.');
    const bad = sessions();
    bad[0]!.matches[0]!.sides = [['ann'], ['eve', 'fay']];
    bad[1]!.matches[1]!.sides = [['ann'], ['fay']];
    bad[1]!.date = '2027-06-09';
    const msgs = validate({ ...p, sessions: bad });
    expect(msgs).toContain('Saturday four-ball: each side of a Four-ball match has 2 golfers.');
    expect(msgs).toContain('Sunday singles: a golfer is in two matches.');
    expect(msgs).toContain('Sunday singles: pick a day within the tournament.');
    const swapped = sessions(); swapped[1]!.matches[0]!.sides = [['eve'], ['ann']];
    expect(validate({ ...p, sessions: swapped })).toContain('Sunday singles: each side plays for its own team.');
  });
  it('a new tournament starts with no results, whatever was sent', () => {
    const p = plan(); p.sessions[0]!.matches[0]!.result = { winner: 0, label: '5 & 4', by: 'x', at };
    const t = create({ id: 't3', requestId: 'y', organizer: 'org', at, ...p });
    expect(t.name).toBe('Club Cup');
    expect(score(t).left).toBe(score(t).total);
  });
  it('the organiser can change pairings, but a match with a result keeps its golfers and result', () => {
    let t = rec(make(), 'm3', 0, '2 up');
    const p = plan();
    p.sessions[1]!.matches[1]!.sides = [['bob'], ['gus']];
    p.sessions[1]!.matches[2]!.sides = [['cal'], ['fay']];
    t = update(t, 'org', { requestId: 'u1', at, ...p });
    expect(t.sessions[1]!.matches[0]!.result?.label).toBe('2 up');
    expect(t.sessions[1]!.matches[1]!.sides).toEqual([['bob'], ['gus']]);
    expect(update(t, 'org', { requestId: 'u1', at, ...plan() })).toBe(t); // sent twice: no change
    const moved = plan(); moved.sessions[1]!.matches[0]!.sides = [['ann'], ['fay']]; moved.sessions[1]!.matches[1]!.sides = [['bob'], ['eve']];
    expect(err(() => update(t, 'org', { requestId: 'u2', at, ...moved }))).toMatch(/^state: A match with a result keeps its golfers/);
    const gone = plan(); gone.sessions[1]!.matches.shift();
    expect(err(() => update(t, 'org', { requestId: 'u3', at, ...gone }))).toBe('state: A match with a result cannot be removed.');
    expect(err(() => update(t, 'ann', { requestId: 'u4', at, ...plan() }))).toBe('forbidden: Only the organiser can change the plan.');
  });
});

describe('results', () => {
  it('the golfers in the match, either captain or the organiser can enter it, once', () => {
    const t = make();
    const m4 = t.sessions[1]!.matches[1]!;
    expect(['bob', 'fay', 'ann', 'eve', 'org'].map((w) => canRecord(t, m4, w))).toEqual([true, true, true, true, true]);
    expect(['cal', 'gus', 'stranger'].map((w) => canRecord(t, m4, w))).toEqual([false, false, false]);
    expect(err(() => rec(t, 'm4', 0, '2 up', 'cal'))).toMatch(/^forbidden:/);
    const done = rec(t, 'm4', 1, '3 & 2', 'fay');
    expect(done.sessions[1]!.matches[1]!.result).toMatchObject({ winner: 1, label: '3 & 2', by: 'fay' });
    expect(err(() => rec(done, 'm4', 0, '2 up', 'bob'))).toBe('state: This match already has a result. The organiser can correct it.');
    const once = record(t, 'fay', { requestId: 'same', matchId: 'm4', winner: 1, label: '3 & 2', at });
    expect(record(once, 'fay', { requestId: 'same', matchId: 'm4', winner: 1, label: '3 & 2', at })).toBe(once); // the same send twice
  });
  it('only real match-play scores for the holes played', () => {
    const t = make();
    expect(err(() => rec(t, 'm3', 0, '6 & 3'))).toBe('invalid: Pick the score, for example 3 & 2.'); // a nine: 5 & 4 at most
    expect(err(() => rec(t, 'm1', null, '2 up'))).toBe('invalid: A halved match has no margin.');
    expect(err(() => rec(t, 'nope', 0))).toBe('invalid: No such match.');
    expect(rec(t, 'm1', 0, '6 & 4').sessions[0]!.matches[0]!.result?.label).toBe('6 & 4'); // fine over 18
  });
  it('only the organiser corrects, with a reason, and the old result stays in the history', () => {
    let t = rec(make(), 'm1', 0, '3 & 2', 'ann');
    const c = (by: string, result: { winner: 0 | 1 | null; label: string } | null, reason = 'card checked') => correct(t, by, { requestId: `c${++n}`, matchId: 'm1', result, reason, at });
    expect(err(() => c('ann', null))).toBe('forbidden: Only the organiser can correct a result.');
    expect(err(() => c('org', null, '  '))).toBe('invalid: Say why, for the record.');
    t = c('org', { winner: 1, label: '1 up' }, 'wrong team entered');
    expect(t.sessions[0]!.matches[0]!.result).toMatchObject({ winner: 1, label: '1 up', by: 'org' });
    expect(t.history.at(-1)?.what).toBe('Saturday four-ball: result corrected (was Red 3 & 2): wrong team entered');
    t = c('org', null, 'not played yet');
    expect(t.sessions[0]!.matches[0]!.result).toBeNull();
    expect(t.history.at(-1)?.what).toMatch(/was Blue 1 up/);
    expect(err(() => c('org', null))).toBe('state: This match has no result to clear.');
  });
});

// ------------------------------------------------------------------ scored from the golfers' round (Phase 2)
import { link, resultFromRound } from '../../src/domain/competition/tournament';
import { checkRound, matchFromRound, type LinkedRound } from '../../src/domain/competition/tournamentRounds';
import { harborHoles } from '../../src/domain/fixtures/courses';

describe('a match scored from the golfers’ round', () => {
  // A four-ball round with Ann, Bob (Red) and Eve, Fay (Blue) on Harbor Links (SI 7 3 15 11 1 9 17 5 13 | 8 18 2 12 6 4 16 10 14).
  const round = (gross: (pid: string, par: number, i: number) => number | null, over: Partial<LinkedRound> = {}): LinkedRound => ({
    id: 'R', scope: 'all', status: 'in_progress', holes: harborHoles, sealed: false, pickups: [],
    players: [['pa', 'ann', 8], ['pb', 'bob', 16], ['pe', 'eve', 10], ['pf', 'fay', 12]].map(([pid, memberId, ch]) => ({ pid: pid as string, memberId: memberId as string, name: String(memberId), courseHandicap: ch as number })),
    gross: Object.fromEntries(['pa', 'pb', 'pe', 'pf'].map((p) => [p, Object.fromEntries(harborHoles.map((h, i) => [h.id, gross(p, h.par, i)]))])),
    ...over,
  });
  const s1 = () => sessions()[0]!;
  it('four-ball at 90%: everyone pars, strokes from the lowest decide it', () => {
    // course handicaps 8, 16, 10, 12 -> 90%: 7 (7.2), 14 (14.4), 9, 11 (10.8); from the lowest: Ann 0, Bob 7, Eve 2, Fay 4.
    // Red's best net beats Blue's on SI 5-7 (Bob has a stroke, Eve and Fay do not): holes 1 (SI 7), 8 (SI 5), 14 (SI 6).
    // SI 1-4: each pair has a stroke on its better ball, halved. So Red are 3 up after 14 with 4 left; hole 15 (SI 4)
    // halved leaves them dormie 3; hole 16 halved: 3 up with 2 to play, so Red win 3 & 2.
    const x = matchFromRound(s1(), s1().matches[0]!, round((_p, par) => par), ['Red', 'Blue']);
    expect(x).toEqual({ state: 'final', headline: 'Red 3 & 2', outcome: { winner: 0, label: '3 & 2' } });
    // part way: after 8 holes Red are 2 up (holes 1 and 8)
    const live = matchFromRound(s1(), s1().matches[0]!, round((_p, par, i) => (i < 8 ? par : null)), ['Red', 'Blue']);
    expect(live).toEqual({ state: 'live', headline: 'Red 2 up through 8' });
  });
  it('sealed rounds show nothing; unrated tees, the wrong holes or golfers are refused; one-ball formats are by hand', () => {
    expect(matchFromRound(s1(), s1().matches[0]!, round((_p, par) => par, { sealed: true }), ['Red', 'Blue']).state).toBe('sealed');
    const unrated = round((_p, par) => par); unrated.players[0]!.courseHandicap = null;
    expect(err(() => checkRound(s1(), s1().matches[0]!, unrated))).toContain('no rating');
    expect(err(() => checkRound({ ...s1(), allowancePct: 0 }, s1().matches[0]!, unrated))).toBe('no error'); // gross match: fine
    expect(err(() => checkRound(s1(), s1().matches[1]!, round((_p, par) => par)))).toContain('Everyone in the match');
    expect(err(() => checkRound(sessions()[1]!, sessions()[1]!.matches[0]!, round((_p, par) => par)))).toContain('front nine');
    expect(err(() => checkRound({ ...s1(), format: 'foursomes' }, s1().matches[0]!, round((_p, par) => par)))).toContain('entered by hand');
  });
  it('linking: who may, which formats, the link survives an unrelated plan change, the result is recorded once', () => {
    let t = make();
    expect(err(() => link(t, 'gus', { requestId: 'l0', matchId: 'm1', roundId: 'R', at }))).toMatch(/^forbidden/);
    t = link(t, 'bob', { requestId: 'l1', matchId: 'm1', roundId: 'R', at });
    expect(t.sessions[0]!.matches[0]!.roundId).toBe('R');
    // the organiser renames the tournament: the link stays; changing the pairing drops it
    const p = { ...plan(), name: 'Club Cup 2027' };
    expect(update(t, 'org', { requestId: 'u1', at, ...p }).sessions[0]!.matches[0]!.roundId).toBe('R');
    const p2 = plan(); p2.sessions[0]!.matches[0]!.sides = [['ann', 'cal'], ['eve', 'fay']]; p2.sessions[0]!.matches[1]!.sides = [['bob', 'dee'], ['gus', 'hal']];
    expect(update(t, 'org', { requestId: 'u2', at, ...p2 }).sessions[0]!.matches[0]!.roundId).toBeNull();
    const done = resultFromRound(t, 'm1', { winner: 0, label: '3 & 2' }, at);
    expect(done.sessions[0]!.matches[0]!.result).toMatchObject({ winner: 0, label: '3 & 2', by: 'round' });
    expect(resultFromRound(done, 'm1', { winner: 1, label: '1 up' }, at)).toBe(done);
    expect(err(() => resultFromRound(t, 'm1', { winner: 0, label: '5 up' }, at))).toMatch(/^invalid/);
    expect(err(() => link(done, 'bob', { requestId: 'l2', matchId: 'm1', roundId: null, at }))).toContain('already has a result');
    expect(validate({ ...plan(), sessions: [{ ...s1(), allowancePct: 120 }] })).toContain('Saturday four-ball: handicap allowance is 0 to 100%.');
  });
});

// ------------------------------------------------------------------ guests on teams
import { isGuestId, golferName } from '../../src/domain/competition/tournament';

describe('guests on a team', () => {
  const G1 = 'guest-sam00001', G2 = 'guest-kit00002';
  const guestPlan = () => {
    const p = plan();
    p.teams = [{ name: 'Red', captain: 'ann', players: [...RED, G1] }, { name: 'Blue', captain: 'eve', players: [...BLUE, G2] }];
    p.sessions = [{ id: 's9', name: 'Singles', date: '2027-06-05', format: 'singles', holes: 'all', points: 1, matches: [{ id: 'g1', sides: [[G1], [G2]], result: null }, { id: 'g2', sides: [['ann'], ['eve']], result: null }] }];
    return { ...p, guests: [{ id: G1, name: ' Sam Guest ' }, { id: G2, name: 'Kit Guest' }] };
  };
  it('a guest has a name, plays for one team, and is never a captain', () => {
    expect(isGuestId(G1)).toBe(true);
    for (const bad of ['guest-', 'guest-ABC00001', 'ann', '00000000-0000-4000-8000-000000000001']) expect(isGuestId(bad)).toBe(false);
    const t = create({ id: 't9', requestId: 'g0', organizer: 'org', at, ...guestPlan() });
    expect(t.guests).toEqual([{ id: G1, name: 'Sam Guest' }, { id: G2, name: 'Kit Guest' }]);
    expect(golferName(t, G1, () => 'member')).toBe('Sam Guest');
    expect(golferName(t, 'ann', (id) => id.toUpperCase())).toBe('ANN');
    const off = guestPlan(); off.teams[0].players = RED;
    expect(validate(off)).toContain('Sam Guest is not on a team.');
    const missing = guestPlan(); missing.guests = [missing.guests[1]!];
    expect(validate(missing)).toContain('A guest on a team is missing.');
    const cap = guestPlan(); cap.teams[0].captain = G1;
    expect(validate(cap)).toContain('A captain must be a member of the club.');
    const noName = guestPlan(); noName.guests[0]!.name = '  ';
    expect(validate(noName)).toContain('Give each guest a name (up to 40 letters).');
    // a guest cannot enter a result (only members can use the app's tournament screens)
    expect(canRecord(t, t.sessions[0]!.matches[0]!, 'ann')).toBe(true); // captain
  });
  it('linking a round: each guest is given their place in it; the match is worked out with them', () => {
    let t = create({ id: 't9', requestId: 'g0', organizer: 'org', at, ...guestPlan() });
    expect(err(() => link(t, 'org', { requestId: 'k1', matchId: 'g1', roundId: 'R', at }))).toContain('which golfer in the round');
    expect(err(() => link(t, 'org', { requestId: 'k2', matchId: 'g1', roundId: 'R', guestPids: { [G1]: 'p2', [G2]: 'p2' }, at }))).toContain('cannot be the same');
    t = link(t, 'org', { requestId: 'k3', matchId: 'g1', roundId: 'R', guestPids: { [G1]: 'p2', [G2]: 'p3', other: 'p9' }, at });
    const m = t.sessions[0]!.matches[0]!;
    expect(m.guestPids).toEqual({ [G1]: 'p2', [G2]: 'p3' }); // nothing else kept
    // A round with a member and two guests (no member ids): Sam is p2, Kit is p3. Gross, everyone pars but Sam
    // birdies hole 1 and Kit bogeys hole 2 (equal handicaps, so no strokes between them): Sam 2 up after 2, then
    // every hole halved: dormie after 16, and halving 17 leaves 2 up with 1 to play, so Red win 2 & 1.
    const r: LinkedRound = { id: 'R', scope: 'all', status: 'in_progress', holes: harborHoles, sealed: false, pickups: [],
      players: [{ pid: 'p1', memberId: 'ann', name: 'Ann', courseHandicap: 8 }, { pid: 'p2', memberId: null, name: 'Sam', courseHandicap: 5 }, { pid: 'p3', memberId: null, name: 'Kit', courseHandicap: 5 }],
      gross: Object.fromEntries(['p1', 'p2', 'p3'].map((p) => [p, Object.fromEntries(harborHoles.map((h, i) => [h.id, h.par + (p === 'p2' && i === 0 ? -1 : p === 'p3' && i === 1 ? 1 : 0)]))])) };
    const s = t.sessions[0]!;
    expect(matchFromRound(s, m, r, ['Red', 'Blue'])).toEqual({ state: 'final', headline: 'Red 2 & 1', outcome: { winner: 0, label: '2 & 1' } });
    // A place that is a member, not a guest, is refused.
    expect(err(() => checkRound(s, { ...m, guestPids: { [G1]: 'p1', [G2]: 'p3' } }, r))).toContain('which golfer in that round');
    // Changing the pairing drops the round and the places; unlinking clears them.
    expect(link(t, 'org', { requestId: 'k4', matchId: 'g1', roundId: null, at }).sessions[0]!.matches[0]!.guestPids).toBeNull();
  });
  it('the plan keeps guests from one change to the next; removing them all leaves none', () => {
    const t = create({ id: 't9', requestId: 'g0', organizer: 'org', at, ...guestPlan() });
    const renamed = guestPlan(); renamed.guests[1]!.name = 'Kit Divot';
    expect(update(t, 'org', { requestId: 'u9', at, ...renamed }).guests![1]).toEqual({ id: G2, name: 'Kit Divot' });
    const none = { ...plan(), guests: [] };
    expect(update(t, 'org', { requestId: 'u10', at, ...none }).guests).toBeUndefined();
  });
});
