// Championships: dates, the schedule, results recorded once, standings, seeds and the playoffs. Made-up golfers only.
import { describe, expect, it } from 'vitest';
import * as C from '../../src/domain/competition/challenge';
import { BYE } from '../../src/domain/competition/schedule';
import { adjudicate, checkSeeds, createSeason, currentWeek, planSeason, recordFixture, seasonStandings, startPlayoffs, tiesAtTheLine, validateSeason, weekWindow, zonedInstant, type Season, type SeasonConfig } from '../../src/domain/competition/season';

const cfg = (o: Partial<SeasonConfig> = {}): SeasonConfig => ({ startDate: '2027-05-03', weeks: 10, weekDays: 7, holes: 'front', course: { kind: 'any' }, allowancePct: 100, points: { win: 2, tie: 1, loss: 0 }, playoffSize: 4, bestOf: 1, timeZone: 'America/New_York', ...o });
const P4 = ['ann', 'bob', 'cal', 'dee'];
let n = 0;
const ids = { fixture: () => `f${++n}0000000`, challenge: () => `c${++n}` };
const make = (players = P4, o: Partial<SeasonConfig> = {}) => createSeason({ id: 's1', requestId: 'req1', name: ' Summer Cup ', organizer: 'org', players, config: cfg(o), at: '2027-04-20T12:00:00Z', challengeId: ids.challenge });
const win = (s: Season, id: string, w: string | null) => recordFixture(s, id, { winner: w, label: w ? '2 & 1' : 'Halved', at: '2027-05-05T12:00:00Z' }, ids).season;

describe('dates in the season’s time zone', () => {
  it('a week runs from the start of its first day to the end of its last, through a clock change', () => {
    expect(zonedInstant('2027-01-10', [0, 0, 0], 'America/New_York')).toBe('2027-01-10T05:00:00.000Z'); // EST, UTC-5
    expect(zonedInstant('2027-07-10', [23, 59, 59], 'America/New_York')).toBe('2027-07-11T03:59:59.000Z'); // EDT, UTC-4
    // 2027-03-14 is the spring-forward day in New York.
    expect(weekWindow({ startDate: '2027-03-08', weekDays: 7, timeZone: 'America/New_York' }, 1)).toEqual({ first: '2027-03-08', last: '2027-03-14', opens: '2027-03-08T05:00:00.000Z', closes: '2027-03-15T03:59:59.000Z' });
    expect(weekWindow({ startDate: '2027-03-08', weekDays: 14, timeZone: 'Europe/London' }, 2)).toMatchObject({ first: '2027-03-22', last: '2027-04-04', closes: '2027-04-04T22:59:59.000Z' });
  });
  it('the current week follows the season’s calendar, not the phone’s', () => {
    const s = make();
    expect(currentWeek(s, '2027-05-03T03:59:00Z')).toBe(0); // still Sunday night in New York
    expect(currentWeek(s, '2027-05-03T04:00:00Z')).toBe(1);
    expect(currentWeek(s, '2027-05-17T12:00:00Z')).toBe(3);
    expect(currentWeek(s, '2027-09-01T12:00:00Z')).toBe(11);
  });
});

