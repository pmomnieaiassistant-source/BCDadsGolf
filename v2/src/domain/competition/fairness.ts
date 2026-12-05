// Fairness simulation for head-to-head net matches, same course or across courses (spec §11; Phase 2 brief).
// It plays thousands of made-up matches through the real pairing and scoring code (planMatch, scoreMatch) and reports
// how often each side wins. It is a check on our own recreational policy (XC_POLICY), with a simple, stated score
// model; it is not a validation of anything by the WHS or any golf body, and must never be described as one.
// Everything is seeded, so a report can be reproduced exactly from its inputs (kept in the report).
import { allocateStrokes } from '../golf/handicap';
import type { LayoutSnapshot } from '../golf/types';
import { planMatch, scoreMatch, XC_POLICY } from './crossCourse';

/** The score model. Change it only with a new name, so old reports stay reproducible. */
export const SIM_MODEL = 'press-sim-1' as const;

function hash32(s: string) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
/** A small seeded random source (mulberry32): the same seed gives the same numbers. */
export function seeded(seed: string) {
  let a = hash32(seed);
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * One made-up round (press-sim-1). A golfer's typical score is their index plus 2.5 (scores sit above the index on
 * average), scaled by the slope, on top of the course rating; the round moves up or down by -4..4 strokes (more
 * often near 0); the strokes over par fall on the hardest holes first (stroke index), and each hole then varies by
 * one stroke either way (one hole in five each way). A score is never below 1.
 */
export function simulateRound(layout: LayoutSnapshot, index: number, rand: () => number): Record<string, number> {
  const tee = layout.tee!;
  const n = layout.holes.length;
  const scale = n === tee.holes ? 1 : n / tee.holes;
  const typical = ((index + 2.5) * tee.slope / 113 + tee.rating - tee.par) * scale;
  const shift = Math.round((rand() + rand() - 1) * 4); // triangular, -4..4
  const over = allocateStrokes(Math.round(typical) + shift, layout.holes);
  const out: Record<string, number> = {};
  for (const h of layout.holes) {
    const u = rand();
    const e = u < 0.2 ? -1 : u >= 0.8 ? 1 : 0;
    out[h.id] = Math.max(1, h.par + (over[h.id] ?? 0) + e);
  }
  return out;
}

export interface FairnessConfig {
  seed: string;
  matches: number; // up to 100,000
  indexes: number[]; // the handicap indexes golfers are drawn from (each side independently)
  layouts: LayoutSnapshot[]; // the courses each side is drawn from (each side independently); rated tees only
  allowancePct: number;
  sameCourse?: boolean; // both sides on the same layout
}

export interface Tally { matches: number; a: number; b: number; halved: number }
export interface FairnessReport {
  policy: typeof XC_POLICY; model: typeof SIM_MODEL; config: FairnessConfig;
  played: number; skipped: number; // skipped: the pair could not be planned (unrated, or different lengths)
  sides: Tally; // A against B: with sides drawn the same way, a fair policy gives A about half
  weaker: { matches: number; won: number; halved: number }; // the higher index against the lower (equal indexes left out)
  byGap: Record<string, { matches: number; weakerWon: number; halved: number }>; // by index gap: 0-4.9, 5-9.9, 10-14.9, 15+
  byCourses: Record<string, Tally>; // "courseA | courseB" (A's course first)
}

const GAPS = ['0-4.9', '5-9.9', '10-14.9', '15+'] as const;
const gapOf = (g: number) => (g < 5 ? GAPS[0] : g < 10 ? GAPS[1] : g < 15 ? GAPS[2] : GAPS[3]);

export function simulateFairness(cfg: FairnessConfig): FairnessReport {
  if (!(Number.isInteger(cfg.matches) && cfg.matches > 0 && cfg.matches <= 100_000)) throw new Error('Matches: 1 to 100,000.');
  if (!cfg.indexes.length || !cfg.layouts.length) throw new Error('Give at least one index and one course.');
  const rand = seeded(`${SIM_MODEL}:${cfg.seed}`);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const r: FairnessReport = {
    policy: XC_POLICY, model: SIM_MODEL, config: { ...cfg, indexes: [...cfg.indexes], layouts: cfg.layouts.map((l) => ({ ...l })) },
    played: 0, skipped: 0, sides: { matches: 0, a: 0, b: 0, halved: 0 }, weaker: { matches: 0, won: 0, halved: 0 },
    byGap: Object.fromEntries(GAPS.map((g) => [g, { matches: 0, weakerWon: 0, halved: 0 }])), byCourses: {},
  };
  for (let i = 0; i < cfg.matches; i++) {
    const ia = pick(cfg.indexes), ib = pick(cfg.indexes);
    const la = pick(cfg.layouts), lb = cfg.sameCourse ? la : pick(cfg.layouts);
    if (!la.tee || !lb.tee || la.holes.length !== lb.holes.length) { r.skipped++; continue; }
    const plan = planMatch({ layout: la, index: ia, allowancePct: cfg.allowancePct }, { layout: lb, index: ib, allowancePct: cfg.allowancePct });
    if (!plan.eligible) { r.skipped++; continue; }
    const st = scoreMatch(plan, simulateRound(la, ia, rand), simulateRound(lb, ib, rand)).state;
    const w = st.lead > 0 ? 'a' : st.lead < 0 ? 'b' : 'halved';
    r.played++;
    r.sides.matches++; r.sides[w]++;
    const key = `${la.courseName} | ${lb.courseName}`;
    const c = (r.byCourses[key] ??= { matches: 0, a: 0, b: 0, halved: 0 }); c.matches++; c[w]++;
    if (ia !== ib) {
      const weakerIsA = ia > ib;
      const g = r.byGap[gapOf(Math.abs(ia - ib))]!;
      r.weaker.matches++; g.matches++;
      if (w === 'halved') { r.weaker.halved++; g.halved++; }
      else if ((w === 'a') === weakerIsA) { r.weaker.won++; g.weakerWon++; }
    }
  }
  return r;
}

/** Share of decided-or-halved matches a side won, with a halve counted as half. */
export const share = (won: number, halved: number, matches: number) => (matches ? (won + halved / 2) / matches : 0);

/** A plain-text summary for the status document and the job log. */
export function describeReport(r: FairnessReport): string[] {
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  const lines = [
    `Policy ${r.policy}, score model ${r.model}, seed "${r.config.seed}", ${r.played} matches played (${r.skipped} could not be paired), allowance ${r.config.allowancePct}%.`,
    `Side A: ${pct(share(r.sides.a, r.sides.halved, r.sides.matches))} (halves count half). Halved: ${pct(r.sides.halved / Math.max(1, r.sides.matches))}.`,
    `Higher index against lower: ${pct(share(r.weaker.won, r.weaker.halved, r.weaker.matches))} over ${r.weaker.matches} matches.`,
    ...Object.entries(r.byGap).filter(([, g]) => g.matches).map(([k, g]) => `  index gap ${k}: higher index ${pct(share(g.weakerWon, g.halved, g.matches))} (${g.matches})`),
    ...Object.entries(r.byCourses).map(([k, c]) => `  ${k}: side A ${pct(share(c.a, c.halved, c.matches))} (${c.matches})`),
    'This is a check of our own recreational policy with a simple made-up score model. It is not a WHS or golf-body validation.',
  ];
  return lines;
}
