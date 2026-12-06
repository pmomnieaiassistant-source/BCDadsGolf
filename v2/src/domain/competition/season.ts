// Championships (spec §13): a season of weekly head-to-head matches, standings, then an optional knockout.
// Pure and deterministic. Each fixture is played as an ordinary accepted challenge between its two golfers, so the
// match itself (declaring a round, the sealed card, the chase, different courses) uses the rules in challenge.ts and
// sealed.ts. This module only plans the season, records results once, and moves the playoffs on.
// No stakes here: money between members lives in the ledger (src/domain/ledger).
import { BYE, bracket as makeBracket, recordGame, champion, roundRobin, standings, type BracketMatch, type FinalResult, type Outcome, type PointsRule, type Row } from './schedule';

export interface SeasonConfig {
  startDate: string; // YYYY-MM-DD, first day of week 1, in the season's time zone
  weeks: number; // regular-season weeks
  weekDays: 7 | 14; // how long each week's window is
  holes: 'all' | 'front'; // 18 holes, or nine (play the front nine of a round)
  course: { kind: 'any' } | { kind: 'same'; layoutId: string };
  allowancePct: number; // handicap allowance, 0..100 (0 = gross)
  points: PointsRule;
  playoffSize: 0 | 2 | 4 | 8; // top K into a knockout; 0 = no playoffs
  bestOf: 1 | 3; // games per playoff match
  timeZone: string; // IANA, e.g. America/New_York
}

export type FixtureResult =
  | { outcome: Outcome; label: string; how: 'played'; at: string }
  | { outcome: 'A' | 'B'; label: string; how: 'forfeit'; reason: string; at: string; by: string }
  | { outcome: 'void'; label: string; how: 'void'; reason: string; at: string; by: string };

export interface SeasonFixture {
  id: string;
  stage: 'regular' | 'playoff';
  week: number; // regular week, or playoff round number
  a: string; b: string; // b is BYE for a week off
  opens: string; closes: string; // ISO UTC
  challengeId: string | null;
  bracketMatch?: string; game?: number;
  result: FixtureResult | null;
}

export interface Season {
  id: string;
  name: string;
  organizer: string;
  players: string[];
  config: SeasonConfig;
  status: 'regular' | 'playoffs' | 'finished';
  fixtures: SeasonFixture[];
  bracket: BracketMatch[][] | null;
  bracketSeen: string[];
  champion: string | null;
  seen: string[]; // request ids already applied
  history: Array<{ at: string; by: string; what: string }>;
}

export class SeasonError extends Error { constructor(public code: 'invalid' | 'forbidden' | 'state', msg: string) { super(msg); } }
const fail = (code: SeasonError['code'], msg: string): never => { throw new SeasonError(code, msg); };

// ------------------------------------------------------------------ dates

const DAY = 86_400_000;
const ymd = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return null; const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!); return new Date(t).toISOString().slice(0, 10) === s ? t : null; };
const addDays = (s: string, n: number) => new Date(ymd(s)! + n * DAY).toISOString().slice(0, 10);

/** How far ahead of UTC a time zone is at an instant, in ms. */
function zoneOffset(at: number, timeZone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!) - Math.floor(at / 1000) * 1000;
}
/** The UTC instant of a wall-clock time on a date in a time zone (daylight saving handled). */
export function zonedInstant(date: string, hms: [number, number, number], timeZone: string): string {
  const wall = ymd(date)! + ((hms[0] * 60 + hms[1]) * 60 + hms[2]) * 1000;
  let t = wall - zoneOffset(wall, timeZone);
  t = wall - zoneOffset(t, timeZone); // second pass settles the hour around a clock change
  return new Date(t).toISOString();
}
export const validZone = (tz: string) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };

/** Week w's window: from the start of its first day to the end of its last day, in the season's time zone. */
export function weekWindow(c: Pick<SeasonConfig, 'startDate' | 'weekDays' | 'timeZone'>, week: number) {
  const first = addDays(c.startDate, (week - 1) * c.weekDays), last = addDays(first, c.weekDays - 1);
  return { first, last, opens: zonedInstant(first, [0, 0, 0], c.timeZone), closes: zonedInstant(last, [23, 59, 59], c.timeZone) };
}
/** Today's date in the season's time zone. */
export const zonedToday = (now: string, tz: string) => new Date(Date.parse(now) + zoneOffset(Date.parse(now), tz)).toISOString().slice(0, 10);

