// A tournament match worked out from the golfers' own round (Phase 2: one round, many competitions). Pure: the server
// loads the round and calls these; the same code runs in the app's tests. Only singles and four-ball (own ball each).
import { matchPlay } from '../games/formats';
import { fourball } from '../games/teamFormats';
import type { GameEvent, GamePlayer } from '../games/types';
import type { HoleSpec } from '../golf/types';
import { allowanceOf, FROM_ROUND, holesOf, isGuestId, TournamentError, type Session, type TMatch } from './tournament';

export interface LinkedRound {
  id: string;
  scope: string; // 'all' | 'front' | 'back'
  status: string; // 'in_progress' | 'finished' | 'abandoned'
  holes: HoleSpec[];
  players: Array<{ pid: string; memberId: string | null; name: string; courseHandicap: number | null }>;
  gross: Record<string, Record<string, number | null>>; // pid -> hole id -> strokes
  pickups: Array<{ player: string; holeId: string }>;
  sealed: boolean; // part of a sealed challenge: nothing is shown or worked out until it is revealed
}

export type FromRound =
  | { state: 'sealed'; headline: string }
  | { state: 'waiting' | 'live'; headline: string }
  | { state: 'final'; headline: string; outcome: { winner: 0 | 1 | null; label: string } };

const bad = (msg: string): never => { throw new TournamentError('invalid', msg); };

/** Why this round cannot score this match (thrown), or the golfers' places in the round. */
export function checkRound(s: Session, m: Pick<TMatch, 'sides' | 'guestPids'>, r: LinkedRound) {
  const f = FROM_ROUND[s.format];
  if (!f) bad('This format is one ball per pair, so its result is entered by hand.');
  if (r.status === 'abandoned') bad('That round was abandoned.');
  if (r.scope !== s.holes || r.holes.length !== holesOf(s)) bad(s.holes === 'all' ? 'This match is over 18 holes; pick an 18-hole round.' : `This match is the ${s.holes} nine; pick a round of that nine.`);
  // A member is found by their member id; a guest by the place in the round the linker gave them (a guest in the round).
  const pid = (golfer: string) => (isGuestId(golfer)
    ? r.players.find((p) => p.memberId === null && p.pid === m.guestPids?.[golfer]) ?? bad('Say which golfer in that round is each guest in the match.')
    : r.players.find((p) => p.memberId === golfer)) ?? bad('Everyone in the match has to be playing in that round.');
  const sides = m.sides.map((side) => side.map(pid)) as [LinkedRound['players'], LinkedRound['players']];
  if (allowanceOf(s) > 0 && sides.flat().some((p) => p.courseHandicap == null)) bad('That round’s tees have no rating, so handicaps cannot be used. Enter the result by hand.');
  return { game: f!.game, sides };
}

/** The match as it stands in the round: live status, or the final result once decided. */
export function matchFromRound(s: Session, m: Pick<TMatch, 'sides' | 'guestPids'>, r: LinkedRound, teamNames: [string, string]): FromRound {
  if (r.sealed) return { state: 'sealed', headline: 'Scored in a sealed round: shown once it is revealed.' };
  const { game, sides } = checkRound(s, m, r);
  const players: GamePlayer[] = sides.flat().map((p) => ({ id: p.pid, name: p.name, kind: 'member', courseHandicap: p.courseHandicap }));
  const ctx = { holes: r.holes, players, mode: { asynchronous: false, crossCourse: false } };
  const events: GameEvent[] = r.pickups.map((x) => ({ type: 'pickup', player: x.player, holeId: x.holeId, at: '', by: '' }));
  const net = allowanceOf(s) > 0;
  const res = game === 'match'
    ? matchPlay.compute({ ctx, settings: matchPlay.validateSettings({ allowancePct: allowanceOf(s), net }, ctx), gross: r.gross, events })
    : fourball.compute({ ctx, settings: fourball.validateSettings({ allowancePct: allowanceOf(s), net, teams: [sides[0].map((p) => p.pid), sides[1].map((p) => p.pid)] }, ctx), gross: r.gross, events });
  const st = (res.detail as { state: { lead: number; played: number; decided: null | { winner: 'A' | 'B' | 'halve'; label: string } } }).state;
  if (st.decided) {
    const winner = st.decided.winner === 'A' ? 0 : st.decided.winner === 'B' ? 1 : null;
    return { state: 'final', headline: winner === null ? 'Halved' : `${teamNames[winner]} ${st.decided.label}`, outcome: { winner, label: winner === null ? 'Halved' : st.decided.label } };
  }
  if (!st.played) return { state: 'waiting', headline: 'Not started' };
  const lead = st.lead > 0 ? 0 : st.lead < 0 ? 1 : null;
  return { state: 'live', headline: lead === null ? `All square through ${st.played}` : `${teamNames[lead]} ${Math.abs(st.lead)} up through ${st.played}` };
}
