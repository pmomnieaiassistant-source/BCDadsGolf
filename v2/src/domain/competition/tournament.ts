// Tournaments (spec §12): a short team event, Ryder Cup style. Two teams, sessions of matches (singles, four-ball,
// foursomes, two-man scramble), points per match, and the team score. Pure and deterministic.
// The score is kept in half-point units: every point is counted as 2 units, so a halved match worth 1 point gives each
// side 1 unit, and halves never become floating-point fractions. `pts` turns units back into "4½".
// A match result is recorded by someone in the match, a captain or the organiser; only the organiser corrects one, and
// every change is kept in the history. No stakes here: money lives in the ledger (src/domain/ledger).

import { progress } from '../golf/match';

export type Format = 'singles' | 'fourball' | 'foursomes' | 'scramble';
export const FORMATS: Record<Format, { name: string; perSide: 1 | 2; about: string }> = {
  singles: { name: 'Singles', perSide: 1, about: 'One against one, match play.' },
  fourball: { name: 'Four-ball', perSide: 2, about: 'Two against two. Each golfer plays their own ball; the better score of each pair counts on each hole.' },
  foursomes: { name: 'Foursomes', perSide: 2, about: 'Two against two, alternate shot: one ball per pair, partners take turns.' },
  scramble: { name: 'Two-man scramble', perSide: 2, about: 'Two against two. Both hit, pick the better shot, both play from there.' },
};

/** A team's players are member ids, or guest ids (below) for golfers who are not members. Captains are members. */
export interface Team { name: string; captain: string | null; players: string[] }
/** A golfer who is not a member of the club. Their id is made by the app: "guest-" and 8 letters or digits. */
export interface TGuest { id: string; name: string }
export const isGuestId = (id: string) => /^guest-[a-z0-9]{8}$/.test(id);
export interface MatchResult { winner: 0 | 1 | null; label: string; by: string; at: string } // winner: team index, null = halved
/**
 * roundId: the golfers' own round this match is scored from (singles and four-ball only); null = entered by hand.
 * guestPids: for each guest in the match, which golfer in that round they are (set when the round is linked).
 */
export interface TMatch { id: string; sides: [string[], string[]]; result: MatchResult | null; roundId?: string | null; guestPids?: Record<string, string> | null; card?: CardHole[] | null }
/** The match card kept in the tournament (any format, and the only way for foursomes and scramble): who won each hole,
 *  in order, after strokes as the golfers play them: 0 or 1 (a team), 'h' halved. */
export type CardHole = 0 | 1 | 'h';
/** points per match (whole points). allowancePct: handicap allowance when a result is worked out from a round. */
export interface Session { id: string; name: string; date: string; format: Format; holes: 'all' | 'front' | 'back'; points: number; matches: TMatch[]; allowancePct?: number }

/**
 * Formats whose result the app can work out from the golfers' round: each golfer plays their own ball. Foursomes and
 * scramble play one ball per pair, so their result is entered by hand (an individual score is never made up from it).
 */
export const FROM_ROUND: Partial<Record<Format, { game: 'match' | 'fourball'; allowance: number }>> = {
  singles: { game: 'match', allowance: 100 },
  fourball: { game: 'fourball', allowance: 90 },
};
export const allowanceOf = (s: Pick<Session, 'format' | 'allowancePct'>) => s.allowancePct ?? FROM_ROUND[s.format]?.allowance ?? 100;

export interface Tournament {
  id: string;
  name: string;
  organizer: string;
  startDate: string; endDate: string; // YYYY-MM-DD
  teams: [Team, Team];
  /** Golfers who are not members, by id (absent in tournaments made before guests could play). */
  guests?: TGuest[];
  sessions: Session[];
  seen: string[];
  history: Array<{ at: string; by: string; what: string }>;
}

