// Which hole a golfer is on, when the screen does not say. Never "the first hole with a blank": one skipped hole would
// pull every note and every reopened screen back to it (Paul, 2026-12-15: "it kept bringing me back to hole 3").
import type { HoleSpec } from '../golf/types';
import type { Round } from './round';

/** Holes I have a score on, by their place in the round's order (or anyone who keeps score, if I am not playing). */
function scoredPlaces(r: Round, memberId?: string): number[] {
  const me = r.participants.find((p) => p.kind === 'member' && p.memberId === memberId);
  const who = me ? [me] : r.participants.filter((p) => p.canScore);
  return r.holes.map((h, i) => (who.some((p) => r.scores[p.id]?.[h.id]?.gross != null) ? i : -1)).filter((i) => i >= 0);
}

/**
 * The hole being played: the one last opened on this phone, unless I have since scored a hole beyond it (on the card,
 * say); otherwise the hole after the furthest one I have scored (the first hole if none).
 */
export function whereAmI(r: Round, memberId?: string, lastOpened?: number | null): HoleSpec {
  const furthest = Math.max(-1, ...scoredPlaces(r, memberId));
  const opened = lastOpened == null ? undefined : r.holes.find((h) => h.number === lastOpened);
  if (opened && r.holes.indexOf(opened) >= furthest) return opened;
  return r.holes[Math.min(furthest + 1, r.holes.length - 1)]!;
}

/**
 * The hole to enter my score on next (the lock-screen card): the hole I am on while it has no score of mine; once it
 * has, the first hole after it that I have not scored. Holes skipped earlier stay skipped until I go back to them.
 */
export function holeToScore(r: Round, memberId: string, lastOpened?: number | null): HoleSpec {
  const me = r.participants.find((p) => p.kind === 'member' && p.memberId === memberId);
  const at = whereAmI(r, memberId, lastOpened);
  if (!me) return at;
  const mine = r.scores[me.id] ?? {};
  const from = r.holes.indexOf(at);
  return r.holes.slice(from).find((h) => mine[h.id]?.gross == null) ?? at;
}
