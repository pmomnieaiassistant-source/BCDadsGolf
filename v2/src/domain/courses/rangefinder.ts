// Yards to the green from where the golfer is standing. One position, read when the golfer taps; nothing is stored or
// sent anywhere. Distances come only from accepted green points (course_geometry_view returns accepted revisions only);
// a hole without them shows nothing, never a guess. The points are the middle of the green, not today's pin.
import { distanceM, metresToYards, type HoleGeometry, type LatLng } from './geometry';

export interface Fix extends LatLng { accuracyM: number; at: number }
export interface GreenYards { front: number | null; center: number; back: number | null }

/** Worse than this and the numbers are not worth showing for a shot (a note can live with 100 m; a club choice cannot). */
export const RANGE_MAX_ACCURACY_M = 30;
/** Farther than this from the middle of the green and the golfer is not playing this hole (longest par 5s are ~650). */
export const RANGE_MAX_YARDS = 700;
/** A reading this old is labelled stale; it is still shown, with its age, until the golfer taps again. */
export const RANGE_STALE_MS = 60_000;

const yd = (a: LatLng, b: LatLng) => Math.round(metresToYards(distanceM(a, b)));

export type RangeReading =
  | { kind: 'yards'; yards: GreenYards; accuracyYd: number }
  | { kind: 'rough'; accuracyYd: number } // the phone's own accuracy is too poor to use
  | { kind: 'far'; yards: number }; // not on or near this hole

/** What to show for one position on one hole. Pure: same inputs, same answer. */
export function rangeReading(fix: Fix, g: HoleGeometry): RangeReading {
  const accuracyYd = Math.round(metresToYards(fix.accuracyM));
  if (!(fix.accuracyM >= 0) || fix.accuracyM > RANGE_MAX_ACCURACY_M) return { kind: 'rough', accuracyYd };
  const center = yd(fix, g.green.center);
  if (center > RANGE_MAX_YARDS) return { kind: 'far', yards: center };
  return { kind: 'yards', accuracyYd, yards: { center, front: g.green.front ? yd(fix, g.green.front) : null, back: g.green.back ? yd(fix, g.green.back) : null } };
}

/** "just now", "12 s ago", "3 min ago". */
export function fixAge(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 5 ? 'just now' : s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ago`;
}

export interface CourseGeometryView { courseId: string; holes: Array<{ hole: number; body: HoleGeometry }> }

/** The accepted green for this hole number on this course, or null. Matched by number only: no borrowing a nearby hole. */
export function greenFor(view: CourseGeometryView | null | undefined, holeNumber: number): HoleGeometry | null {
  const row = view?.holes.find((h) => h.hole === holeNumber && h.body?.green?.center);
  return row ? row.body : null;
}

/** Which library course a round's layout belongs to (same rule as round setup: the tee's layout id, else course:tee). */
export function courseIdForLayout(courses: ReadonlyArray<{ id: string; tees: ReadonlyArray<{ layoutId?: string; tee: { teeId: string } }> }>, layoutId: string): string | null {
  for (const c of courses) for (const t of c.tees) if ((t.layoutId ?? `${c.id}:${t.tee.teeId}`) === layoutId) return c.id;
  return null;
}
