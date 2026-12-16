// What the iPhone's lock-screen card (Live Activity) shows for a round you are playing.
import { canWrite, gameResult, ghostGross, participantSummary, type Round } from './round';
import { holeToScore } from './whereAmI';
import { shownName } from './names';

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
  /** For entering your own score from the lock screen: your place in the round and this hole. */
  me: string;
  holeId: string;
  par: number;
  /** Your card, hole by hole, so the phone can move to the next hole and keep the totals without the app open. */
  card: LiveHole[];
  /** Full group for new native builds. Keep the original own-card fields for old builds. */
  players: LivePlayer[];
}

export interface LiveHole { id: string; n: number; par: number; g: number | null; p: number | null; penalties?: number | null }
export interface LivePlayer { id:string; name:string; writable:boolean; card:LiveHole[] }

export function toParText(n: number | null): string {
  if (n == null) return '–';
  if (n === 0) return 'E';
  return n > 0 ? `+${n}` : `${n}`;
}

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s);

/** Null when there is nothing to show: the round is over, or you are not one of its golfers. */
export function liveStatus(r: Round, memberId: string, lastOpened?: number | null): LiveRoundStatus | null {
  if (r.status !== 'in_progress' || !r.holes.length) return null;
  const me = r.participants.find((p) => p.kind === 'member' && p.memberId === memberId);
  if (!me) return null;
  const sum = participantSummary(r, me.id);
  const mine = r.scores[me.id] ?? {};
  // The hole to enter next: the one you are on until it has your score, then the next you have not scored (others may
  // be behind or ahead of you). Never pulled back to a hole skipped earlier.
  const hole = holeToScore(r, memberId, lastOpened);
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
    me: me.id,
    holeId: hole.id,
    par: hole.par,
    card: r.holes.map((h) => ({ id: h.id, n: h.number, par: h.par, g: mine[h.id]?.gross ?? null, p: mine[h.id]?.putts ?? null })),
    players:r.participants.map(p=>({id:p.id,name:clip(shownName(r,p.id),20),writable:canWrite(r,memberId,p.id),
      card:r.holes.map(h=>({id:h.id,n:h.number,par:h.par,g:p.kind==='ghost'?ghostGross(r,p.id,h.id):r.scores[p.id]?.[h.id]?.gross??null,p:p.kind==='ghost'?null:r.scores[p.id]?.[h.id]?.putts??null,penalties:r.scores[p.id]?.[h.id]?.penalties??null}))})),
  };
}
