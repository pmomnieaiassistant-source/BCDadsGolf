// The one data boundary the screens use (ADR-001 §4). LocalBackend is for development and offline play;
// a Supabase backend implements the same interface once the staging project is approved.
import type { HoleSpec, TeeRating } from '../domain/golf/types';
import type { GameEvent } from '../domain/games/types';
import type { HoleScore } from '../domain/golf/types';
import type { Round, RoundDraft } from '../domain/round/round';
import type { PastRound } from '../domain/ghost/ghost';
import type { ImportDraft, ImportedRound, IndexEntry } from '../domain/history/history';
import type { JournalNote } from '../domain/journal/journal';
import type { CourseGeometryView } from '../domain/courses/rangefinder';
import type { FeedItem } from '../domain/feed/feed';
import type { GuestLinks } from './guest';

/** role: only known with the club server ('owner' and 'admin' see the club admin screen; the server checks again). */
export interface Me { id: string; name: string; index: number | null; role?: 'owner' | 'admin' | 'member' }

/** holes carry this tee's yards. layoutId: the server's id for this card (else one is made from course and tee).
 *  unrated: the card has no rating and slope yet, so it can be played but gives no strokes. */
export interface CourseTee { tee: TeeRating; holes: HoleSpec[]; layoutId?: string; unrated?: boolean }
export interface Course { id: string; name: string; place: string; tees: CourseTee[]; verified: boolean }

export interface RoundListItem { id: string; courseName: string; teeName: string | null; playDate: string; status: Round['status']; players: string[]; holes: number; scored: number }

export type RoundCommand =
  | { type: 'score'; requestId: string; expectedRevision?: number; participantId: string; holeId: string; patch: Partial<HoleScore>; at: string;
      /** What this phone saw for each changed field before the change (filled in by the server backend; see SyncIssue). */
      before?: Record<string, unknown> }
  | { type: 'par'; requestId: string; holeId: string; par: number; at: string }
  | { type: 'addGame'; requestId: string; gameId: string; formatId: string; settings?: unknown; playerIds: string[]; holeIds?: string[]; at: string }
  | { type: 'gameEvent'; requestId: string; gameId: string; event: GameEvent }
  | { type: 'status'; requestId: string; status: Round['status']; at: string };

/** A card typed in by a member. courseId: add these tees to an existing course (same tee name = a corrected card). */
export interface NewCourseCard { courseId?: string; name: string; place: string; teeName: string; holes: HoleSpec[]; rating: number | null; slope: number | null }

export interface PressBackend {
  me(): Promise<Me>;
  saveMe(m: Partial<Pick<Me, 'name' | 'index'>>): Promise<Me>;
  courses(): Promise<Course[]>;
  rounds(): Promise<RoundListItem[]>;
  round(id: string): Promise<Round | null>;
  startRound(d: RoundDraft): Promise<Round>; // idempotent on d.id
  command(roundId: string, c: RoundCommand): Promise<Round>;
  watch(roundId: string, cb: (r: Round) => void): () => void;
  /** Finished rounds on this tee card that could be replayed as a ghost (with each one's scores). */
  /** Every past round I could play as a ghost, from any course (the ghost sheet sorts them by how close a match they are). */
  ghostPool?(): Promise<PastRound[]>;
  /** Add a course or a set of tees to the library. Old rounds keep the card they were played on. */
  addCourse(c: NewCourseCard): Promise<Course>;
  /** Your rounds from outside the app. */
  imports(): Promise<ImportedRound[]>;
  saveImport(d: ImportDraft): Promise<ImportedRound>; // idempotent on d.id (saving again edits it)
  removeImport(id: string): Promise<void>; // only your own imports; app rounds are never removed this way
  /** Your private notes for a round (nobody else can read them). Saving empty text removes a note. */
  journal(roundId: string): Promise<JournalNote[]>;
  saveNote(n: JournalNote): Promise<JournalNote[]>;
  /** Accepted green points for a course, kept on the phone for no-signal play. Null when switched off or none yet. */
  greens(courseId: string): Promise<CourseGeometryView | null>;
  /** Your handicap index over time. */
  indexHistory(): Promise<IndexEntry[]>;
  /** Rounds the club can follow, live first. */
  feed(): Promise<FeedItem[]>;
  /** Club members (server only; the local backend has just you). */
  members?(): Promise<Me[]>;
  /** Changes waiting for a signal, and ones the server refused (server only). */
  syncState?(): Promise<SyncState>;
  /** Send what is waiting now (server only). */
  sync?(): Promise<unknown>;
  /** Settle a refused change: keep this phone's value (send it again on top of the card) or the card's (drop it). */
  resolve?(seq: number, keep: 'mine' | 'theirs'): Promise<void>;
  /** Guest scorecard links for a round (server only; refused while the club's switch is off). */
  guestLinks?(roundId: string): Promise<GuestLinks>;
  /** Make a link for a guest in the round; answers the token, once. A new link turns the guest's old one off. */
  makeGuestLink?(roundId: string, pid: string): Promise<string>;
  stopGuestLink?(roundId: string, pid: string): Promise<void>;
  /** Called on sign-out: removes what this phone remembers for the account, except changes not yet sent. */
  forget?(): Promise<{ kept: number }>;
}

/** A change the server refused. A conflict means another phone changed the same thing first; the golfer chooses. */
export interface SyncIssue { seq: number; roundId: string; code: string; reason: string; holeId?: string; participantId?: string; mine?: number | null }
export interface SyncState { pending: number; rejected: SyncIssue[] }
