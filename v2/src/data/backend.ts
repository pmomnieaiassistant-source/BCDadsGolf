// The one data boundary the screens use (ADR-001 §4). LocalBackend is for development and offline play;
// a Supabase backend implements the same interface once the staging project is approved.
import type { HoleSpec, TeeRating } from '../domain/golf/types';
import type { GameEvent } from '../domain/games/types';
import type { HoleScore } from '../domain/golf/types';
import type { Round, RoundDraft } from '../domain/round/round';
import type { PastRound } from '../domain/ghost/ghost';

export interface Me { id: string; name: string; index: number | null }

/** holes carry this tee's yards. layoutId: the server's id for this card (else one is made from course and tee).
 *  unrated: the card has no rating and slope yet, so it can be played but gives no strokes. */
export interface CourseTee { tee: TeeRating; holes: HoleSpec[]; layoutId?: string; unrated?: boolean }
export interface Course { id: string; name: string; place: string; tees: CourseTee[]; verified: boolean }

export interface RoundListItem { id: string; courseName: string; teeName: string | null; playDate: string; status: Round['status']; players: string[]; holes: number; scored: number }

export type RoundCommand =
  | { type: 'score'; requestId: string; expectedRevision?: number; participantId: string; holeId: string; patch: Partial<HoleScore>; at: string }
  | { type: 'par'; requestId: string; holeId: string; par: number; at: string }
  | { type: 'addGame'; requestId: string; gameId: string; formatId: string; settings?: unknown; playerIds: string[]; holeIds?: string[]; at: string }
  | { type: 'gameEvent'; requestId: string; gameId: string; event: GameEvent }
  | { type: 'status'; requestId: string; status: Round['status']; at: string };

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
  ghostPool?(layoutId: string): Promise<PastRound[]>;
  /** Club members (server only; the local backend has just you). */
  members?(): Promise<Me[]>;
  /** Changes waiting for a signal, and ones the server refused (server only). */
  syncState?(): Promise<{ pending: number; rejected: Array<{ seq: number; reason: string }> }>;
}
