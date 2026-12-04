// Cross-course hole pairing (spec §11.2). Deterministic, score-independent, one-to-one.
// Lexicographic objectives: (1) most same-par pairs, (2) least total par gap, (3) least stroke-index rank distance,
// (4) least relative length difference within the same par, (5) stable tie-break on canonical order.
import type { HoleSpec, LayoutSnapshot } from '../golf/types';

export const PAIRING_VERSION = 'press-pair-2' as const;

/** Minimum-cost assignment (Hungarian, O(n^3)). Works with bigint costs so the lexicographic weights cannot overflow. */
export function hungarian(cost: bigint[][]): number[] {
  const n = cost.length;
  const INF = 1n << 120n;
  const u: bigint[] = Array(n + 1).fill(0n), v: bigint[] = Array(n + 1).fill(0n);
  const p: number[] = Array(n + 1).fill(0), way: number[] = Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv: bigint[] = Array(n + 1).fill(INF);
    const used: boolean[] = Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0]!;
      let delta = INF, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1]![j - 1]! - u[i0]! - v[j]!;
        if (cur < minv[j]!) { minv[j] = cur; way[j] = j0; }
        if (minv[j]! < delta) { delta = minv[j]!; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]!] = u[p[j]!]! + delta; v[j] = v[j]! - delta; } else minv[j] = minv[j]! - delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]!; p[j0] = p[j1]!; j0 = j1; } while (j0);
  }
  const out: number[] = Array(n);
  for (let j = 1; j <= n; j++) out[p[j]! - 1] = j - 1;
  return out;
}

export interface Pair { a: HoleSpec; b: HoleSpec; parGap: number; siRankGap: number }
export interface PairingResult {
  version: typeof PAIRING_VERSION;
  pairs: Pair[]; // in A's hole order
  samePar: number;
  parMismatch: number; // total |par gap|
  inputHash: string;
  warnings: string[];
}

const rankBySi = (holes: readonly HoleSpec[]) => {
  const order = [...holes].sort((x, y) => x.si - y.si || x.number - y.number);
  const r = new Map<string, number>();
  order.forEach((h, i) => r.set(h.id, i));
  return r;
};

/** A canonical, order-independent fingerprint of a layout's selected holes (used for symmetry and auditing). */
export function layoutKey(l: Pick<LayoutSnapshot, 'layoutId' | 'version' | 'holes'>): string {
  return JSON.stringify([l.layoutId, l.version, l.holes.map((h) => [h.id, h.number, h.par, h.si, h.yards ?? null])]);
}

function hash(s: string): string {
  // FNV-1a 32-bit: an audit fingerprint, not a security hash.
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * Pair the selected holes of two layouts. Both must select the same number of holes (9 or 18).
 * Same layout (same id/version/holes) pairs each hole with itself. Swapping A and B gives the mirror image.
 */
export function pairLayouts(A: Pick<LayoutSnapshot, 'layoutId' | 'version' | 'holes'>, B: Pick<LayoutSnapshot, 'layoutId' | 'version' | 'holes'>): PairingResult {
  if (A.holes.length !== B.holes.length) throw new Error('Both sides must play the same number of holes.');
  if (![9, 18].includes(A.holes.length)) throw new Error('Pairing needs 9 or 18 holes on each side.');
  const ka = layoutKey(A), kb = layoutKey(B);
  const warnings: string[] = [];
  const order = (h: readonly HoleSpec[]) => [...h].sort((x, y) => x.number - y.number);
  if (ka === kb) {
    const pairs = order(A.holes).map((h) => ({ a: h, b: h, parGap: 0, siRankGap: 0 }));
    return { version: PAIRING_VERSION, pairs, samePar: pairs.length, parMismatch: 0, inputHash: hash(ka + '|' + kb), warnings };
  }
  // Canonicalise: always solve with the lexicographically smaller key as rows, then mirror. Guarantees symmetry.
  const flip = ka > kb;
  const X = order(flip ? B.holes : A.holes), Y = order(flip ? A.holes : B.holes);
  const rx = rankBySi(X), ry = rankBySi(Y);
  const meanYards = (hs: HoleSpec[], par: number) => {
    const ys = hs.filter((h) => h.par === par && h.yards != null).map((h) => h.yards!);
    return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : null;
  };
  const n = X.length;
  // Weights: each objective's max total over n pairs stays below one unit of the objective above it.
  const W4 = 1n; // length: 0..1000 per pair
  const W3 = 1001n * BigInt(n); // SI rank gap: 0..17 per pair
  const W2 = W3 * 18n * BigInt(n); // par gap: 0..3 per pair
  const W1 = W2 * 4n * BigInt(n); // different par: 0/1 per pair
  const lengthCost = (x: HoleSpec, y: HoleSpec) => {
    if (x.par !== y.par || x.yards == null || y.yards == null) return 500; // neutral: unknown yards are neither favoured nor punished
    const mx = meanYards(X, x.par), my = meanYards(Y, y.par);
    if (!mx || !my) return 500;
    return Math.min(1000, Math.round(Math.abs(x.yards / mx - y.yards / my) * 1000));
  };
  const cost = X.map((x) => Y.map((y) =>
    (x.par !== y.par ? W1 : 0n) + BigInt(Math.abs(x.par - y.par)) * W2
    + BigInt(Math.abs(rx.get(x.id)! - ry.get(y.id)!)) * W3 + BigInt(lengthCost(x, y)) * W4));
  const assign = hungarian(cost);
  let pairs: Pair[] = X.map((x, i) => {
    const y = Y[assign[i]!]!;
    return flip
      ? { a: y, b: x, parGap: y.par - x.par, siRankGap: ry.get(y.id)! - rx.get(x.id)! }
      : { a: x, b: y, parGap: x.par - y.par, siRankGap: rx.get(x.id)! - ry.get(y.id)! };
  });
  pairs = pairs.sort((p, q) => p.a.number - q.a.number);
  const samePar = pairs.filter((p) => p.parGap === 0).length;
  const parMismatch = pairs.reduce((s, p) => s + Math.abs(p.parGap), 0);
  if (parMismatch > 0) warnings.push(`${n - samePar} pair(s) compare holes of different par; net-to-par keeps it fair, but review before play.`);
  if (A.holes.some((h) => h.yards == null) || B.holes.some((h) => h.yards == null)) warnings.push('Some yardages are missing; length was not used for those holes.');
  return { version: PAIRING_VERSION, pairs, samePar, parMismatch, inputHash: hash(flip ? kb + '|' + ka : ka + '|' + kb), warnings };
}
