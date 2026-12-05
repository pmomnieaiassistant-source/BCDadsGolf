// Cross-course and same-course head-to-head scoring (spec §11). Recreational policy, versioned; not a certified WHS rule.
import { allocateStrokes, courseHandicap, playingHandicap, ratingFor } from '../golf/handicap';
import type { HoleSpec, LayoutSnapshot } from '../golf/types';
import { progress, type Comparison, type MatchState } from '../golf/match';
import { pairLayouts, type PairingResult } from './pairing';

export const XC_POLICY = 'press-xc-1' as const;

export interface SideInput { layout: LayoutSnapshot; index: number | null; allowancePct: number }

export interface MatchPlan {
  policy: typeof XC_POLICY;
  pairing: PairingResult;
  handicapA: number | null; handicapB: number | null;
  /** Signed strokes on each side's own holes, allocated over that side's selected holes. */
  strokesA: Record<string, number>; strokesB: Record<string, number>;
  eligible: boolean; problems: string[];
}

/**
 * Plan a match before any score exists. Each side's playing handicap comes from its own layout's rating, allocated over
 * its own selected holes; holes are compared by net-to-par (gross - par - strokes), so different pars stay fair.
 * A side without a rating cannot get strokes: the match is marked ineligible for handicap play (never guessed).
 */
export function planMatch(A: SideInput, B: SideInput): MatchPlan {
  const problems: string[] = [];
  const holesA = A.layout.holes.length as 9 | 18, holesB = B.layout.holes.length as 9 | 18;
  // A tee rated both ways uses the rating that matches how its two-way holes were played (layout.holes carry the round's pars).
  const chA = courseHandicap({ index: A.index, tee: ratingFor(A.layout.tee, A.layout.holes), holesPlayed: holesA });
  const chB = courseHandicap({ index: B.index, tee: ratingFor(B.layout.tee, B.layout.holes), holesPlayed: holesB });
  if (A.layout.tee == null) problems.push(`${A.layout.courseName} has no rating and slope yet.`);
  if (B.layout.tee == null) problems.push(`${B.layout.courseName} has no rating and slope yet.`);
  if (A.index == null || B.index == null) problems.push('Both golfers need a handicap index for a net match.');
  const pA = playingHandicap(chA, A.allowancePct), pB = playingHandicap(chB, B.allowancePct);
  const pairing = pairLayouts(A.layout, B.layout);
  return {
    policy: XC_POLICY, pairing, handicapA: pA, handicapB: pB,
    strokesA: allocateStrokes(pA ?? 0, A.layout.holes), strokesB: allocateStrokes(pB ?? 0, B.layout.holes),
    eligible: problems.length === 0, problems,
  };
}

export interface PairResult { a: HoleSpec; b: HoleSpec; grossA: number | null; grossB: number | null; netToParA: number | null; netToParB: number | null }

/** Compare in the chaser's (or A's) playing order. Gross maps are keyed by each side's own hole ids. */
export function scoreMatch(plan: MatchPlan, grossA: Readonly<Record<string, number | null | undefined>>, grossB: Readonly<Record<string, number | null | undefined>>, order: 'A' | 'B' = 'A'): { rows: PairResult[]; state: MatchState } {
  const ordered = [...plan.pairing.pairs].sort((p, q) => (order === 'A' ? p.a.number - q.a.number : p.b.number - q.b.number));
  const rows: PairResult[] = ordered.map((p) => {
    const ga = grossA[p.a.id] ?? null, gb = grossB[p.b.id] ?? null;
    return {
      a: p.a, b: p.b, grossA: ga, grossB: gb,
      netToParA: ga == null ? null : ga - p.a.par - (plan.strokesA[p.a.id] ?? 0),
      netToParB: gb == null ? null : gb - p.b.par - (plan.strokesB[p.b.id] ?? 0),
    };
  });
  const comps: Comparison[] = rows.map((r) => ({ key: `${r.a.id}|${r.b.id}`, a: r.netToParA, b: r.netToParB }));
  return { rows, state: progress(comps) };
}
