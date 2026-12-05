// Ghost Player (spec §8): play against a past round, yours or a friend's. A ghost is read-only and never a new round.
// The source is chosen once (a specific round, or a seeded draw from a clearly defined pool) and frozen at start,
// with the handicap it had on the day.
// There is always a ghost to play, from the closest match to the furthest (`GhostTier`):
//   same_tees    a round on this course and these tees: hole for hole.
//   other_tees   a round on this course from other tees: hole for hole by number; its handicap is worked out for the
//                tees it played, so the strokes are fair.
//   other_course a round on another course: holes matched by par and difficulty (the cross-course pairing,
//                competition/pairing.ts); its handicap is worked out for that course.
//   simulated    a made-up golfer of a chosen handicap (simulated.ts), labelled as such, never counted anywhere.
import { pairLayouts } from '../competition/pairing';
import { courseHandicap, ratingFor } from '../golf/handicap';
import type { HoleSpec, TeeRating } from '../golf/types';

export interface PastRound {
  id: string;
  ownerId: string;
  ownerName: string;
  playDate: string; // YYYY-MM-DD
  layoutId: string; // the course + tee layout it was played on
  courseId?: string; // the course it was played on (rounds on other tees of the same course share it)
  course?: string; // where, in words: "Harbor Links · Blue"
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
  tier?: GhostTier; // how close a match it is; absent means same_tees (rounds made before tiers)
  course?: string; // where the ghost's round was played, for other tees and other courses
  map?: Record<string, string>; // live hole id -> the hole id it was played on (other tees, other courses)
  /** The tees the ghost played and its holes in this round's order, for its handicap. Absent: these tees. */
  rated?: { tee: TeeRating | null; holes: HoleSpec[] };
  /** A simulated golfer: the score model, the handicap it plays to, and the seed its card was made from. */
  sim?: { model: string; index: number; seed: string };
}

export type GhostTier = 'same_tees' | 'other_tees' | 'other_course' | 'simulated';
export const TIER_LABEL: Record<GhostTier, string> = { same_tees: 'These tees', other_tees: 'Other tees', other_course: 'Other courses', simulated: 'Simulated' };
export const TIER_LINE: Record<GhostTier, string> = {
  same_tees: 'A round on this course and these tees: the closest match.',
  other_tees: 'A round on this course from other tees, hole for hole. Its handicap is worked out for the tees it played, so the strokes stay fair.',
  other_course: 'A round on another course. Each hole here is matched with one of its holes by par and difficulty, and its handicap is worked out for that course.',
  simulated: 'A made-up golfer of the handicap you choose, scoring the way golfers of that handicap usually do on this course. Its card is made when you add it and never changes. It never counts anywhere.',
};

/** The round being set up, as a ghost sees it. */
export interface LiveCard { layoutId: string; courseId: string | null; holes: HoleSpec[]; tee: TeeRating | null }

/** How a past round fits this round: which hole it played for each hole here, and its scores keyed by this round's holes. */
export interface GhostFit { tier: Exclude<GhostTier, 'simulated'>; map: Record<string, string>; gross: Record<string, number>; rated?: { tee: TeeRating | null; holes: HoleSpec[] } }

const byNumber = (hs: readonly HoleSpec[]) => [...hs].sort((a, b) => a.number - b.number);

/** Fit a past round to this round, or say in plain words why it cannot be used. */
export function fitRound(r: PastRound, live: LiveCard): GhostFit | { reason: string } {
  if (r.source === 'total_only') return { reason: 'Only a total was recorded, not each hole.' };
  const fill = (pairs: Array<[HoleSpec, HoleSpec]>, tier: GhostFit['tier']): GhostFit | { reason: string } => {
    const map: Record<string, string> = {}, gross: Record<string, number> = {};
    for (const [h, src] of pairs) {
      const g = r.gross[src.id];
      if (g == null) return { reason: 'Some of the holes it would play here have no score.' };
      map[h.id] = src.id; gross[h.id] = g;
    }
    return tier === 'same_tees' ? { tier, map, gross } : { tier, map, gross, rated: { tee: r.tee, holes: pairs.map(([, src]) => src) } };
  };
  if (r.layoutId === live.layoutId) return fill(live.holes.map((h) => [h, r.holes.find((x) => x.id === h.id) ?? h]), 'same_tees');
  if (live.courseId && r.courseId === live.courseId) {
    const pairs: Array<[HoleSpec, HoleSpec]> = [];
    for (const h of live.holes) { const src = r.holes.find((x) => x.number === h.number); if (!src) return { reason: 'It did not play these hole numbers.' }; pairs.push([h, src]); }
    return fill(pairs, 'other_tees');
  }
  // Another course: the same number of holes, then matched by par and difficulty. A nine here takes the same nine there
  // (front or back) when the ghost played eighteen.
  let src = byNumber(r.holes);
  if (src.length === 18 && live.holes.length === 9) src = live.holes.every((h) => h.number > 9) ? src.slice(9) : src.slice(0, 9);
  if (src.length !== live.holes.length || ![9, 18].includes(src.length)) return { reason: `It was ${r.holes.length} holes and this round is ${live.holes.length}.` };
  const pairing = pairLayouts({ layoutId: live.layoutId, version: 1, holes: live.holes }, { layoutId: r.layoutId, version: 1, holes: src });
  const byLive = new Map(pairing.pairs.map((p) => [p.a.id, p.b]));
  return fill(live.holes.map((h) => [h, byLive.get(h.id)!]), 'other_course');
}

