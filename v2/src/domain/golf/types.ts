// Core golf types. Pure data, no behaviour. See docs/THE_PRESS_V2_REBUILD_SPEC.md §4 and §18.2.

/** One physical hole as it is played in a layout. `id` is stable across layout versions of the same hole. */
export interface HoleSpec {
  id: string;
  number: number; // printed hole number on the card (1..18, or 1..9 on a 9-hole course)
  par: number; // 3..6 as played in this layout/round
  si: number; // stroke index as printed (1..18 on an 18-hole card, 1..9 or odd/even on a nine)
  yards?: number | null; // for the tee in this snapshot; null when unknown (never 0)
  altPar?: number | null; // a "slash" hole that can play one longer (4/5): altPar = par + 1
}

/** Ratings for the exact set of holes being played (an 18-hole tee, or a genuine 9-hole rating). */
export interface TeeRating {
  teeId: string;
  name: string;
  holes: 9 | 18; // what the rating describes
  rating: number; // course rating for those holes
  slope: number; // 55..155
  par: number; // par of those holes
  /**
   * Only for a card with two-way holes (4/5) whose club publishes a second rating: the rating, slope and par when
   * every two-way hole plays at its longer par (Eastward Ho!'s 18th as a par 5 makes the course a par 72).
   */
  long?: { rating: number; slope: number; par: number } | null;
}

/** An immutable snapshot of what a round (or a match side) is played over. */
export interface LayoutSnapshot {
  layoutId: string;
  version: number;
  courseName: string;
  holes: HoleSpec[]; // the selected holes in playing order (front nine, back nine, all 18, or a custom nine)
  tee: TeeRating | null; // null: playable casually, not eligible for handicap-adjusted competition
}

export type Gross = number; // integer 1..99. Missing is null, never 0.

export type TeeDirection = 'left' | 'center' | 'right' | 'unknown' | 'na';
export type TeeOutcome = 'fairway' | 'rough' | 'bunker' | 'ob' | 'water' | 'other' | 'unknown' | 'na';

export interface HoleScore {
  holeId: string;
  gross: Gross | null;
  putts: number | null;
  penalties: number | null;
  bunkerShots: number | null;
  teeDirection: TeeDirection;
  teeOutcome: TeeOutcome;
  gir: { value: boolean | null; source: 'explicit' | 'derived' | 'unknown' };
  revision: number;
}

export type SubjectKind = 'member' | 'guest' | 'ghost';

export interface ParticipantSnapshot {
  subjectId: string;
  kind: SubjectKind;
  name: string;
  index: number | null; // handicap index (signed: plus handicaps are negative) at the time of play; null = no handicap
  teeId: string | null;
}