// ------------------------------------------------------------------ planning

export function validateSeason(name: string, players: readonly string[], c: SeasonConfig): string[] {
  const p: string[] = [];
  if (!name.trim() || name.trim().length > 60) p.push('Give the championship a name (up to 60 letters).');
  if (new Set(players).size !== players.length) p.push('Each golfer can be in once.');
  if (players.length < 2 || players.length > 16) p.push('Pick 2 to 16 golfers.');
  if (ymd(c.startDate) === null) p.push('Pick a start date.');
  if (!Number.isInteger(c.weeks) || c.weeks < 1 || c.weeks > 26) p.push('Pick 1 to 26 weeks.');
  if (c.weekDays !== 7 && c.weekDays !== 14) p.push('A week is 7 or 14 days.');
  if (!(Number.isInteger(c.allowancePct) && c.allowancePct >= 0 && c.allowancePct <= 100)) p.push('Handicap allowance must be 0 to 100%.');
  const pts = [c.points.win, c.points.tie, c.points.loss];
  if (!pts.every((x) => Number.isInteger(x) && x >= 0 && x <= 10) || !(c.points.win > c.points.tie && c.points.tie >= c.points.loss)) p.push('Points must give more for a win than a halve, and no less for a halve than a loss.');
  if (![0, 2, 4, 8].includes(c.playoffSize)) p.push('Playoffs take the top 2, 4 or 8, or none.');
  else if (c.playoffSize > players.length) p.push(`There are not ${c.playoffSize} golfers for the playoffs.`);
  if (c.bestOf !== 1 && c.bestOf !== 3) p.push('A playoff match is one game or best of three.');
  if (c.holes !== 'all' && c.holes !== 'front') p.push('Pick 18 holes or nine.');
  if (!validZone(c.timeZone)) p.push('Unknown time zone.');
  return p;
}

/** The regular-season schedule, with each week's window. Fixture ids are stable: R<week>-<n>. */
export function planSeason(players: readonly string[], c: SeasonConfig): SeasonFixture[] {
  const byWeek = new Map<number, number>();
  return roundRobin(players, c.weeks).map((f) => {
    const n = (byWeek.get(f.week) ?? 0) + 1; byWeek.set(f.week, n);
    const w = weekWindow(c, f.week);
    return { id: `R${f.week}-${n}`, stage: 'regular', week: f.week, a: f.a, b: f.b, opens: w.opens, closes: w.closes, challengeId: null, result: null };
  });
}

export function createSeason(input: { id: string; requestId: string; name: string; organizer: string; players: string[]; config: SeasonConfig; at: string; challengeId: () => string }): Season {
  const problems = validateSeason(input.name, input.players, input.config);
  if (problems.length) fail('invalid', problems[0]!);
  const fixtures = planSeason(input.players, input.config).map((f) => ({ ...f, challengeId: f.b === BYE ? null : input.challengeId() }));
  return {
    id: input.id, name: input.name.trim(), organizer: input.organizer, players: [...input.players], config: { ...input.config },
    status: 'regular', fixtures, bracket: null, bracketSeen: [], champion: null, seen: [input.requestId],
    history: [{ at: input.at, by: input.organizer, what: 'created' }],
  };
}

// ------------------------------------------------------------------ results and standings

const finals = (s: Season): FinalResult[] => s.fixtures
  .filter((f) => f.stage === 'regular' && f.b !== BYE && f.result && f.result.outcome !== 'void')
  .map((f) => ({ week: f.week, a: f.a, b: f.b, outcome: f.result!.outcome as Outcome }));

/** Standings from finished regular-season fixtures only. Byes, voids and unplayed matches never count as played. */
export const seasonStandings = (s: Season): Row[] => standings(s.players, finals(s), s.config.points);

const log = (s: Season, requestId: string, by: string, at: string, what: string): Season =>
  ({ ...s, seen: [...s.seen, requestId], history: [...s.history, { at, by, what }] });

