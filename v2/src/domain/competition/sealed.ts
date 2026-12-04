// Sealed asynchronous head-to-head (spec §10.3). Pure state machine + actor projections.
// The server is the only holder of MatchSession. Clients only ever receive `MatchView` from `viewFor`.
import type { HoleSpec } from '../golf/types';
import { isGross } from '../golf/scores';
import { scoreMatch, type MatchPlan } from './crossCourse';

export type MatchStatus = 'accepted' | 'first_submitted' | 'chase_in_progress' | 'match_decided' | 'finalized' | 'void' | 'forfeit' | 'expired';
export type SideId = 'A' | 'B';

export interface MatchSession {
  id: string;
  rulesVersion: string;
  members: Record<SideId, string>; // member ids
  firstSide: SideId; // who posts first (locked in the accepted terms)
  plan: MatchPlan; // fixed before any score exists
  status: MatchStatus;
  revision: number;
  sealed: Partial<Record<SideId, Record<string, number>>>; // complete cards, keyed by that side's hole ids
  chase: Record<string, number>; // chaser's committed gross by own hole id
  released: string[]; // pair keys "aHoleId|bHoleId" in release order
  requests: Record<string, { revision: number; pairKey: string | null }>; // idempotency: requestId -> outcome
  result: null | { winner: SideId | 'halve'; label: string; played: number };
}

export class CommandError extends Error { constructor(public code: 'forbidden' | 'conflict' | 'invalid' | 'state', message: string) { super(message); } }

const other = (s: SideId): SideId => (s === 'A' ? 'B' : 'A');
const sideOf = (m: MatchSession, memberId: string): SideId | null => (m.members.A === memberId ? 'A' : m.members.B === memberId ? 'B' : null);
const holesOf = (m: MatchSession, side: SideId): HoleSpec[] => m.plan.pairing.pairs.map((p) => (side === 'A' ? p.a : p.b));
/** Chaser plays in their own hole order. */
const chaseOrder = (m: MatchSession) => {
  const chaser = other(m.firstSide);
  return [...m.plan.pairing.pairs].sort((p, q) => (chaser === 'A' ? p.a.number - q.a.number : p.b.number - q.b.number));
};
const pairKey = (p: { a: HoleSpec; b: HoleSpec }) => `${p.a.id}|${p.b.id}`;

export function newSession(input: { id: string; members: Record<SideId, string>; firstSide: SideId; plan: MatchPlan }): MatchSession {
  if (!input.plan.eligible) throw new CommandError('invalid', `This match cannot start: ${input.plan.problems.join(' ')}`);
  if (input.members.A === input.members.B) throw new CommandError('invalid', 'A golfer cannot play themselves.');
  return { ...input, rulesVersion: input.plan.policy, status: 'accepted', revision: 0, sealed: {}, chase: {}, released: [], requests: {}, result: null };
}

/** First golfer submits their complete card. It becomes sealed: nobody else can see it until each pair is earned. */
export function sealFirstCard(m0: MatchSession, actor: string, card: Record<string, number>): MatchSession {
  const side = sideOf(m0, actor);
  if (side !== m0.firstSide) throw new CommandError('forbidden', 'Only the first golfer can post the first card.');
  if (m0.status !== 'accepted') throw new CommandError('state', 'The first card has already been posted.');
  const holes = holesOf(m0, side);
  const clean: Record<string, number> = {};
  for (const h of holes) {
    const g = card[h.id];
    if (!isGross(g)) throw new CommandError('invalid', `Hole ${h.number} needs a score from 1 to 99.`);
    clean[h.id] = g;
  }
  const m: MatchSession = structuredClone(m0);
  m.sealed[side] = clean;
  m.status = 'first_submitted';
  m.revision++;
  return m;
}

/**
 * The chaser commits one hole. Must be the next hole in their order (no jumping ahead), must match the expected
 * revision, and is idempotent: replaying the same requestId returns the session unchanged.
 * Committing releases exactly that pair; the match result is derived on the server.
 */
