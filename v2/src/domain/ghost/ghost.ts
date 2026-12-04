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
  | { kind: 'random_best_recorded'; n: number }; // one of the n rounds with the most optional stats recorded (never "best scores")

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

/** The candidate list for a policy, in a fixed order that does not depend on scores. */
export function candidates(pool: readonly PastRound[], policy: GhostPolicy): PastRound[] {
  const byDate = [...pool].sort((a, b) => b.playDate.localeCompare(a.playDate) || a.id.localeCompare(b.id));
  if (policy.kind === 'specific') return byDate.filter((r) => r.id === policy.roundId);
  if (policy.kind === 'random_recent') return byDate.slice(0, Math.max(1, policy.n));
  return [...byDate].sort((a, b) => b.statsCoverage - a.statsCoverage || b.playDate.localeCompare(a.playDate) || a.id.localeCompare(b.id)).slice(0, Math.max(1, policy.n));
}

/**
 * Choose once and freeze. The seed is made by the caller once per round (and stored), so asking again with the same
 * seed gives the same round: there is no reroll after seeing scores.
 */
export function chooseGhost(pool: readonly PastRound[], policy: GhostPolicy, seed: string, liveHoles: readonly HoleSpec[]): GhostSource {
  const cands = candidates(pool, policy);
  if (!cands.length) throw new GhostError(policy.kind === 'specific' ? 'That round cannot be used as a ghost here.' : 'No past round fits. Try a different course or play without a ghost.');
  const pick = cands[Math.floor(mulberry32(hash32(seed))() * cands.length)]!;
  const gross: Record<string, number> = {};
  for (const h of liveHoles) {
    const g = pick.gross[h.id];
    if (g == null) throw new GhostError('That round does not cover every hole of this round.');
    gross[h.id] = g;
  }
  return Object.freeze({ roundId: pick.id, ownerId: pick.ownerId, ownerName: pick.ownerName, playDate: pick.playDate, indexAtPlay: pick.indexAtPlay, gross: Object.freeze(gross), policy, seed, candidates: cands.map((c) => c.id) }) as GhostSource;
}

/** "Kev · Jul 17, 2025" */
export function ghostLabel(g: Pick<GhostSource, 'ownerName' | 'playDate'>) {
  const [y, m, d] = g.playDate.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1];
  return `${g.ownerName} · ${mon} ${d}, ${y}`;
}