export class TournamentError extends Error { constructor(public code: 'invalid' | 'forbidden' | 'state', msg: string) { super(msg); } }
const fail = (code: TournamentError['code'], msg: string): never => { throw new TournamentError(code, msg); };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// ------------------------------------------------------------------ margins

/**
 * Every possible match-play result over n holes, as golfers say them: "1 up" or "2 up" on the last hole, or "X & Y"
 * (X holes up with Y to play). A match ends the moment the lead is bigger than the holes left, so it can only end one
 * or two more up than the holes left: X is Y + 1 (a dormie hole halved, or won from level with the lead equal to the
 * holes left) or Y + 2 (a dormie hole won). And no one can be more up than the holes played: X <= n - Y.
 */
export function margins(n: number): string[] {
  const out = ['1 up', '2 up'];
  for (let left = 1; left < n; left++) for (const up of [left + 1, left + 2]) if (up <= n - left) out.push(`${up} & ${left}`);
  return out.sort((a, b) => key(a) - key(b));
}
const key = (m: string) => { const x = /^(\d+) & (\d+)$/.exec(m); return x ? Number(x[1]) * 100 + Number(x[1]) - Number(x[2]) : Number(m[0]) * 100 - 50; };
export const holesOf = (s: Pick<Session, 'holes'>) => (s.holes === 'all' ? 18 : 9);

// ------------------------------------------------------------------ checks

/** A golfer's name: a guest's from the tournament, a member's from the club directory. */
export const golferName = (t: Pick<Tournament, 'guests'>, id: string, member: (id: string) => string) => t.guests?.find((g) => g.id === id)?.name ?? member(id);

export function validate(t: Pick<Tournament, 'name' | 'startDate' | 'endDate' | 'teams' | 'sessions' | 'guests'>): string[] {
  const p: string[] = [];
  if (!t.name.trim() || t.name.trim().length > 60) p.push('Give the tournament a name (up to 60 letters).');
  if (!isDate(t.startDate) || !isDate(t.endDate)) p.push('Pick the dates.');
  else if (t.endDate < t.startDate) p.push('The last day cannot be before the first.');
  else if ((Date.parse(t.endDate) - Date.parse(t.startDate)) / 864e5 > 30) p.push('A tournament is at most a month; use a championship for a season.');
  const [A, B] = t.teams;
  for (const [i, team] of t.teams.entries()) {
    if (!team.name.trim() || team.name.trim().length > 30) p.push(`Name team ${i + 1} (up to 30 letters).`);
    if (team.players.length < 1 || team.players.length > 12) p.push(`Team ${i + 1} needs 1 to 12 golfers.`);
    if (new Set(team.players).size !== team.players.length) p.push(`A golfer is on team ${i + 1} twice.`);
    if (team.captain && !team.players.includes(team.captain)) p.push(`Team ${i + 1}’s captain must be on the team.`);
  }
  if (A.players.some((x) => B.players.includes(x))) p.push('A golfer cannot be on both teams.');
  const guests = t.guests ?? [];
  if (guests.length > 12) p.push('At most 12 guests.');
  if (new Set(guests.map((g) => g.id)).size !== guests.length || guests.some((g) => !isGuestId(g.id))) p.push('A guest is listed twice.');
  for (const g of guests) if (!g.name.trim() || g.name.trim().length > 40) p.push('Give each guest a name (up to 40 letters).');
  for (const g of guests) if (!A.players.includes(g.id) && !B.players.includes(g.id)) p.push(`${g.name.trim() || 'A guest'} is not on a team.`);
  for (const x of [...A.players, ...B.players]) if (isGuestId(x) && !guests.some((g) => g.id === x)) p.push('A guest on a team is missing.');
  for (const team of t.teams) if (team.captain && isGuestId(team.captain)) p.push('A captain must be a member of the club.');
  if (t.sessions.length > 12) p.push('At most 12 sessions.');
  const ids = new Set<string>();
  for (const s of t.sessions) {
    const label = s.name.trim() || 'A session';
    if (!s.name.trim() || s.name.trim().length > 40) p.push('Name each session (up to 40 letters).');
    if (!isDate(s.date) || (isDate(t.startDate) && isDate(t.endDate) && (s.date < t.startDate || s.date > t.endDate))) p.push(`${label}: pick a day within the tournament.`);
    if (!FORMATS[s.format]) p.push(`${label}: pick a format.`);
    if (!['all', 'front', 'back'].includes(s.holes)) p.push(`${label}: pick 18 holes or a nine.`);
    if (!Number.isInteger(s.points) || s.points < 1 || s.points > 5) p.push(`${label}: a match is worth 1 to 5 points.`);
    if (s.allowancePct != null && !(Number.isInteger(s.allowancePct) && s.allowancePct >= 0 && s.allowancePct <= 100)) p.push(`${label}: handicap allowance is 0 to 100%.`);
    if (s.matches.length > 12) p.push(`${label}: at most 12 matches.`);
    const used = new Set<string>();
    for (const m of s.matches) {
      if (ids.has(m.id)) p.push('Two matches share an id.'); ids.add(m.id);
      const per = FORMATS[s.format]?.perSide ?? 1;
      if (m.sides[0].length !== per || m.sides[1].length !== per) p.push(`${label}: each side of a ${FORMATS[s.format]?.name ?? ''} match has ${per} golfer${per > 1 ? 's' : ''}.`);
      if (m.sides[0].some((x) => !A.players.includes(x)) || m.sides[1].some((x) => !B.players.includes(x))) p.push(`${label}: each side plays for its own team.`);
      for (const x of [...m.sides[0], ...m.sides[1]]) { if (used.has(x)) p.push(`${label}: a golfer is in two matches.`); used.add(x); }
      if (m.result && !(m.result.winner === null ? m.result.label === 'Halved' : margins(holesOf(s)).includes(m.result.label))) p.push(`${label}: a result is not a match-play score.`);
    }
  }
  return [...new Set(p)];
}

