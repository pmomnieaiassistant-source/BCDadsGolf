// Season scheduling, standings and playoff brackets (spec §13). Pure and deterministic.

export const BYE = '__bye__' as const;
export interface Fixture { week: number; a: string; b: string } // b may be BYE

/**
 * Round robin by the circle method. Odd counts get a bye (distinct from a win). `weeks` may exceed one cycle;
 * further cycles repeat with home/away swapped. Returns fixtures for weeks 1..weeks.
 */
export function roundRobin(players: readonly string[], weeks: number): Fixture[] {
  const ids = [...new Set(players)];
  if (ids.length !== players.length) throw new Error('Each player can appear once.');
  if (ids.length < 2) throw new Error('A season needs at least two players.');
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 60) throw new Error('Weeks must be 1 to 60.');
  const list: string[] = ids.length % 2 ? [...ids, BYE] : [...ids];
  const n = list.length, cycle = n - 1;
  const rounds: Array<Array<[string, string]>> = [];
  const rot = [...list];
  for (let r = 0; r < cycle; r++) {
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < n / 2; i++) {
      const x = rot[i]!, y = rot[n - 1 - i]!;
      // alternate who is listed first so "first to post" style roles balance out
      pairs.push(r % 2 === 0 ? [x, y] : [y, x]);
    }
    rounds.push(pairs);
    rot.splice(1, 0, rot.pop()!); // keep the first fixed, rotate the rest
  }
  const out: Fixture[] = [];
  for (let w = 0; w < weeks; w++) {
    const c = Math.floor(w / cycle), round = rounds[w % cycle]!;
    for (const [x, y] of round) {
      const [a, b] = c % 2 === 0 ? [x, y] : [y, x];
      if (a === BYE) out.push({ week: w + 1, a: b, b: BYE });
      else out.push({ week: w + 1, a, b });
    }
  }
  return out;
}

/** How often each pair meets and how many byes each player gets: for the organiser's fairness preview. */
export function scheduleBalance(fixtures: readonly Fixture[]) {
  const meetings: Record<string, number> = {}, byes: Record<string, number> = {}, matches: Record<string, number> = {};
  for (const f of fixtures) {
    if (f.b === BYE) { byes[f.a] = (byes[f.a] ?? 0) + 1; continue; }
    const k = [f.a, f.b].sort().join(' v ');
    meetings[k] = (meetings[k] ?? 0) + 1;
    matches[f.a] = (matches[f.a] ?? 0) + 1; matches[f.b] = (matches[f.b] ?? 0) + 1;
  }
  return { meetings, byes, matches };
}

export type Outcome = 'A' | 'B' | 'halve';
export interface FinalResult { week: number; a: string; b: string; outcome: Outcome; holeDiff?: number } // holeDiff from A's view
export interface PointsRule { win: number; tie: number; loss: number }
export interface Row { player: string; played: number; w: number; l: number; t: number; points: number; holeDiff: number; rank: number | null; tiedWith: string[] }

/**
 * Standings from final results only (unfinished matches never count as played). Sorted by points, then by the agreed
 * tie-breaks in order. Players still level after every tie-break share a rank and are listed as tied (pending);
 * the order between them is never decided alphabetically.
 */
export function standings(players: readonly string[], results: readonly FinalResult[], rule: PointsRule, tiebreaks: ReadonlyArray<'headToHead' | 'holeDiff'> = ['headToHead', 'holeDiff']): Row[] {
  const rows = new Map<string, Row>(players.map((p) => [p, { player: p, played: 0, w: 0, l: 0, t: 0, points: 0, holeDiff: 0, rank: null, tiedWith: [] }]));
  for (const r of results) {
    const A = rows.get(r.a), B = rows.get(r.b);
    if (!A || !B) throw new Error('A result names a player who is not in the season.');
    A.played++; B.played++;
    if (r.outcome === 'A') { A.w++; B.l++; A.points += rule.win; B.points += rule.loss; }
    else if (r.outcome === 'B') { B.w++; A.l++; B.points += rule.win; A.points += rule.loss; }
    else { A.t++; B.t++; A.points += rule.tie; B.points += rule.tie; }
    if (r.holeDiff != null) { A.holeDiff += r.holeDiff; B.holeDiff -= r.holeDiff; }
  }
  const h2h = (x: string, y: string) => results.reduce((s, r) => s + (r.a === x && r.b === y ? (r.outcome === 'A' ? 1 : r.outcome === 'B' ? -1 : 0) : r.a === y && r.b === x ? (r.outcome === 'B' ? 1 : r.outcome === 'A' ? -1 : 0) : 0), 0);
  const cmp = (x: Row, y: Row): number => {
    if (y.points !== x.points) return y.points - x.points;
    for (const t of tiebreaks) {
      if (t === 'headToHead') { const d = h2h(x.player, y.player); if (d) return -d; }
      if (t === 'holeDiff' && y.holeDiff !== x.holeDiff) return y.holeDiff - x.holeDiff;
    }
    return 0;
  };
  const list = [...rows.values()];
  // Stable insertion sort with the comparator; then group equals (cmp === 0) into shared ranks.
  const sorted: Row[] = [];
  for (const r of list) { let i = sorted.length; while (i > 0 && cmp(sorted[i - 1]!, r) > 0) i--; sorted.splice(i, 0, r); }
  let rank = 1;
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && cmp(sorted[i]!, sorted[j]!) === 0) j++;
    const group = sorted.slice(i, j);
    group.forEach((g) => { g.rank = rank; g.tiedWith = group.length > 1 ? group.filter((o) => o !== g).map((o) => o.player) : []; });
    rank += group.length; i = j;
  }
  return sorted;
}

