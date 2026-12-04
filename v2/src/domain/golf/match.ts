// Match-play progression shared by every head-to-head format (match play, Nassau segments, presses, challenges,
// cross-course fixtures). Works on an ordered list of comparisons; never assumes 18 holes.

export type Side = 'A' | 'B';
export interface Comparison {
  key: string; // e.g. the live hole id, or "A:h3|B:h8" for a cross-course pair
  /** Net value per side, lower is better (net strokes or net-to-par; the caller decides and stays consistent). null = not yet known. */
  a: number | null;
  b: number | null;
}

export interface MatchStep { key: string; winner: Side | 'halve'; lead: number; played: number; remaining: number }

export interface MatchState {
  steps: MatchStep[];
  lead: number; // + = A ahead
  played: number;
  total: number;
  /** Set once the match is decided; later comparisons never change it. */
  decided: null | { winner: Side | 'halve'; margin: number; remaining: number; played: number; label: string };
  /** First comparison still waiting for a value, if any (play order is contiguous). */
  pending: string | null;
}

/** Label in plain golf language from A's perspective, e.g. "3 & 2", "2 up", "Halved". */
export function resultLabel(lead: number, remaining: number): string {
  if (lead === 0) return 'Halved';
  const m = Math.abs(lead);
  return remaining > 0 ? `${m} & ${remaining}` : `${m} up`;
}

/** Status while in play: "AS", "1 up", "Dormie 2" style left to the UI; here: "AS" / "A 2 up" components. */
export function statusLabel(lead: number): string { return lead === 0 ? 'AS' : `${Math.abs(lead)} up`; }

/**
 * Progress a match through contiguous known comparisons. Stops at the first unknown (later known values do not count:
 * holes are played in order). Clinches when |lead| > remaining; a final hole decides by lead (0 = halved).
 */
export function progress(comparisons: readonly Comparison[]): MatchState {
  const total = comparisons.length;
  let lead = 0, played = 0, decided: MatchState['decided'] = null, pending: string | null = null;
  const steps: MatchStep[] = [];
  for (const c of comparisons) {
    if (c.a == null || c.b == null) { pending = c.key; break; }
    played++;
    const winner: Side | 'halve' = c.a < c.b ? 'A' : c.a > c.b ? 'B' : 'halve';
    lead += winner === 'A' ? 1 : winner === 'B' ? -1 : 0;
    const remaining = total - played;
    steps.push({ key: c.key, winner, lead, played, remaining });
    if (Math.abs(lead) > remaining || remaining === 0) {
      decided = { winner: lead > 0 ? 'A' : lead < 0 ? 'B' : 'halve', margin: Math.abs(lead), remaining, played, label: resultLabel(lead, remaining) };
      break;
    }
  }
  if (decided) pending = null;
  return { steps, lead, played, total, decided, pending };
}

/** Is a side "dormie" (up by exactly the holes remaining)? */
export const dormie = (s: MatchState) => !s.decided && s.lead !== 0 && Math.abs(s.lead) === s.total - s.played;