// ------------------------------------------------------------------ score

/** Each match's points go to its winner; a halved match splits them. Units are half points (so 1 point = 2 units). */
export function score(t: Pick<Tournament, 'sessions'>) {
  const units: [number, number] = [0, 0];
  let total = 0, left = 0;
  for (const s of t.sessions) for (const m of s.matches) {
    const u = s.points * 2;
    total += u;
    if (!m.result) { left += u; continue; }
    if (m.result.winner === null) { units[0] += u / 2; units[1] += u / 2; } else units[m.result.winner] += u;
  }
  // A team has won once it has more than half of all the points on offer: the other side cannot catch up.
  const winner = units[0] * 2 > total ? 0 : units[1] * 2 > total ? 1 : null;
  const tied = left === 0 && total > 0 && units[0] === units[1];
  // toWin: the fewest units that are more than half of everything on offer (3½ of 6 points; 2 of 3).
  return { units, total, left, winner: winner as 0 | 1 | null, tied, toWin: Math.floor(total / 2) + 1 };
}

/** "4½" from half-point units. */
export const pts = (units: number) => `${Math.floor(units / 2)}${units % 2 ? '½' : ''}`.replace(/^0½$/, '½');

// ------------------------------------------------------------------ changes

const log = (t: Tournament, requestId: string, by: string, at: string, what: string): Tournament =>
  ({ ...t, seen: [...t.seen, requestId], history: [...t.history, { at, by, what }] });