export function commitChaseHole(m0: MatchSession, actor: string, cmd: { requestId: string; expectedRevision: number; holeId: string; gross: number }): MatchSession {
  if (m0.requests[cmd.requestId]) return m0; // duplicate retry: same result, nothing new
  const side = sideOf(m0, actor);
  const chaser = other(m0.firstSide);
  if (side !== chaser) throw new CommandError('forbidden', 'Only the second golfer commits holes in the chase.');
  if (m0.status !== 'first_submitted' && m0.status !== 'chase_in_progress') throw new CommandError('state', m0.status === 'match_decided' ? 'The match is already decided.' : 'The chase has not started.');
  if (cmd.expectedRevision !== m0.revision) throw new CommandError('conflict', 'This match changed on another device. Refresh and try again.');
  if (!isGross(cmd.gross)) throw new CommandError('invalid', 'A score must be a whole number from 1 to 99.');
  const order = chaseOrder(m0);
  const next = order.find((p) => !m0.released.includes(pairKey(p)));
  const ownId = (p: { a: HoleSpec; b: HoleSpec }) => (chaser === 'A' ? p.a.id : p.b.id);
  if (!next || ownId(next) !== cmd.holeId) throw new CommandError('invalid', 'Commit holes in order; that is not your next hole.');
  const m: MatchSession = structuredClone(m0);
  m.chase[cmd.holeId] = cmd.gross;
  m.released.push(pairKey(next));
  m.status = 'chase_in_progress';
  m.revision++;
  m.requests[cmd.requestId] = { revision: m.revision, pairKey: pairKey(next) };
  const { state } = computeReleased(m);
  if (state.decided) {
    m.status = 'match_decided';
    const w = state.decided.winner;
    m.result = { winner: w === 'halve' ? 'halve' : w, label: state.decided.label, played: state.decided.played };
  }
  return m;
}

/** Score only the released pairs (both values known by construction). */
function computeReleased(m: MatchSession) {
  const first = m.firstSide, sealed = m.sealed[first] ?? {};
  const grossA: Record<string, number> = {}, grossB: Record<string, number> = {};
  for (const key of m.released) {
    const [aId, bId] = key.split('|') as [string, string];
    if (first === 'A') { grossA[aId] = sealed[aId]!; grossB[bId] = m.chase[bId]!; }
    else { grossB[bId] = sealed[bId]!; grossA[aId] = m.chase[aId]!; }
  }
  return scoreMatch(m.plan, grossA, grossB, other(m.firstSide));
}

// ------------------------------------------------------------------ projections (the only thing a client sees)

export type MatchCell =
  | { kind: 'concealed'; aHole: number; bHole: number; parA: number; parB: number; strokesA: number; strokesB: number; own: number | null }
  | { kind: 'released'; aHole: number; bHole: number; parA: number; parB: number; strokesA: number; strokesB: number; aGross: number; bGross: number; winner: SideId | 'halve'; lead: number };

export interface MatchView {
  id: string;
  viewer: SideId | 'spectator';
  status: MatchStatus;
  revision: number;
  firstSide: SideId;
  firstCardPosted: boolean;
  cells: MatchCell[]; // in the chaser's playing order
  lead: number; // from A's perspective, released pairs only
  played: number;
  result: MatchSession['result'];
  nextHoleId: string | null; // the chaser's next hole to commit (only for the chaser)
}

/**
 * Build the view for one actor. Allow-list only: every field is set explicitly, nothing is spread from the session.
 * - Spectators and the chaser see sealed values only for released pairs.
 * - The first golfer sees their own card (it is theirs) and the chaser's scores only once released.
 * - Admin/organiser is a spectator here: no special access to the sealed card.
 */
export function viewFor(m: MatchSession, viewerMemberId: string | null): MatchView {
  const viewer = viewerMemberId ? sideOf(m, viewerMemberId) ?? 'spectator' : 'spectator';
  const chaser = other(m.firstSide);
  const { rows, state } = computeReleased(m);
  const byKey = new Map(rows.map((r, i) => [`${r.a.id}|${r.b.id}`, { r, step: state.steps[i] }]));
  const cells: MatchCell[] = chaseOrder(m).map((p) => {
    const key = pairKey(p);
    const base = { aHole: p.a.number, bHole: p.b.number, parA: p.a.par, parB: p.b.par, strokesA: m.plan.strokesA[p.a.id] ?? 0, strokesB: m.plan.strokesB[p.b.id] ?? 0 };
    const hit = m.released.includes(key) ? byKey.get(key) : undefined;
    if (hit && hit.step) {
      return { kind: 'released', ...base, aGross: hit.r.grossA!, bGross: hit.r.grossB!, winner: hit.step.winner, lead: hit.step.lead };
    }
    let own: number | null = null;
    if (viewer === m.firstSide) own = m.sealed[viewer]?.[viewer === 'A' ? p.a.id : p.b.id] ?? null;
    return { kind: 'concealed', ...base, own };
  });
  const order = chaseOrder(m);
  const next = order.find((p) => !m.released.includes(pairKey(p)));
  return {
    id: m.id, viewer, status: m.status, revision: m.revision, firstSide: m.firstSide,
    firstCardPosted: m.status !== 'accepted',
    cells, lead: state.lead, played: state.played,
    result: m.result ? { winner: m.result.winner, label: m.result.label, played: m.result.played } : null,
    nextHoleId: viewer === chaser && next && (m.status === 'first_submitted' || m.status === 'chase_in_progress') ? (chaser === 'A' ? next.a.id : next.b.id) : null,
  };
}
