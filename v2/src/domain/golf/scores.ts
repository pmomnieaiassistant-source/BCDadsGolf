// Scores and round summaries. A gross score is the canonical fact; everything else is derived or optional.
import type { HoleScore, HoleSpec, TeeDirection, TeeOutcome } from './types';

export const isGross = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 99;

export function emptyScore(holeId: string): HoleScore {
  return {
    holeId, gross: null, putts: null, penalties: null, bunkerShots: null,
    teeDirection: 'unknown', teeOutcome: 'unknown', gir: { value: null, source: 'unknown' }, revision: 0,
  };
}

const TEE_DIR: TeeDirection[] = ['left', 'center', 'right', 'unknown', 'na'];
const TEE_OUT: TeeOutcome[] = ['fairway', 'rough', 'bunker', 'ob', 'water', 'other', 'unknown', 'na'];
const optInt = (v: unknown, max: number) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max);

/** Validate a score patch from the UI or a server command. Throws with a plain message; never coerces. */
export function validateScorePatch(p: Partial<HoleScore>, hole: HoleSpec): Partial<HoleScore> {
  const out: Partial<HoleScore> = {};
  if ('gross' in p) { if (p.gross !== null && !isGross(p.gross)) throw new Error('A score must be a whole number from 1 to 99.'); out.gross = p.gross ?? null; }
  if ('putts' in p) { if (!optInt(p.putts, 20)) throw new Error('Putts must be 0 to 20, or blank.'); out.putts = p.putts ?? null; }
  if ('penalties' in p) { if (!optInt(p.penalties, 20)) throw new Error('Penalty strokes must be 0 to 20, or blank.'); out.penalties = p.penalties ?? null; }
  if ('bunkerShots' in p) { if (!optInt(p.bunkerShots, 20)) throw new Error('Bunker shots must be 0 to 20, or blank.'); out.bunkerShots = p.bunkerShots ?? null; }
  if ('teeDirection' in p) {
    if (!TEE_DIR.includes(p.teeDirection!)) throw new Error('Unknown tee shot direction.');
    out.teeDirection = hole.par === 3 ? 'na' : p.teeDirection!;
  }
  if ('teeOutcome' in p) { if (!TEE_OUT.includes(p.teeOutcome!)) throw new Error('Unknown tee shot result.'); out.teeOutcome = p.teeOutcome!; }
  if ('gir' in p) {
    const g = p.gir!;
    if (!(g.value === null || typeof g.value === 'boolean')) throw new Error('Green in regulation must be yes, no or unknown.');
    out.gir = { value: g.value, source: g.value === null ? 'unknown' : 'explicit' };
  }
  // Internal consistency: putts and penalties are part of the gross, so they cannot exceed it.
  const merged = { ...p } as Partial<HoleScore>;
  if (merged.gross != null && merged.putts != null && merged.putts >= merged.gross + 1) throw new Error('Putts cannot be more than the score.');
  return out;
}

/**
 * Green in regulation. Explicit answers win. Otherwise derived only when gross and putts are both known:
 * strokes to reach the green = gross - putts; GIR when that is <= par - 2. Penalties are inside gross, so
 * a penalty that cost a stroke correctly pushes this toward "no". A fringe putt can fool this, which is why
 * an explicit answer always overrides.
 */
export function girOf(s: HoleScore | undefined, par: number): { value: boolean | null; source: 'explicit' | 'derived' | 'unknown' } {
  if (!s) return { value: null, source: 'unknown' };
  if (s.gir.source === 'explicit') return s.gir;
  if (s.gross != null && s.putts != null) return { value: s.gross - s.putts <= par - 2, source: 'derived' };
  return { value: null, source: 'unknown' };
}

export type ScoreMark = 'albatross' | 'eagle' | 'birdie' | 'par' | 'bogey' | 'double' | 'worse';
export function markOf(gross: number, par: number): ScoreMark {
  const d = gross - par;
  if (d <= -3) return 'albatross';
  if (d === -2) return 'eagle';
  if (d === -1) return 'birdie';
  if (d === 0) return 'par';
  if (d === 1) return 'bogey';
  if (d === 2) return 'double';
  return 'worse';
}

export interface RoundSummary {
  holes: number; // holes in the layout
  played: number; // holes with a gross
  gross: number; // sum of known gross
  parPlayed: number; // par of the holes with a gross (and resolved par)
  toPar: number | null; // gross - parPlayed over resolved holes; null when nothing played
  complete: boolean;
  out: number | null; in: number | null; // OUT/IN only when every hole of that nine is in the layout and scored
  putts: { total: number; holes: number };
  fairways: { hit: number; chances: number };
  gir: { hit: number; known: number };
}

/** Summary for one participant. `unresolved` hole ids (two-way holes without a choice) are left out of to-par. */
export function summarize(holes: readonly HoleSpec[], scores: Readonly<Record<string, HoleScore | undefined>>, unresolved: readonly string[] = []): RoundSummary {
  let played = 0, gross = 0, parPlayed = 0, puttsT = 0, puttsH = 0, fwHit = 0, fwChances = 0, girHit = 0, girKnown = 0, toParGross = 0;
  for (const h of holes) {
    const s = scores[h.id];
    if (!s || s.gross == null) continue;
    played++; gross += s.gross;
    if (!unresolved.includes(h.id)) { parPlayed += h.par; toParGross += s.gross; }
    if (s.putts != null) { puttsT += s.putts; puttsH++; }
    // A tee shot into a bunker, out of bounds or a hazard on a par 4 or 5 is a missed fairway, even with no direction.
    const trouble = s.teeOutcome === 'bunker' || s.teeOutcome === 'ob' || s.teeOutcome === 'water';
    if (h.par >= 4 && ((s.teeDirection !== 'unknown' && s.teeDirection !== 'na') || trouble)) { fwChances++; if (s.teeDirection === 'center' && !trouble) fwHit++; }
    const g = girOf(s, h.par);
    if (g.value !== null) { girKnown++; if (g.value) girHit++; }
  }
  const nine = (front: boolean) => {
    const hs = holes.filter((h) => (front ? h.number <= 9 : h.number >= 10));
    if (hs.length !== 9 || hs.some((h) => scores[h.id]?.gross == null)) return null;
    return hs.reduce((a, h) => a + (scores[h.id]!.gross as number), 0);
  };
  return {
    holes: holes.length, played, gross, parPlayed,
    toPar: played && parPlayed ? toParGross - parPlayed : null,
    complete: played === holes.length && holes.length > 0,
    out: nine(true), in: nine(false),
    putts: { total: puttsT, holes: puttsH },
    fairways: { hit: fwHit, chances: fwChances },
    gir: { hit: girHit, known: girKnown },
  };
}

export const toParText = (n: number | null) => (n === null ? '—' : n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);

/** Common one-tap gross choices for a hole: par-1 .. par+3, clamped to 1. */
export function quickScores(par: number): number[] {
  const out: number[] = [];
  for (let g = par - 1; g <= par + 3; g++) if (g >= 1) out.push(g);
  return out;
}