export function create(input: { id: string; requestId: string; organizer: string; at: string } & Pick<Tournament, 'name' | 'startDate' | 'endDate' | 'teams' | 'sessions' | 'guests'>): Tournament {
  const t: Tournament = {
    id: input.id, name: input.name.trim(), organizer: input.organizer, startDate: input.startDate, endDate: input.endDate,
    teams: input.teams.map((x) => ({ name: x.name.trim(), captain: x.captain, players: [...x.players] })) as [Team, Team],
    ...(input.guests?.length ? { guests: input.guests.map((g) => ({ id: g.id, name: g.name.trim() })) } : {}),
    sessions: input.sessions.map((s) => ({ ...s, name: s.name.trim(), matches: s.matches.map((m) => ({ ...m, result: null, roundId: null, guestPids: null, card: null })) })),
    seen: [input.requestId], history: [{ at: input.at, by: input.organizer, what: 'created' }],
  };
  const p = validate(t);
  if (p.length) fail('invalid', p[0]!);
  return t;
}

/**
 * The organiser changes the plan: name, dates, teams, sessions and pairings. A match that already has a result keeps
 * its golfers and result (change it with a correction); a golfer with a result cannot leave their team.
 */
export function update(t0: Tournament, by: string, r: { requestId: string; at: string } & Pick<Tournament, 'name' | 'startDate' | 'endDate' | 'teams' | 'sessions' | 'guests'>): Tournament {
  if (t0.seen.includes(r.requestId)) return t0;
  if (by !== t0.organizer) fail('forbidden', 'Only the organiser can change the plan.');
  const before = new Map(t0.sessions.flatMap((s) => s.matches.map((m) => [m.id, { s, m }] as const)));
  const sessions = r.sessions.map((s) => ({ ...s, name: s.name.trim(), matches: s.matches.map((m) => {
    const old = before.get(m.id);
    if (old?.m.result) {
      if (JSON.stringify(old.m.sides) !== JSON.stringify(m.sides) || old.s.format !== s.format || old.s.holes !== s.holes || old.s.points !== s.points) fail('state', 'A match with a result keeps its golfers, format and points. Correct the result instead.');
      return { ...m, result: old.m.result, roundId: old.m.roundId ?? null, guestPids: old.m.guestPids ?? null, card: old.m.card ?? null };
    }
    // A linked round stays linked only while the match is the same (golfers, format, holes, allowance).
    const same = old && JSON.stringify(old.m.sides) === JSON.stringify(m.sides) && old.s.format === s.format && old.s.holes === s.holes && allowanceOf(old.s) === allowanceOf(s);
    return { ...m, result: null, roundId: same ? old.m.roundId ?? null : null, guestPids: same ? old.m.guestPids ?? null : null, card: same ? old.m.card ?? null : null };
  }) }));
  const kept = new Set(sessions.flatMap((s) => s.matches.map((m) => m.id)));
  if ([...before.values()].some(({ m }) => m.result && !kept.has(m.id))) fail('state', 'A match with a result cannot be removed.');
  // A guest keeps their id (and so their link) from one plan to the next; a guest who played a match with a result stays.
  const guests = (r.guests ?? []).map((g) => ({ id: g.id, name: g.name.trim() }));
  const t: Tournament = { ...t0, name: r.name.trim(), startDate: r.startDate, endDate: r.endDate, teams: r.teams.map((x) => ({ name: x.name.trim(), captain: x.captain, players: [...x.players] })) as [Team, Team], sessions };
  if (guests.length) t.guests = guests; else delete t.guests;
  const p = validate(t);
  if (p.length) fail('invalid', p[0]!);
  return log(t, r.requestId, by, r.at, 'plan changed');
}

const find = (t: Tournament, matchId: string) => {
  for (const s of t.sessions) for (const m of s.matches) if (m.id === matchId) return { s, m };
  return fail('invalid', 'No such match.');
};
const checkResult = (s: Session, winner: 0 | 1 | null, label: string) => {
  if (winner === null ? label !== 'Halved' : !margins(holesOf(s)).includes(label)) fail('invalid', winner === null ? 'A halved match has no margin.' : 'Pick the score, for example 3 & 2.');
};
const setResult = (t: Tournament, matchId: string, result: MatchResult | null): Tournament =>
  ({ ...t, sessions: t.sessions.map((s) => ({ ...s, matches: s.matches.map((m) => (m.id === matchId ? { ...m, result } : m)) })) });