/**
 * A fixture's match was decided (by the challenge rules). Records it once; in the playoffs it moves the bracket on and
 * returns the new playoff fixtures that need a challenge (a replay after a halve, the next game, or the next round).
 */
export function recordFixture(s0: Season, fixtureId: string, r: { winner: string | null; label: string; at: string }, ids: { fixture: () => string; challenge: () => string }): { season: Season; created: SeasonFixture[] } {
  const key = `result:${fixtureId}`;
  if (s0.seen.includes(key)) return { season: s0, created: [] };
  const f = s0.fixtures.find((x) => x.id === fixtureId) ?? fail('invalid', 'No such fixture.');
  if (f.result) return { season: s0, created: [] };
  const outcome: Outcome = r.winner === null ? 'halve' : r.winner === f.a ? 'A' : r.winner === f.b ? 'B' : fail('invalid', 'The winner is not in this fixture.');
  const s: Season = log({ ...s0, fixtures: s0.fixtures.map((x) => (x.id === f.id ? { ...x, result: { outcome, label: r.label, how: 'played', at: r.at } } : x)) }, key, 'system', r.at, `${f.id} decided`);
  if (f.stage === 'playoff') return playoffStep(s, f, r.winner, r.at, ids);
  return { season: s, created: [] };
}

/** The organiser settles a fixture that was not played: a forfeit (one golfer wins) or void (no result). Audited. */
export function adjudicate(s0: Season, by: string, r: { requestId: string; fixtureId: string; outcome: 'A' | 'B' | 'void'; reason: string; at: string }, ids: { fixture: () => string; challenge: () => string }): { season: Season; created: SeasonFixture[] } {
  if (s0.seen.includes(r.requestId)) return { season: s0, created: [] };
  if (by !== s0.organizer) fail('forbidden', 'Only the organiser can settle a fixture.');
  const reason = r.reason.trim().slice(0, 200);
  if (!reason) fail('invalid', 'Say why, for the record.');
  const f = s0.fixtures.find((x) => x.id === r.fixtureId) ?? fail('invalid', 'No such fixture.');
  if (f.b === BYE) fail('invalid', 'That is a week off.');
  if (f.result) fail('state', 'That fixture already has a result.');
  if (f.stage === 'playoff' && r.outcome === 'void' && s0.status === 'finished') fail('state', 'The championship is over.');
  const label = r.outcome === 'void' ? 'Not played (void)' : 'Forfeit';
  const result: FixtureResult = r.outcome === 'void' ? { outcome: 'void', label, how: 'void', reason, at: r.at, by } : { outcome: r.outcome, label, how: 'forfeit', reason, at: r.at, by };
  const s = log({ ...s0, fixtures: s0.fixtures.map((x) => (x.id === f.id ? { ...x, result } : x)), seen: [...s0.seen, `result:${f.id}`] }, r.requestId, by, r.at, `${f.id} ${r.outcome === 'void' ? 'void' : 'forfeit'}: ${reason}`);
  if (f.stage === 'playoff') return playoffStep(s, f, r.outcome === 'void' ? null : r.outcome === 'A' ? f.a : f.b, r.at, ids); // a void playoff game is replayed
  return { season: s, created: [] };
}

// ------------------------------------------------------------------ playoffs

/**
 * Seeds for the playoffs must follow the standings: nobody may be seeded above a golfer with a better record. Golfers
 * level after every tie-break may be put in either order (the organiser decides, as agreed); that is the only choice.
 */
export function checkSeeds(s: Season, seeds: readonly string[]): string[] {
  const k = s.config.playoffSize, rows = seasonStandings(s);
  if (!k) return ['This championship has no playoffs.'];
  if (seeds.length !== k || new Set(seeds).size !== k) return [`Pick the top ${k} in order.`];
  const rank = new Map(rows.map((r) => [r.player, r.rank ?? Infinity]));
  if (seeds.some((p) => !rank.has(p))) return ['A seed is not in the championship.'];
  for (let i = 0; i < seeds.length; i++) {
    const better = rows.filter((r) => (r.rank ?? Infinity) < rank.get(seeds[i]!)!).map((r) => r.player);
    if (better.some((b) => !seeds.slice(0, i).includes(b))) return ['The seeds must follow the standings. Only golfers level on everything can swap.'];
  }
  return [];
}