describe('planning a season', () => {
  it('refuses what it cannot run, in plain words', () => {
    expect(validateSeason('', P4, cfg())).toContain('Give the championship a name (up to 60 letters).');
    expect(validateSeason('Cup', ['ann'], cfg())).toContain('Pick 2 to 16 golfers.');
    expect(validateSeason('Cup', ['ann', 'ann'], cfg({ playoffSize: 0 }))).toContain('Each golfer can be in once.');
    expect(validateSeason('Cup', P4, cfg({ playoffSize: 8 }))).toContain('There are not 8 golfers for the playoffs.');
    expect(validateSeason('Cup', P4, cfg({ points: { win: 1, tie: 1, loss: 0 } }))[0]).toMatch(/more for a win/);
    expect(validateSeason('Cup', P4, cfg({ startDate: '2027-02-30' }))).toContain('Pick a start date.');
    expect(validateSeason('Cup', P4, cfg({ timeZone: 'Mars/Base' }))).toContain('Unknown time zone.');
    expect(validateSeason('Cup', P4, cfg())).toEqual([]);
  });
  it('four golfers over ten weeks: two matches a week, everyone plays every week, nobody meets anyone more than once extra', () => {
    const f = planSeason(P4, cfg());
    expect(f).toHaveLength(20);
    expect(f.every((x) => x.b !== BYE)).toBe(true);
    for (const p of P4) expect(f.filter((x) => x.a === p || x.b === p)).toHaveLength(10);
    const meet = (x: string, y: string) => f.filter((z) => (z.a === x && z.b === y) || (z.a === y && z.b === x)).length;
    for (const x of P4) for (const y of P4) if (x < y) expect([3, 4]).toContain(meet(x, y));
    expect(f[0]).toMatchObject({ id: 'R1-1', stage: 'regular', week: 1, opens: '2027-05-03T04:00:00.000Z', closes: '2027-05-10T03:59:59.000Z' });
  });
  it('an odd number gives each golfer weeks off, which are not wins', () => {
    const s = make(['ann', 'bob', 'cal', 'dee', 'eve'], { weeks: 5 });
    expect(s.fixtures.filter((x) => x.b === BYE)).toHaveLength(5);
    expect(s.fixtures.filter((x) => x.b === BYE).every((x) => x.challengeId === null)).toBe(true);
    expect(seasonStandings(s).every((r) => r.played === 0 && r.points === 0)).toBe(true);
  });
  it('each fixture is a challenge already accepted on the season’s terms', () => {
    const c = C.scheduled({ id: 'c1', proposer: 'ann', opponent: 'bob', organizer: 'org', at: '2027-04-20T12:00:00Z', season: { id: 's1', fixtureId: 'R1-1', name: 'Summer Cup', label: 'Week 1' }, terms: { holes: 'front', course: { kind: 'any' }, teePolicy: 'own', allowancePct: 100, timing: 'async', firstPoster: 'proposer', tie: 'halved', spectators: 'scores', reuseRound: false, deadline: '2027-05-10T03:59:59.000Z' } });
    expect(C.agreed(c)).toMatchObject({ holes: 'front', author: 'org' });
    expect(c.status).toBe('accepted');
    expect(C.closeForSeason(c, { requestId: 'x', at: '2027-05-11T00:00:00Z', by: 'org', reason: 'Not played' })).toMatchObject({ status: 'cancelled', reason: 'Not played' });
  });
});

describe('results and standings', () => {
  it('a result counts once; a halve is a halve; forfeits count and voids do not', () => {
    let s = make();
    const [f1, f2] = s.fixtures.filter((x) => x.week === 1);
    s = win(s, f1!.id, f1!.a);
    const again = recordFixture(s, f1!.id, { winner: f1!.b, label: 'oops', at: '2027-05-06T00:00:00Z' }, ids).season;
    expect(again).toBe(s);
    s = win(s, f2!.id, null);
    const after1 = Object.fromEntries(seasonStandings(s).map((r) => [r.player, r]));
    expect(after1[f1!.a]).toMatchObject({ played: 1, w: 1, points: 2 });
    expect(after1[f1!.b]).toMatchObject({ played: 1, l: 1, points: 0 });
    expect(after1[f2!.a]).toMatchObject({ played: 1, t: 1, points: 1 });
    const w2 = s.fixtures.filter((x) => x.week === 2);
    s = adjudicate(s, 'org', { requestId: 'adj1', fixtureId: w2[0]!.id, outcome: 'B', reason: 'Could not play by the deadline', at: '2027-05-18T00:00:00Z' }, ids).season;
    s = adjudicate(s, 'org', { requestId: 'adj2', fixtureId: w2[1]!.id, outcome: 'void', reason: 'Rained out all week', at: '2027-05-18T00:00:00Z' }, ids).season;
    const after2 = Object.fromEntries(seasonStandings(s).map((r) => [r.player, r]));
    expect(after2[w2[0]!.b]!.played).toBe(2); // the forfeit counts as played and won
    expect(after2[w2[0]!.b]!.points - after1[w2[0]!.b]!.points).toBe(2);
    expect(after2[w2[1]!.a]!.played).toBe(after1[w2[1]!.a]!.played); // the void does not
    expect(s.history.map((h) => h.what)).toContain(`${w2[1]!.id} void: Rained out all week`);
    expect(() => adjudicate(s, 'ann', { requestId: 'x', fixtureId: s.fixtures[5]!.id, outcome: 'A', reason: 'r', at: '2027-05-18T00:00:00Z' }, ids)).toThrow('Only the organiser');
    expect(() => adjudicate(s, 'org', { requestId: 'y', fixtureId: f1!.id, outcome: 'A', reason: 'r', at: '2027-05-18T00:00:00Z' }, ids)).toThrow('already has a result');
    expect(() => adjudicate(s, 'org', { requestId: 'z', fixtureId: s.fixtures[6]!.id, outcome: 'A', reason: '  ', at: '2027-05-18T00:00:00Z' }, ids)).toThrow('Say why');
  });
});