/** Who may enter a match's result: its golfers, either captain, or the organiser. */
export const canRecord = (t: Tournament, m: TMatch, who: string) =>
  who === t.organizer || t.teams.some((x) => x.captain === who) || m.sides.flat().includes(who);

export function record(t: Tournament, by: string, r: { requestId: string; matchId: string; winner: 0 | 1 | null; label: string; at: string }): Tournament {
  if (t.seen.includes(r.requestId)) return t;
  const { s, m } = find(t, r.matchId);
  if (!canRecord(t, m, by)) fail('forbidden', 'Only the golfers in this match, a captain or the organiser can enter its result.');
  if (m.result) fail('state', 'This match already has a result. The organiser can correct it.');
  checkResult(s, r.winner, r.label);
  return log(setResult(t, m.id, { winner: r.winner, label: r.label, by, at: r.at }), r.requestId, by, r.at, `${s.name}: result entered`);
}

/** The organiser corrects or clears a result. The old result stays in the history. */
export function correct(t: Tournament, by: string, r: { requestId: string; matchId: string; result: { winner: 0 | 1 | null; label: string } | null; reason: string; at: string }): Tournament {
  if (t.seen.includes(r.requestId)) return t;
  if (by !== t.organizer) fail('forbidden', 'Only the organiser can correct a result.');
  const reason = r.reason.trim().slice(0, 200);
  if (!reason) fail('invalid', 'Say why, for the record.');
  const { s, m } = find(t, r.matchId);
  if (!m.result && !r.result) fail('state', 'This match has no result to clear.');
  if (r.result) checkResult(s, r.result.winner, r.result.label);
  const was = m.result ? (m.result.winner === null ? 'Halved' : `${t.teams[m.result.winner].name} ${m.result.label}`) : 'no result';
  return log(setResult(t, m.id, r.result ? { ...r.result, by, at: r.at } : null), r.requestId, by, r.at, `${s.name}: result corrected (was ${was}): ${reason}`);
}

// ------------------------------------------------------------------ results from the golfers' round

/**
 * Link (or unlink, with null) the round a match is scored from. The server checks the round itself (same golfers,
 * same holes, the linker plays in it); here: who may, and that the format allows it.
 */
export function link(t: Tournament, by: string, r: { requestId: string; matchId: string; roundId: string | null; guestPids?: Record<string, string> | null; at: string }): Tournament {
  if (t.seen.includes(r.requestId)) return t;
  const { s, m } = find(t, r.matchId);
  if (!canRecord(t, m, by)) fail('forbidden', 'Only the golfers in this match, a captain or the organiser can link its round.');
  if (m.result) fail('state', 'This match already has a result.');
  if (r.roundId && m.card?.length) fail('state', 'This match has a card kept here. Clear it to score from a round instead.');
  if (r.roundId && !FROM_ROUND[s.format]) fail('invalid', `${FORMATS[s.format].name} is one ball per pair, so its result is entered by hand.`);
  // Each guest in the match needs their place in the round; nothing else is kept.
  const guestsIn = m.sides.flat().filter(isGuestId);
  const guestPids = r.roundId && guestsIn.length ? Object.fromEntries(guestsIn.map((g) => [g, r.guestPids?.[g] ?? fail('invalid', 'Say which golfer in the round is each guest in the match.')])) : null;
  if (guestPids && new Set(Object.values(guestPids)).size !== guestsIn.length) fail('invalid', 'Two guests cannot be the same golfer in the round.');
  const next = { ...t, sessions: t.sessions.map((x) => ({ ...x, matches: x.matches.map((y) => (y.id === m.id ? { ...y, roundId: r.roundId, guestPids } : y)) })) };
  return log(next, r.requestId, by, r.at, `${s.name}: ${r.roundId ? 'scored from a round' : 'round unlinked'}`);
}