/** Golfers level with someone at the playoff line: the organiser must put them in order before the playoffs. */
export function tiesAtTheLine(s: Season): string[] {
  const k = s.config.playoffSize, rows = seasonStandings(s);
  if (!k || rows.length <= k) return [];
  const edge = rows[k - 1]!, next = rows[k]!;
  return edge.rank === next.rank ? rows.filter((r) => r.rank === edge.rank).map((r) => r.player) : [];
}

export function startPlayoffs(s0: Season, by: string, r: { requestId: string; seeds: string[]; at: string; days: number }, ids: { fixture: () => string; challenge: () => string }): { season: Season; created: SeasonFixture[] } {
  if (s0.seen.includes(r.requestId)) return { season: s0, created: [] };
  if (by !== s0.organizer) fail('forbidden', 'Only the organiser can start the playoffs.');
  if (s0.status !== 'regular') fail('state', 'The playoffs have already started.');
  const problems = checkSeeds(s0, r.seeds);
  if (problems.length) fail('invalid', problems[0]!);
  const b = makeBracket(r.seeds);
  const s: Season = log({ ...s0, status: 'playoffs', bracket: b, bracketSeen: [] }, r.requestId, by, r.at, `playoffs started: ${r.seeds.length} golfers`);
  return scheduleReady(s, r.at, ids);
}

/** winner: the golfer who won this game, or null for a halved or void game (replayed). */
function playoffStep(s: Season, f: SeasonFixture, winner: string | null, at: string, ids: { fixture: () => string; challenge: () => string }) {
  const m = s.bracket!.flat().find((x) => x.id === f.bracketMatch)!;
  const outcome: Outcome = winner === null ? 'halve' : winner === m.a ? 'A' : 'B'; // the bracket's own A and B
  const seen = new Set(s.bracketSeen);
  const b = recordGame(s.bracket!, f.bracketMatch!, outcome, s.config.bestOf, f.id, seen);
  const next: Season = { ...s, bracket: b, bracketSeen: [...seen] };
  const won = champion(b);
  if (won) return { season: { ...next, status: 'finished' as const, champion: won, history: [...next.history, { at, by: 'system', what: 'champion decided' }] }, created: [] };
  return scheduleReady(next, at, ids);
}

/** Every ready playoff match with no open game gets its next game, open for one window from now. */
function scheduleReady(s: Season, at: string, ids: { fixture: () => string; challenge: () => string }): { season: Season; created: SeasonFixture[] } {
  const created: SeasonFixture[] = [];
  const today = zonedToday(at, s.config.timeZone);
  const closes = zonedInstant(addDays(today, s.config.weekDays - 1), [23, 59, 59], s.config.timeZone);
  for (const m of s.bracket!.flat()) {
    if (m.status !== 'ready' || !m.a || !m.b) continue;
    const open = s.fixtures.some((f) => f.bracketMatch === m.id && !f.result);
    if (open) continue;
    const game = s.fixtures.filter((f) => f.bracketMatch === m.id).length + 1;
    // Alternate who posts first by game.
    const [a, b] = game % 2 ? [m.a, m.b] : [m.b, m.a];
    created.push({ id: `P${m.round}-${m.slot + 1}-G${game}-${ids.fixture().slice(0, 8)}`, stage: 'playoff', week: m.round, a, b, opens: at, closes, challengeId: ids.challenge(), bracketMatch: m.id, game, result: null });
  }
  return { season: { ...s, fixtures: [...s.fixtures, ...created] }, created };
}

// ------------------------------------------------------------------ for the screens

/** The week the season is in today (0 before it starts, weeks+1 after the regular season). */
export function currentWeek(s: Pick<Season, 'config'>, now: string): number {
  const today = ymd(zonedToday(now, s.config.timeZone))!, start = ymd(s.config.startDate)!;
  if (today < start) return 0;
  return Math.min(s.config.weeks + 1, Math.floor((today - start) / DAY / s.config.weekDays) + 1);
}

/** A playoff game's bracket-oriented outcome, for showing a series. */
export const fixtureWinner = (f: SeasonFixture): string | null => (!f.result || f.result.outcome === 'void' || f.result.outcome === 'halve' ? null : f.result.outcome === 'A' ? f.a : f.b);
