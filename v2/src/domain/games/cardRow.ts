// What the scorecard shows for a game: a row under the scores with who leads a match after each hole, and the
// points so far. Display only: it reads a game's result and never changes how a game is scored.
import type { MatchState } from '../golf/match';
import type { GameResult } from './types';

export interface CardRow {
  /** Hole id -> what the cell shows: "AS" when all square, else the leader's short name and how many up ("Ann 2"). */
  marks: Record<string, string>;
  /** Who each short name is, for the line under the card: "A = Ann, B = Bob". */
  key: string;
}

/** Short names for two sides: first letters when they differ, else the first three letters, else A and B. */
export function sideTags(a: string, b: string): [string, string] {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, '');
  const ca = clean(a), cb = clean(b);
  for (const n of [1, 3]) {
    const x = ca.slice(0, n).toUpperCase(), y = cb.slice(0, n).toUpperCase();
    if (x && y && x !== y) return [x, y];
  }
  return ['A', 'B'];
}

/**
 * The match row for a head-to-head match (match play, four-ball): the lead after each hole played, from the result's
 * own steps. Other games have no per-hole row (their points and lines show under the card). Null when there is none.
 */
export function cardRow(formatId: string, res: GameResult, playerIds: readonly string[], name: (pid: string) => string): CardRow | null {
  const d = res.detail as { state?: MatchState; teams?: [string[], string[]] } | undefined;
  if (!d?.state?.steps) return null;
  let sides: [string, string];
  if (formatId === 'match' && playerIds.length === 2) sides = [name(playerIds[0]!), name(playerIds[1]!)];
  else if (formatId === 'fourball' && d.teams) sides = [d.teams[0].map(name).join(' & '), d.teams[1].map(name).join(' & ')];
  else return null;
  const initials = (t: string[]) => t.map((p) => name(p).replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1).toUpperCase()).join('');
  const pair = formatId === 'fourball' ? [initials(d.teams![0]), initials(d.teams![1])] : null;
  const [ta, tb] = pair ? (pair[0] && pair[1] && pair[0] !== pair[1] ? pair as [string, string] : ['A', 'B']) : sideTags(sides[0], sides[1]);
  const marks: Record<string, string> = {};
  for (const s of d.state.steps) marks[s.key] = s.lead === 0 ? 'AS' : `${s.lead > 0 ? ta : tb}${Math.abs(s.lead)}`;
  return { marks, key: `${ta} = ${sides[0]}, ${tb} = ${sides[1]}` };
}

/** The points line under the card ("Ann 3 · Bob 1"), or null when every player still has none. */
export function pointsLine(res: GameResult, playerIds: readonly string[], name: (pid: string) => string): string | null {
  if (!playerIds.some((p) => (res.points[p] ?? 0) !== 0)) return null;
  return playerIds.map((p) => `${name(p)} ${res.points[p] ?? 0}`).join(' · ');
}
