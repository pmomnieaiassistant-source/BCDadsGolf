// Handicap arithmetic. Versioned: a policy id travels with every competition so old results can be replayed exactly.
import type { HoleSpec, TeeRating } from './types';

export const HANDICAP_POLICY = 'press-hcp-1' as const;

/** Round to the nearest whole number, .5 upward (towards +infinity), the same as V1 and its database: 2.5 -> 3, -2.5 -> -2. */
export const roundHalfUp = (x: number): number => Math.floor(x + 0.5);

export const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -10 && v <= 54;

export interface CourseHandicapInput {
  index: number | null;
  tee: TeeRating | null;
  /** How many holes are being played. A 9-hole round on an 18-hole rating uses half of the 18-hole course handicap. */
  holesPlayed: 9 | 18;
}

/**
 * Course handicap = index x slope / 113 + (course rating - par).
 * - A genuine 9-hole rating (tee.holes = 9) uses half the index against the 9-hole figures.
 * - Nine holes played on an 18-hole rating take half of the unrounded 18-hole value (recreational policy, documented;
 *   official 9-hole play should use a real 9-hole rating instead).
 * Returns null when there is no index or no rating: that golfer plays without strokes.
 */
export function courseHandicap({ index, tee, holesPlayed }: CourseHandicapInput): number | null {
  if (index === null || !isIndex(index) || !tee) return null;
  if (!(tee.slope >= 55 && tee.slope <= 155) || !Number.isFinite(tee.rating) || !Number.isFinite(tee.par)) return null;
  if (tee.holes === 9) {
    if (holesPlayed !== 9) return null; // a 9-hole rating cannot rate 18 holes
    return roundHalfUp((index / 2) * (tee.slope / 113) + (tee.rating - tee.par));
  }
  const full = index * (tee.slope / 113) + (tee.rating - tee.par);
  return roundHalfUp(holesPlayed === 9 ? full / 2 : full);
}

/**
 * The rating that applies to the holes being played, after this round's par choices. A tee with a second rating for
 * its two-way holes uses it only when every two-way hole being played is set to its longer par; otherwise (some
 * short, or none being played) the normal rating. Must agree with press.rating_for() in the database.
 */
export function ratingFor(tee: TeeRating | null, played: readonly HoleSpec[]): TeeRating | null {
  if (!tee || !tee.long) return tee;
  const twoWay = played.filter((h) => h.altPar != null);
  if (!twoWay.length || !twoWay.every((h) => h.par === h.altPar)) return tee;
  return { ...tee, rating: tee.long.rating, slope: tee.long.slope, par: tee.long.par };
}

/** Two-way holes being played that still need a choice before tee off, because the choice changes the rating. */
export function parChoicesNeeded(tee: TeeRating | null, played: readonly HoleSpec[], unresolved: readonly string[]): HoleSpec[] {
  if (!tee?.long) return [];
  return played.filter((h) => h.altPar != null && unresolved.includes(h.id));
}

/** Playing handicap: course handicap x allowance %, rounded. Allowance 0..100. */
export function playingHandicap(ch: number | null, allowancePct: number): number | null {
  if (ch === null) return null;
  const pct = Math.max(0, Math.min(100, allowancePct));
  return roundHalfUp((ch * pct) / 100);
}

/**
 * Spread signed strokes over the selected holes by stroke index *rank within those holes* (so a back nine with
 * indexes 2,4,6,... ranks 2 first). Positive strokes land hardest-first and wrap when there are more strokes than holes.
 * Negative strokes (a plus handicap giving strokes back) are taken from the easiest holes first.
 * Returns { holeId: signedStrokes } with every selected hole present. Sum always equals n.
 */
export function allocateStrokes(n: number, holes: readonly HoleSpec[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const h of holes) out[h.id] = 0;
  const count = holes.length;
  if (!count || !Number.isInteger(n) || n === 0) return out;
  // Ties on SI (should not happen on a valid card) break on printed number, then id, so the result is deterministic.
  const hardestFirst = [...holes].sort((a, b) => a.si - b.si || a.number - b.number || a.id.localeCompare(b.id));
  const abs = Math.abs(n), each = Math.floor(abs / count), extra = abs % count;
  const sign = n > 0 ? 1 : -1;
  const order = n > 0 ? hardestFirst : [...hardestFirst].reverse();
  order.forEach((h, rank) => { out[h.id] = sign * (each + (rank < extra ? 1 : 0)); });
  for (const k of Object.keys(out)) if (Object.is(out[k], -0)) out[k] = 0;
  return out;
}

export interface StrokeSubject { id: string; playingHandicap: number | null }

/**
 * Same-course relative strokes (traditional match play / skins): everyone measured from the lowest playing handicap.
 * Missing handicaps count as 0. Returns totals and per-hole allocation.
 */
export function relativeStrokes(subjects: readonly StrokeSubject[], holes: readonly HoleSpec[]) {
  const base = subjects.length ? Math.min(...subjects.map((s) => s.playingHandicap ?? 0)) : 0;
  const total: Record<string, number> = {};
  const perHole: Record<string, Record<string, number>> = {};
  for (const s of subjects) {
    total[s.id] = (s.playingHandicap ?? 0) - base;
    perHole[s.id] = allocateStrokes(total[s.id]!, holes);
  }
  return { total, perHole };
}

/** Full (non-relative) strokes per subject: used by stableford, stroke play net and cross-course. */
export function absoluteStrokes(subjects: readonly StrokeSubject[], holes: readonly HoleSpec[]) {
  const total: Record<string, number> = {};
  const perHole: Record<string, Record<string, number>> = {};
  for (const s of subjects) {
    total[s.id] = s.playingHandicap ?? 0;
    perHole[s.id] = allocateStrokes(total[s.id]!, holes);
  }
  return { total, perHole };
}

/** Plain-words handicap label: plus handicaps are shown with a +, e.g. index -1.5 -> "+1.5". */
export function indexLabel(index: number | null): string {
  if (index === null) return 'No handicap';
  if (index < 0) return `+${Math.abs(index).toFixed(1)}`;
  return index.toFixed(1);
}
