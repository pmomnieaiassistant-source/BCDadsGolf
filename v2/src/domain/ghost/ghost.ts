// Ghost Player (spec §8): play against a past round, yours or a friend's. A ghost is read-only and never a new round.
// The source is chosen once (a specific round, or a seeded draw from a clearly defined pool) and frozen at start,
// with the handicap it had on the day. Simulated golfers are a separate, gated feature and are not here.
import type { HoleSpec, TeeRating } from '../golf/types';

export interface PastRound {
  id: string;
  ownerId: string;
  ownerName: string;
  playDate: string; // YYYY-MM-DD
  layoutId: string; // the course + tee layout it was played on
  tee: TeeRating | null;
  holes: HoleSpec[]; // holes played, in order
  indexAtPlay: number | null; // handicap index on the day (never today's)
  gross: Record<string, number | null>; // actual hole scores; total-only imports have none
  statsCoverage: number; // 0..1 share of holes with optional stats (putts, tee, green): a score-independent quality measure
  source: 'app' | 'import_holes' | 'total_only';
  shareable: boolean; // the owner lets club members use it as a ghost
}

export type GhostPolicy =
  | { kind: 'specific'; roundId: string }
  | { kind: 'random_recent'; n: number } // one of the owner's n most recent eligible rounds
  | { kind: 'random_best_recorded'; n: number } // one of the n rounds with the most optional stats recorded (not the best scores)
  | { kind: 'random_best_scores'; n: number; of: number } // one of the n lowest totals for these holes among the `of` most recent
  | { kind: 'weighted_recent'; n: number }; // one of the n most recent; a round with more detail recorded is more likely

/** Plain words for each way of choosing, shown before the draw. */
export const POLICY_LABEL: Record<GhostPolicy['kind'], string> = {
  specific: 'Choose one',
  random_recent: 'Random recent',
  random_best_recorded: 'Random, most detail',
  random_best_scores: 'Random, best recent',
  weighted_recent: 'Random, detail counts more',
};

/** The policy for a choice on the ghost sheet. "Best recent" picks among the n best of the last 20. */
export function policyFor(kind: GhostPolicy['kind'], n: number, roundId = ''): GhostPolicy {
  if (kind === 'specific') return { kind, roundId };
  if (kind === 'random_best_scores') return { kind, n, of: 20 };
  return { kind, n };
}

/** One sentence saying what a draw is made from, before it is made. */
export function describeDraw(policy: GhostPolicy, count: number): string {
  if (!count) return 'No round fits.';
  const of = count === 1 ? 'the' : `one of ${count}`;
  switch (policy.kind) {
    case 'specific': return '';
    case 'random_recent': return `${count === 1 ? 'The most recent round' : `One of the ${count} most recent rounds`}, drawn once.`;
    case 'random_best_recorded': return `${of === 'the' ? 'The round' : `One of the ${count} rounds`} with the most detail recorded (not the best scores), drawn once.`;
    case 'random_best_scores': return `${count === 1 ? 'The best' : `One of the ${count} best`} totals for these holes from the last ${policy.of} rounds, drawn once.`;
    case 'weighted_recent': return `${count === 1 ? 'The most recent round' : `One of the ${count} most recent rounds`}; a round with more detail recorded is more likely. Drawn once.`;
  }
}

/** Extra strokes the ghost gets (or gives, if negative) on top of its course handicap that day. */
export const GHOST_STROKES_MAX = 18;

export interface GhostSource {
  roundId: string;
  ownerId: string;
  ownerName: string;
  playDate: string;
  indexAtPlay: number | null;
  gross: Record<string, number>; // keyed by the LIVE round's hole ids
  policy: GhostPolicy;
  seed: string;
  candidates: string[]; // the pool the draw was made from, kept privately for audit
  source?: PastRound['source']; // where the past round came from (an app round, or one added hole by hole)
  strokes?: number; // agreed extra strokes for the ghost (negative: fewer), frozen at tee off; 0 when absent
}

export class GhostError extends Error {}

/** Which past rounds can be a ghost here, and why the others cannot (shown to the golfer, never silently hidden). */
export function eligiblePool(rounds: readonly PastRound[], q: { requester: string; owner: string; layoutId: string; holeIds: readonly string[] }) {
  const eligible: PastRound[] = [];
  const excluded: Array<{ id: string; reason: string }> = [];
  for (const r of rounds) {
    if (r.ownerId !== q.owner) continue;
    const why =
      r.ownerId !== q.requester && !r.shareable ? 'Not shared by its owner.'
      : r.source === 'total_only' ? 'Only a total was recorded, not each hole.'
      : r.layoutId !== q.layoutId ? 'Played on a different course or tees.'
      : q.holeIds.some((id) => r.gross[id] == null) ? 'Some of these holes have no score.'
      : null;
    if (why) excluded.push({ id: r.id, reason: why }); else eligible.push(r);
  }
  return { eligible, excluded };
}

