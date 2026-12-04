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