/**
 * A ghost's course handicap in this round. On these tees: as for anyone here. From other tees or another course:
 * its course handicap for the tees it played (over the holes it plays here), plus the par of those holes minus the
 * par here, so its strokes stay fair against par here. Example: index 10 on a 70.1 / 120 / par 72 tee gives 9; its
 * holes are par 72 and these are par 71, so it gets 9 + 72 - 71 = 10. No rating or no index: no handicap.
 */
export function ghostCourseHandicap(g: Pick<GhostSource, 'rated'> | undefined, index: number | null, liveTee: TeeRating | null, liveHoles: readonly HoleSpec[]): number | null {
  const n = liveHoles.length === 9 ? 9 : 18;
  if (!g?.rated) return courseHandicap({ index, tee: ratingFor(liveTee, liveHoles), holesPlayed: n });
  const ch = courseHandicap({ index, tee: ratingFor(g.rated.tee, g.rated.holes), holesPlayed: n });
  const par = (hs: readonly HoleSpec[]) => hs.reduce((a, h) => a + h.par, 0);
  return ch == null ? null : ch + par(g.rated.holes) - par(liveHoles);
}

export class GhostError extends Error {}

/**
 * Which past rounds can be a ghost here at this closeness of match, and why the others cannot (shown to the golfer,
 * never silently hidden). Rounds that fit a closer match are left out of a further one.
 */
export function eligiblePool(rounds: readonly PastRound[], q: { requester: string; owner: string; live: LiveCard; tier?: GhostFit['tier'] }) {
  const tier = q.tier ?? 'same_tees';
  const eligible: PastRound[] = [];
  const excluded: Array<{ id: string; reason: string }> = [];
  for (const r of rounds) {
    if (r.ownerId !== q.owner || tierOf(r, q.live) !== tier) continue;
    const fit = r.ownerId !== q.requester && !r.shareable ? { reason: 'Not shared by its owner.' } : fitRound(r, q.live);
    if ('reason' in fit) excluded.push({ id: r.id, reason: fit.reason }); else eligible.push(r);
  }
  return { eligible, excluded };
}

/** Where a past round sits relative to this round: these tees, other tees here, or another course. */
export function tierOf(r: Pick<PastRound, 'layoutId' | 'courseId'>, live: LiveCard): GhostFit['tier'] {
  return r.layoutId === live.layoutId ? 'same_tees' : live.courseId && r.courseId === live.courseId ? 'other_tees' : 'other_course';
}

/** How many usable rounds there are at each closeness of match (for the choice on the ghost sheet). */
export function tierCounts(rounds: readonly PastRound[], requester: string, live: LiveCard): Record<GhostFit['tier'], number> {
  const out = { same_tees: 0, other_tees: 0, other_course: 0 };
  for (const r of rounds) {
    if (r.ownerId !== requester && !r.shareable) continue;
    if (!('reason' in fitRound(r, live))) out[tierOf(r, live)]++;
  }
  return out;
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
export function chooseGhost(pool: readonly PastRound[], policy: GhostPolicy, seed: string, liveHoles: readonly HoleSpec[], strokes = 0, live?: LiveCard): GhostSource {
  const extra = checkGhostStrokes(strokes);
  const cands = candidates(pool, policy, liveHoles.map((h) => h.id));
  if (!cands.length) throw new GhostError(policy.kind === 'specific' ? 'That round cannot be used as a ghost here.' : 'No past round fits. Try a different course or play without a ghost.');
  const pick = cands[pickWeighted(drawWeights(cands, policy), mulberry32(hash32(seed))())]!;
  const fit = fitRound(pick, live ?? { layoutId: pick.layoutId, courseId: null, holes: [...liveHoles], tee: null });
  if ('reason' in fit) throw new GhostError(fit.reason === 'Some of the holes it would play here have no score.' ? 'That round does not cover every hole of this round.' : fit.reason);
  const away = fit.tier !== 'same_tees';
  return Object.freeze({
    roundId: pick.id, ownerId: pick.ownerId, ownerName: pick.ownerName, playDate: pick.playDate, indexAtPlay: pick.indexAtPlay,
    gross: Object.freeze(fit.gross), policy, seed, candidates: cands.map((c) => c.id), source: pick.source, ...(extra ? { strokes: extra } : {}),
    ...(away ? { tier: fit.tier, map: fit.map, rated: fit.rated, ...(pick.course ? { course: pick.course } : {}) } : {}),
  }) as GhostSource;
}

/** "Kev · Jul 17, 2025" */
export function ghostLabel(g: Pick<GhostSource, 'ownerName' | 'playDate'> & Partial<Pick<GhostSource, 'sim'>>) {
  if (g.sim) return `Simulated · ${g.sim.index < 0 ? `+${Math.abs(g.sim.index).toFixed(1)}` : g.sim.index.toFixed(1)}`;
  const [y, m, d] = g.playDate.split('-').map(Number);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][(m ?? 1) - 1];
  return `${g.ownerName} · ${mon} ${d}, ${y}`;
}