// ------------------------------------------------------------------ the match card (hole by hole, in the app)

/** How a card stands: the match engine over the holes marked, in order. */
export function cardState(s: Pick<Session, 'holes'>, card: readonly CardHole[]) {
  const n = holesOf(s);
  return progress(Array.from({ length: n }, (_, i) => {
    const w = card[i];
    return { key: String(i + 1), a: w === undefined ? null : w === 0 ? 0 : w === 1 ? 1 : 0, b: w === undefined ? null : w === 1 ? 0 : w === 0 ? 1 : 0 };
  }));
}
/** The hole number as golfers know it (the back nine starts at 10). */
export const cardHoleNumber = (s: Pick<Session, 'holes'>, i: number) => (s.holes === 'back' ? 10 : 1) + i;

/**
 * Mark who won hole `hole` (1 = the first hole of the session's holes) on the card. Holes go in order: the next hole,
 * or a change to one already marked (the holes after it stay). null clears the last hole marked. When the match is
 * decided its result is recorded at once (by 'card'); after that only the organiser changes it.
 */
export function cardHole(t: Tournament, by: string, r: { requestId: string; matchId: string; hole: number; won: CardHole | null; at: string }): Tournament {
  if (t.seen.includes(r.requestId)) return t;
  const { s, m } = find(t, r.matchId);
  if (!canRecord(t, m, by)) fail('forbidden', 'Only the golfers in this match, a captain or the organiser can keep its card.');
  if (m.result) fail('state', 'This match already has a result. The organiser can correct it.');
  if (m.roundId) fail('state', 'This match is scored from a round. Unlink the round to keep a card here instead.');
  const card = [...(m.card ?? [])];
  const n = holesOf(s);
  if (!Number.isInteger(r.hole) || r.hole < 1 || r.hole > n) fail('invalid', 'No such hole in this match.');
  if (r.won === null) {
    if (r.hole !== card.length) fail('invalid', 'Only the last hole marked can be cleared.');
    card.pop();
  } else {
    if (r.won !== 0 && r.won !== 1 && r.won !== 'h') fail('invalid', 'Pick who won the hole.');
    if (r.hole > card.length + 1) fail('invalid', `Mark hole ${cardHoleNumber(s, card.length)} first.`);
    card[r.hole - 1] = r.won;
  }
  const st = cardState(s, card);
  // A change can decide the match earlier: holes marked after the end are dropped.
  const kept = st.decided ? card.slice(0, st.decided.played) : card;
  let next: Tournament = { ...t, sessions: t.sessions.map((x) => ({ ...x, matches: x.matches.map((y) => (y.id === m.id ? { ...y, card: kept } : y)) })) };
  const hn = cardHoleNumber(s, r.hole - 1);
  next = log(next, r.requestId, by, r.at, `${s.name}: hole ${hn} ${r.won === null ? 'cleared' : r.won === 'h' ? 'halved' : `to ${t.teams[r.won].name}`}`);
  if (st.decided) {
    const winner = st.decided.winner === 'halve' ? null : st.decided.winner === 'A' ? 0 : 1;
    checkResult(s, winner, st.decided.label);
    next = log(setResult(next, m.id, { winner, label: st.decided.label, by: 'card', at: r.at }), `card:${r.requestId}`, by, r.at, `${s.name}: result from the card`);
  }
  return next;
}

/** The result worked out from the linked round, once the match is decided. Recorded once; corrections stay with the organiser. */
export function resultFromRound(t: Tournament, matchId: string, outcome: { winner: 0 | 1 | null; label: string }, at: string): Tournament {
  const { s, m } = find(t, matchId);
  if (m.result || !m.roundId) return t;
  checkResult(s, outcome.winner, outcome.label);
  return log(setResult(t, m.id, { ...outcome, by: 'round', at }), `auto:${m.id}:${m.roundId}`, 'round', at, `${s.name}: result from the round`);
}