export interface BracketMatch { id: string; round: number; slot: number; a: string | null; b: string | null; seedA: number | null; seedB: number | null; games: Array<'A' | 'B' | 'halve'>; winner: string | null; status: 'waiting' | 'ready' | 'complete' | 'bye' }

const seedOrder = (size: number): number[] => (size === 1 ? [1] : seedOrder(size / 2).flatMap((s) => [s, size + 1 - s]));

/** Seeded single-elimination bracket for the top K (1v4, 2v3 for four). Missing seeds become byes. */
export function bracket(seeds: readonly string[]): BracketMatch[][] {
  if (seeds.length < 2 || seeds.length > 32 || new Set(seeds).size !== seeds.length) throw new Error('A bracket needs 2 to 32 different players.');
  const size = 2 ** Math.ceil(Math.log2(seeds.length)), order = seedOrder(size), rounds: BracketMatch[][] = [];
  for (let r = 0; r < Math.log2(size); r++) {
    const count = size / 2 ** (r + 1);
    rounds.push(Array.from({ length: count }, (_, i): BracketMatch => {
      const sa = r === 0 ? order[i * 2]! : null, sb = r === 0 ? order[i * 2 + 1]! : null;
      return { id: `R${r + 1}M${i + 1}`, round: r + 1, slot: i, a: sa ? seeds[sa - 1] ?? null : null, b: sb ? seeds[sb - 1] ?? null : null, seedA: sa && seeds[sa - 1] ? sa : null, seedB: sb && seeds[sb - 1] ? sb : null, games: [], winner: null, status: r === 0 ? 'ready' : 'waiting' };
    }));
  }
  for (const m of rounds[0]!) if (!m.a || !m.b) { m.status = 'bye'; m.winner = m.a ?? m.b; }
  return advance(rounds);
}

function advance(rounds: BracketMatch[][]): BracketMatch[][] {
  for (let r = 1; r < rounds.length; r++) for (const m of rounds[r]!) {
    const x = rounds[r - 1]![m.slot * 2]!, y = rounds[r - 1]![m.slot * 2 + 1]!;
    if (m.status === 'waiting' && x.winner && y.winner) { m.a = x.winner; m.b = y.winner; m.seedA = x.winner === x.a ? x.seedA : x.seedB; m.seedB = y.winner === y.a ? y.seedA : y.seedB; m.status = 'ready'; }
  }
  return rounds;
}

/**
 * Record one game of a series. Idempotent by `gameKey`: recording the same game twice never advances twice.
 * A halved game counts toward nothing in a best-of series (the configured tie policy is "replay").
 */
export function recordGame(input: BracketMatch[][], matchId: string, outcome: 'A' | 'B' | 'halve', bestOf: 1 | 3 | 5, gameKey: string, seen: Set<string>): BracketMatch[][] {
  const rounds: BracketMatch[][] = JSON.parse(JSON.stringify(input));
  if (seen.has(gameKey)) return rounds;
  const m = rounds.flat().find((x) => x.id === matchId);
  if (!m || m.status !== 'ready') throw new Error('That playoff match is not ready.');
  seen.add(gameKey);
  m.games.push(outcome);
  const need = (bestOf + 1) / 2;
  const aw = m.games.filter((g) => g === 'A').length, bw = m.games.filter((g) => g === 'B').length;
  if (aw >= need) { m.winner = m.a; m.status = 'complete'; }
  else if (bw >= need) { m.winner = m.b; m.status = 'complete'; }
  return advance(rounds);
}

export const champion = (rounds: BracketMatch[][]) => rounds[rounds.length - 1]![0]!.winner;
