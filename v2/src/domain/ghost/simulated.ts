// A simulated golfer as a ghost (asked for by the owner, 2026-12-05): a made-up opponent of a chosen handicap index
// for when no past round fits, or just for practice. Its whole card is made once, at tee off, from a seed and the
// stated score model (press-sim-1 in competition/fairness.ts: typical score from the course rating and slope, strokes
// over par on the hardest holes, each hole a stroke either way now and then). It never sees or adapts to anyone's
// scores, is always labelled "Simulated", and, like every ghost, never counts in anyone's handicap, statistics or
// results. It is not a real round, not anyone's round, and not a real professional.
import { seeded, simulateRound, SIM_MODEL } from '../competition/fairness';
import { isIndex, ratingFor } from '../golf/handicap';
import type { TeeRating } from '../golf/types';
import { GhostError, type GhostSource, type LiveCard } from './ghost';

/** The highest hole score a simulated card can hold (the server refuses anything above it). */
export const SIM_MAX_GROSS = 15;

/**
 * Make a simulated golfer's card for this round. A course without a rating is treated as rated at its par with an
 * average slope (113), so the golfer plays to par plus its handicap.
 */
export function simulatedGhost(live: LiveCard, index: number, seed: string, playDate: string): GhostSource {
  if (!isIndex(index)) throw new GhostError('A handicap index is a number from +10.0 to 54.0.');
  const par = live.holes.reduce((a, h) => a + h.par, 0);
  const n = live.holes.length === 9 ? 9 : 18;
  const tee: TeeRating = ratingFor(live.tee, live.holes) ?? { teeId: 'none', name: 'Par', holes: n, rating: par, slope: 113, par };
  const raw = simulateRound({ layoutId: live.layoutId, version: 1, courseName: '', holes: live.holes, tee }, index, seeded(`${SIM_MODEL}:${seed}`));
  const gross = Object.fromEntries(live.holes.map((h) => [h.id, Math.min(SIM_MAX_GROSS, raw[h.id]!)]));
  return Object.freeze({
    roundId: '', ownerId: '', ownerName: 'Simulated', playDate, indexAtPlay: index, gross: Object.freeze(gross),
    policy: { kind: 'specific', roundId: '' }, seed, candidates: [], tier: 'simulated', sim: { model: SIM_MODEL, index, seed },
  }) as GhostSource;
}