// Small, well-known deterministic PRNG so a draw can be replayed exactly from its seed.
function hash32(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
function mulberry32(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const size = (n: number) => Math.max(1, Math.min(50, Math.floor(Number.isFinite(n) ? n : 1)));
const totalFor = (r: PastRound, holeIds: readonly string[] | null) =>
  (holeIds ?? Object.keys(r.gross)).reduce((s, id) => s + (r.gross[id] ?? 0), 0);

/**
 * The candidate list for a policy, in a fixed order. Only "best recent" looks at scores, and it is named that way to
 * the golfer. `holeIds` are the live round's holes (the totals compared are for those holes only).
 */
export function candidates(pool: readonly PastRound[], policy: GhostPolicy, holeIds: readonly string[] | null = null): PastRound[] {
  const byDate = [...pool].sort((a, b) => b.playDate.localeCompare(a.playDate) || a.id.localeCompare(b.id));
  switch (policy.kind) {
    case 'specific': return byDate.filter((r) => r.id === policy.roundId);
    case 'random_recent':
    case 'weighted_recent': return byDate.slice(0, size(policy.n));
    case 'random_best_scores': {
      const recent = byDate.slice(0, size(Math.max(policy.of, policy.n)));
      const rank = new Map(recent.map((r, i) => [r.id, i]));
      return [...recent].sort((a, b) => totalFor(a, holeIds) - totalFor(b, holeIds) || rank.get(a.id)! - rank.get(b.id)!).slice(0, size(policy.n));
    }
    case 'random_best_recorded':
      return [...byDate].sort((a, b) => b.statsCoverage - a.statsCoverage || b.playDate.localeCompare(a.playDate) || a.id.localeCompare(b.id)).slice(0, size(policy.n));
  }
}

/** How likely each candidate is to be drawn (they add up to 1). Even, except "detail counts more": 1 + 3 x coverage. */
export function drawWeights(cands: readonly PastRound[], policy: GhostPolicy): number[] {
  const w = cands.map((r) => (policy.kind === 'weighted_recent' ? 1 + 3 * Math.max(0, Math.min(1, r.statsCoverage)) : 1));
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

/** Pick an index from weights with one number in [0, 1). */
export function pickWeighted(weights: readonly number[], u: number): number {
  let acc = 0;
  for (let i = 0; i < weights.length; i++) { acc += weights[i]!; if (u < acc) return i; }
  return weights.length - 1;
}

/** Check agreed extra strokes for a ghost: a whole number from -18 to 18. */
export function checkGhostStrokes(v: unknown): number {
  const n = v == null || v === '' ? 0 : Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > GHOST_STROKES_MAX) throw new GhostError(`Extra strokes for a ghost are a whole number from -${GHOST_STROKES_MAX} to ${GHOST_STROKES_MAX}.`);
  return n;
}

/**
 * Choose once and freeze. The seed is made by the caller once per round (and stored), so asking again with the same
 * seed gives the same round: there is no reroll after seeing scores.
 */
export function chooseGhost(pool: readonly PastRound[], policy: GhostPolicy, seed: string, liveHoles: readonly HoleSpec[], strokes = 0): GhostSource {
  const extra = checkGhostStrokes(strokes);
  const cands = candidates(pool, policy, liveHoles.map((h) => h.id));
  if (!cands.length) throw new GhostError(policy.kind === 'specific' ? 'That round cannot be used as a ghost here.' : 'No past round fits. Try a different course or play without a ghost.');
  const pick = cands[pickWeighted(drawWeights(cands, policy), mulberry32(hash32(seed))())]!;
  const gross: Record<string, number> = {};
  for (const h of liveHoles) {
    const g = pick.gross[h.id];
    if (g == null) throw new GhostError('That round does not cover every hole of this round.');
    gross[h.id] = g;
  }
  return Object.freeze({ roundId: pick.id, ownerId: pick.ownerId, ownerName: pick.ownerName, playDate: pick.playDate, indexAtPlay: pick.indexAtPlay, gross: Object.freeze(gross), policy, seed, candidates: cands.map((c) => c.id), source: pick.source, ...(extra ? { strokes: extra } : {}) }) as GhostSource;
}

/** "Kev · Jul 17, 2025" */
export function ghostLabel(g: Pick<GhostSource, 'ownerName' | 'playDate'>) {
  const [y, m, d] = g.playDate.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1];
  return `${g.ownerName} · ${mon} ${d}, ${y}`;
}
