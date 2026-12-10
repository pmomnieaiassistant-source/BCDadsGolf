// What the iPhone's lock-screen card (Live Activity) shows for a round you are playing.
import { gameResult, nextHole, participantSummary, type Round } from './round';

export interface LiveRoundStatus {
  roundId: string;
  course: string;
  /** The hole being played now (its number on the card, e.g. 12 on a back nine). */
  hole: number;
  /** How many holes this round has. */
  holes: number;
  /** Holes with your score in. */
  thru: number;
  /** Your score against par so far: "E", "+3", "-1", or "–" before any score. */
  toPar: string;
  /** Your strokes so far, or null before any score. */
  gross: number | null;
  /** The first game that has started, in its own words, e.g. "Ann 2 up through 7". */
  match: string | null;
  /** Where tapping the card goes: the current hole. */
  path: string;
}

export function toParText(n: number | null): string {
  if (n == null) return '–';
  if (n === 0) return 'E';
  return n > 0 ? `+${n}` : `${n}`;
}

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s);

/** Null when there is nothing to show: the round is over, or you are not one of its golfers. */
export function liveStatus(r: Round, memberId: string): LiveRoundStatus | null {
  if (r.status !== 'in_progress' || !r.holes.length) return null;
  const me = r.participants.find((p) => p.kind === 'member' && p.memberId === memberId);
  if (!me) return null;
  const sum = participantSummary(r, me.id);
  const hole = nextHole(r);
  let match: string | null = null;
  for (const g of r.games) {
    const res = gameResult(r, g);
    if (res.status !== 'not_started' && res.headline.trim()) { match = clip(res.headline.trim(), 60); break; }
  }
  return {
    roundId: r.id,
    course: clip(r.layout.courseName.trim() || 'Golf', 40),
    hole: hole.number,
    holes: r.holes.length,
    thru: sum.played,
    toPar: toParText(sum.toPar),
    gross: sum.played ? sum.gross : null,
    match,
    path: `/play/round/${encodeURIComponent(r.id)}/hole/${hole.number}`,
  };
}
