// Feed (spec §14): what friends are playing and have played. Score-only is enough. Built from projections the
// server already allows the viewer to see; private rounds and rounds in a sealed challenge never appear.
import { emptyScore, summarize, toParText } from '../golf/scores';
import { ghostGross, type Round } from '../round/round';
import { shownName } from '../round/names';

export interface FeedLine { name: string; played: number; gross: number | null; toPar: number | null; ghost: boolean }
export interface FeedItem {
  roundId: string; status: 'in_progress' | 'finished'; playDate: string; updatedAt: string;
  courseName: string; teeName: string | null; holes: number; lines: FeedLine[];
}

/** The feed card for a round the viewer may see. Ghosts are named as ghosts and never lead the line-up. */
export function feedItem(r: Round, updatedAt: string): FeedItem | null {
  if (r.status === 'abandoned' || r.visibility === 'private') return null;
  const lines = r.participants.map((p) => {
    // A ghost's past card is only shown for holes everyone has already scored (the same rule as the round screens).
    const card = p.kind === 'ghost'
      ? Object.fromEntries(r.holes.map((h) => [h.id, ghostGross(r, p.id, h.id)] as const).filter(([, v]) => v != null).map(([h, v]) => [h, { ...emptyScore(h), gross: v }]))
      : r.scores[p.id] ?? {};
    const s = summarize(r.holes, card, r.unresolved ?? []);
    return { name: shownName(r, p.id), played: s.played, gross: s.played ? s.gross : null, toPar: s.toPar, ghost: p.kind === 'ghost' };
  });
  return { roundId: r.id, status: r.status as FeedItem['status'], playDate: r.playDate, updatedAt, courseName: r.layout.courseName, teeName: r.layout.tee?.name ?? null, holes: r.holes.length, lines };
}

/** "Thru 7, +2" while playing; "84 (+12)" when done; "Not started" before the first score. */
export function lineText(l: FeedLine, holes: number, finished: boolean): string {
  if (!l.played) return finished ? 'No score' : 'Not started';
  if (finished && l.played === holes) return `${l.gross}${l.toPar !== null ? ` (${toParText(l.toPar)})` : ''}`;
  return `Thru ${l.played}${l.toPar !== null ? `, ${toParText(l.toPar)}` : ''}`;
}

/** Live first, then newest. */
export function orderFeed(xs: readonly FeedItem[]): FeedItem[] {
  return [...xs].sort((a, b) => (a.status !== b.status ? (a.status === 'in_progress' ? -1 : 1) : a.updatedAt < b.updatedAt ? 1 : -1));
}