/** Plays the regular season so the order is ann, bob, cal, dee (by wins), with no ties. */
function ordered(o: Partial<SeasonConfig> = {}) {
  let s = make(P4, { weeks: 3, ...o });
  const rank = { ann: 0, bob: 1, cal: 2, dee: 3 } as Record<string, number>;
  for (const f of s.fixtures) s = win(s, f.id, rank[f.a]! < rank[f.b]! ? f.a : f.b);
  return s;
}

describe('the playoffs', () => {
  it('seeds follow the standings; only golfers level on everything may swap', () => {
    const s = ordered();
    expect(checkSeeds(s, ['ann', 'bob', 'cal', 'dee'])).toEqual([]);
    expect(checkSeeds(s, ['bob', 'ann', 'cal', 'dee'])[0]).toMatch(/follow the standings/);
    expect(checkSeeds(s, ['ann', 'bob', 'cal'])[0]).toMatch(/top 4/);
    const level = make(P4, { weeks: 3, playoffSize: 2 });
    expect(tiesAtTheLine(level)).toEqual(P4); // nobody has played: all level
    expect(checkSeeds(level, ['dee', 'cal'])).toEqual([]);
  });

  it('1 v 4 and 2 v 3, a halved game is replayed, winners meet in the final, and the champion is decided once', () => {
    let { season: s, created } = startPlayoffs(ordered(), 'org', { requestId: 'po', seeds: ['ann', 'bob', 'cal', 'dee'], at: '2027-05-24T15:00:00Z', days: 7 }, ids);
    expect(s.status).toBe('playoffs');
    expect(created.map((f) => [f.a, f.b, f.game])).toEqual([['ann', 'dee', 1], ['bob', 'cal', 1]]);
    expect(created[0]!.closes).toBe('2027-05-31T03:59:59.000Z'); // a week from the day they start, end of day in New York
    const [semi1, semi2] = created;
    s = win(s, semi1!.id, null); // halved: replay
    const replay = s.fixtures.filter((f) => f.bracketMatch === semi1!.bracketMatch);
    expect(replay.map((f) => [f.a, f.b, f.game])).toEqual([['ann', 'dee', 1], ['dee', 'ann', 2]]); // who posts first alternates
    s = win(s, replay[1]!.id, 'dee');
    expect(s.fixtures.filter((f) => f.bracketMatch === 'R2M1')).toHaveLength(0); // the other semi is not decided yet
    s = win(s, semi2!.id, 'bob');
    const final = s.fixtures.filter((f) => f.bracketMatch === 'R2M1');
    expect(final.map((f) => [f.a, f.b])).toEqual([['dee', 'bob']]);
    s = win(s, final[0]!.id, 'bob');
    expect([s.status, s.champion]).toEqual(['finished', 'bob']);
    expect(win(s, final[0]!.id, 'dee')).toBe(s);
  });

  it('best of three: the first to two wins goes through', () => {
    let { season: s } = startPlayoffs(ordered({ playoffSize: 2, bestOf: 3 }), 'org', { requestId: 'po', seeds: ['ann', 'bob'], at: '2027-05-24T15:00:00Z', days: 7 }, ids);
    const open = () => s.fixtures.filter((f) => f.stage === 'playoff' && !f.result);
    s = win(s, open()[0]!.id, 'bob');
    s = win(s, open()[0]!.id, 'ann');
    expect(s.status).toBe('playoffs');
    s = win(s, open()[0]!.id, 'ann');
    expect([s.status, s.champion, open()]).toEqual(['finished', 'ann', []]);
  });

  it('only the organiser starts the playoffs, once', () => {
    const s = ordered();
    expect(() => startPlayoffs(s, 'ann', { requestId: 'x', seeds: ['ann', 'bob', 'cal', 'dee'], at: '2027-05-24T15:00:00Z', days: 7 }, ids)).toThrow('Only the organiser');
    const started = startPlayoffs(s, 'org', { requestId: 'x', seeds: ['ann', 'bob', 'cal', 'dee'], at: '2027-05-24T15:00:00Z', days: 7 }, ids).season;
    expect(startPlayoffs(started, 'org', { requestId: 'x', seeds: [], at: '', days: 7 }, ids).season).toBe(started);
    expect(() => startPlayoffs(started, 'org', { requestId: 'y', seeds: ['ann', 'bob', 'cal', 'dee'], at: '2027-05-24T15:00:00Z', days: 7 }, ids)).toThrow('already started');
  });
});
