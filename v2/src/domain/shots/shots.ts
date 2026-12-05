// GPS shot records (brief Phase 2, item 7): the CONTRACT only. The app does not collect location, and GPS is never
// needed for ordinary play. Nothing here reads the phone's position; a test fails the build if any app code
// starts to (tests/unit/shots.test.ts). When the owner approves collection, the work is:
//   1. a screen that asks the golfer, each round, whether to record shots, with "no" as the default;
//   2. a table `press.shot_records` (one row per shot: round, player, hole, order, start and end places, club, lie,
//      how the place was taken, its accuracy) behind its own server switch, readable under the round's own rules
//      (a sealed round's shots are as hidden as its scores), deletable by the golfer at any time;
//   3. shots never change a score: the score stays what the golfer entered through the audited round commands.
// A shot record describes where a ball was, never more than the golfer or the device actually recorded: an unknown
// club, lie or end place stays unknown (null), never filled in by a guess or by the AI.
import { distanceM, type LatLng } from '../courses/geometry';

/** Location collection is off and has no code path. Changing this alone switches nothing on. */
export const LOCATION_COLLECTION = false as const;

export type Lie = 'tee' | 'fairway' | 'rough' | 'bunker' | 'green' | 'fringe' | 'penalty_area' | 'recovery';
export const LIES: readonly Lie[] = ['tee', 'fairway', 'rough', 'bunker', 'green', 'fringe', 'penalty_area', 'recovery'];
/** How a place was taken: tapped on a map by the golfer, from the phone's GPS, or from a watch. */
export type PlaceSource = 'tapped' | 'phone_gps' | 'watch';

export interface ShotRecord {
  roundId: string; pid: string; holeId: string;
  /** 1 for the tee shot; penalty strokes are not shots and are recorded with the score, not here. */
  seq: number;
  start: LatLng | null; end: LatLng | null;
  source: PlaceSource | null;
  /** Reported accuracy of the place in metres (phone or watch); null when tapped or unknown. */
  accuracyM: number | null;
  club: string | null;
  lie: Lie | null;
  /** When the shot was recorded on the device. */
  at: string;
}

export const SHOT_LIMITS = { perHole: 20, accuracyM: 100, shotM: 600, club: 20 } as const;

/** Every problem with a hole's shot records, in plain words. */
export function shotProblems(shots: readonly ShotRecord[]): string[] {
  const out: string[] = [];
  if (shots.length > SHOT_LIMITS.perHole) out.push(`At most ${SHOT_LIMITS.perHole} shots on a hole.`);
  shots.forEach((s, i) => {
    const n = `Shot ${i + 1}`;
    if (s.seq !== i + 1) out.push(`${n} is out of order.`);
    if (i > 0 && (s.holeId !== shots[0]!.holeId || s.pid !== shots[0]!.pid || s.roundId !== shots[0]!.roundId)) out.push(`${n} belongs to another hole or golfer.`);
    const placed = s.start !== null || s.end !== null;
    if (placed && s.source === null) out.push(`${n} has a place but not how it was taken.`);
    if (!placed && (s.source !== null || s.accuracyM !== null)) out.push(`${n} says how its place was taken but has no place.`);
    if (s.accuracyM !== null && (s.source === 'tapped' || !(s.accuracyM > 0 && s.accuracyM <= SHOT_LIMITS.accuracyM))) out.push(`${n}'s accuracy is not usable.`);
    if (s.start && s.end && distanceM(s.start, s.end) > SHOT_LIMITS.shotM) out.push(`${n} is longer than any golf shot.`);
    // A second shot from the tee is allowed: out of bounds or a lost ball is played again from the tee (stroke and
    // distance), so the order of lies is not checked.
    if (s.lie !== null && !LIES.includes(s.lie)) out.push(`${n} has an unknown lie.`);
    if (s.club !== null && (!s.club.trim() || s.club.length > SHOT_LIMITS.club)) out.push(`${n}'s club name is not usable.`);
  });
  return out;
}

/** The distance of a shot in yards, only when both ends were recorded. Never estimated. */
export function shotYards(s: Pick<ShotRecord, 'start' | 'end'>): number | null {
  return s.start && s.end ? Math.round(distanceM(s.start, s.end) / 0.9144) : null;
}
