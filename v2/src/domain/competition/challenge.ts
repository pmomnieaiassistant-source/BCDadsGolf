// One-off head-to-head challenges (spec §10.1). Terms are versioned; a counter makes a new version and voids any
// earlier acceptance; accepted terms change only by a mutually accepted amendment before anyone declares a round.
// Nothing is ever deleted: withdrawn, declined, cancelled and expired challenges keep their reason.
// No stakes here: money between members lives in the ledger (src/domain/ledger).

export type Timing = 'same_time' | 'async';
export interface Terms {
  version: number;
  author: string; // member who wrote this version
  holes: 'all' | 'front' | 'back';
  course: { kind: 'same'; layoutId: string } | { kind: 'any' }; // 'any' = cross-course (gated)
  teePolicy: 'own' | 'same';
  allowancePct: number; // 0..100
  timing: Timing;
  firstPoster: 'proposer' | 'opponent' | 'first_declared'; // async only
  tie: 'halved' | 'playoff';
  spectators: 'scores' | 'result_only' | 'private';
  reuseRound: boolean; // may the same physical round also count elsewhere
  deadline: string; // ISO UTC: both rounds must be finished by then
}

export type Status = 'offered' | 'accepted' | 'declined' | 'withdrawn' | 'cancelled' | 'expired' | 'decided';

export interface Challenge {
  id: string;
  proposer: string;
  opponent: string;
  status: Status;
  versions: Terms[];
  acceptedVersion: number | null;
  amendment: number | null; // a proposed new version while the accepted one stays in force
  declared: Record<string, { roundId: string; at: string }>;
  result: null | { winner: string | null; label: string; at: string };
  reason: string | null;
  history: Array<{ at: string; by: string; what: string; version?: number }>;
  seen: string[];
  /** Set when this challenge is a championship fixture: its terms are the season's and cannot be changed or called off. */
  season?: { id: string; fixtureId: string; name: string; label: string };
}

export class ChallengeError extends Error { constructor(public code: string, msg: string) { super(msg); } }
const fail = (code: string, msg: string): never => { throw new ChallengeError(code, msg); };

export function validateTerms(t: Omit<Terms, 'version' | 'author'>, now: string): string[] {
  const p: string[] = [];
  if (!(Number.isInteger(t.allowancePct) && t.allowancePct >= 0 && t.allowancePct <= 100)) p.push('Handicap allowance must be 0 to 100%.');
  if (!(Date.parse(t.deadline) > Date.parse(now))) p.push('The deadline must be in the future.');
  if (Date.parse(t.deadline) - Date.parse(now) > 1000 * 60 * 60 * 24 * 120) p.push('Pick a deadline within four months.');
  if (t.timing === 'same_time' && t.firstPoster !== 'first_declared') p.push('Who posts first only applies when you play on different days.');
  if (t.course.kind === 'any' && t.teePolicy === 'same') p.push('On different courses each golfer plays their own tees.');
  return p;
}

const current = (c: Challenge) => c.versions[c.versions.length - 1]!;
const other = (c: Challenge, m: string) => (m === c.proposer ? c.opponent : m === c.opponent ? c.proposer : fail('forbidden', 'Only the two golfers can do that.'));
const once = (c: Challenge, requestId: string) => c.seen.includes(requestId);
const log = (c: Challenge, requestId: string, by: string, at: string, what: string, version?: number): Challenge =>
  ({ ...c, history: [...c.history, { at, by, what, ...(version ? { version } : {}) }], seen: [...c.seen, requestId] });

/** Status as of `now`: an open or accepted challenge past its deadline without a result is expired (kept, not deleted). */
export function statusAt(c: Challenge, now: string): Status {
  const live = c.status === 'offered' || c.status === 'accepted';
  return live && Date.parse(now) >= Date.parse((c.acceptedVersion ? c.versions[c.acceptedVersion - 1]! : current(c)).deadline) ? 'expired' : c.status;
}
const requireLive = (c: Challenge, now: string, want: Status[]) => {
  const s = statusAt(c, now);
  if (!want.includes(s)) fail('state', s === 'expired' ? 'This challenge has expired.' : `This challenge is ${s}.`);
};

export function offer(input: { id: string; requestId: string; proposer: string; opponent: string; terms: Omit<Terms, 'version' | 'author'>; at: string }): Challenge {
  if (input.proposer === input.opponent) fail('invalid', 'Pick someone else to challenge.');
  const p = validateTerms(input.terms, input.at);
  if (p.length) fail('invalid', p[0]!);
  return {
    id: input.id, proposer: input.proposer, opponent: input.opponent, status: 'offered',
    versions: [{ ...input.terms, version: 1, author: input.proposer }], acceptedVersion: null, amendment: null,
    declared: {}, result: null, reason: null, seen: [input.requestId], history: [{ at: input.at, by: input.proposer, what: 'offered', version: 1 }],
  };
}

/** Counter-offer: the golfer who did not write the latest version proposes new terms. Voids any acceptance. */
export function counter(c: Challenge, by: string, r: { requestId: string; terms: Omit<Terms, 'version' | 'author'>; at: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  requireLive(c, r.at, ['offered']);
  if (current(c).author === by) fail('turn', 'Waiting for the other golfer to answer your terms.');
  const p = validateTerms(r.terms, r.at);
  if (p.length) fail('invalid', p[0]!);
  const v = c.versions.length + 1;
  return log({ ...c, versions: [...c.versions, { ...r.terms, version: v, author: by }] }, r.requestId, by, r.at, 'countered', v);
}

export function accept(c: Challenge, by: string, r: { requestId: string; version: number; at: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  if (c.status === 'accepted' && c.amendment) return acceptAmendment(c, by, r);
  requireLive(c, r.at, ['offered']);
  const t = current(c);
  if (t.author === by) fail('turn', 'You wrote these terms; the other golfer accepts them.');
  if (r.version !== t.version) fail('stale', 'The terms changed. Read the new version before accepting.');
  return log({ ...c, status: 'accepted', acceptedVersion: t.version }, r.requestId, by, r.at, 'accepted', t.version);
}

export function decline(c: Challenge, by: string, r: { requestId: string; at: string; reason?: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  if (c.status === 'accepted' && c.amendment) {
    if (current(c).author === by) fail('turn', 'You proposed this change; withdraw it instead.');
    return log({ ...c, amendment: null }, r.requestId, by, r.at, 'declined change', current(c).version);
  }
  requireLive(c, r.at, ['offered']);
  if (current(c).author === by) fail('turn', 'You wrote these terms; withdraw the challenge instead.');
  return log({ ...c, status: 'declined', reason: r.reason?.slice(0, 200) ?? null }, r.requestId, by, r.at, 'declined');
}

export function withdraw(c: Challenge, by: string, r: { requestId: string; at: string; reason?: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  requireLive(c, r.at, ['offered']);
  if (current(c).author !== by) fail('turn', 'Decline instead: these are the other golfer’s terms.');
  return log({ ...c, status: 'withdrawn', reason: r.reason?.slice(0, 200) ?? null }, r.requestId, by, r.at, 'withdrew');
}

/** Before any round is declared, either golfer may propose a change. The accepted terms stay in force until the other accepts. */
export function proposeAmendment(c: Challenge, by: string, r: { requestId: string; terms: Omit<Terms, 'version' | 'author'>; at: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  requireLive(c, r.at, ['accepted']);
  if (Object.keys(c.declared).length) fail('locked', 'A round has been declared, so the terms are fixed.');
  if (c.amendment) fail('turn', 'A change is already waiting for an answer.');
  const p = validateTerms(r.terms, r.at);
  if (p.length) fail('invalid', p[0]!);
  const v = c.versions.length + 1;
  return log({ ...c, versions: [...c.versions, { ...r.terms, version: v, author: by }], amendment: v }, r.requestId, by, r.at, 'proposed change', v);
}

function acceptAmendment(c: Challenge, by: string, r: { requestId: string; version: number; at: string }): Challenge {
  const t = current(c);
  if (t.author === by) fail('turn', 'You proposed this change; the other golfer accepts it.');
  if (r.version !== t.version || c.amendment !== t.version) fail('stale', 'The proposed change is different now. Read it again.');
  if (Object.keys(c.declared).length) fail('locked', 'A round has been declared, so the terms are fixed.');
  return log({ ...c, acceptedVersion: t.version, amendment: null }, r.requestId, by, r.at, 'accepted change', t.version);
}

export function cancel(c: Challenge, by: string, r: { requestId: string; at: string; reason: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  requireLive(c, r.at, ['accepted']);
  if (Object.keys(c.declared).length) fail('locked', 'A round has been declared. Ask the club to void it instead.');
  if (!r.reason.trim()) fail('invalid', 'Say why, so the other golfer knows.');
  return log({ ...c, status: 'cancelled', reason: r.reason.trim().slice(0, 200) }, r.requestId, by, r.at, 'cancelled');
}

/** Each golfer names their round before playing it. It cannot be swapped later for a better card. */
export function declare(c: Challenge, by: string, r: { requestId: string; roundId: string; at: string }): Challenge {
  if (once(c, r.requestId)) return c;
  other(c, by);
  requireLive(c, r.at, ['accepted']);
  if (c.amendment) fail('turn', 'Answer the proposed change first.');
  if (c.declared[by]) fail('locked', 'You already declared a round for this challenge.');
  return log({ ...c, declared: { ...c.declared, [by]: { roundId: r.roundId, at: r.at } } }, r.requestId, by, r.at, 'declared');
}

/** Async: whose card is sealed first, by the agreed terms. null until it can be known. */
export function firstToPost(c: Challenge): string | null {
  const t = c.acceptedVersion ? c.versions[c.acceptedVersion - 1]! : null;
  if (!t || t.timing !== 'async') return null;
  if (t.firstPoster === 'proposer') return c.proposer;
  if (t.firstPoster === 'opponent') return c.opponent;
  const d = Object.entries(c.declared).sort((a, b) => a[1].at.localeCompare(b[1].at) || a[0].localeCompare(b[0]));
  return d[0]?.[0] ?? null;
}

export function recordResult(c: Challenge, r: { requestId: string; winner: string | null; label: string; at: string }): Challenge {
  if (once(c, r.requestId)) return c;
  if (c.status !== 'accepted') fail('state', 'Only an accepted challenge can have a result.');
  if (!c.declared[c.proposer] || !c.declared[c.opponent]) fail('state', 'Both golfers must declare a round first.');
  if (r.winner !== null && r.winner !== c.proposer && r.winner !== c.opponent) fail('invalid', 'The winner must be one of the two golfers.');
  return log({ ...c, status: 'decided', result: { winner: r.winner, label: r.label, at: r.at } }, r.requestId, 'system', r.at, 'decided');
}

export const agreed = (c: Challenge): Terms | null => (c.acceptedVersion ? c.versions[c.acceptedVersion - 1]! : null);
export const latest = current;
/** Whose move it is, for the inbox: the golfer who must answer the latest terms or proposed change. */
export function waitingOn(c: Challenge, now: string): string | null {
  const s = statusAt(c, now);
  if (s === 'offered' || (s === 'accepted' && c.amendment)) return other(c, current(c).author);
  if (s === 'accepted') return [c.proposer, c.opponent].find((m) => !c.declared[m]) ?? null;
  return null;
}

/**
 * A championship fixture as a challenge: already accepted on the season's terms (the golfers agreed to them by joining).
 * The organiser is recorded as the author of the terms. Deadline checks are the season's, so the usual four-month limit
 * does not apply.
 */
export function scheduled(input: { id: string; proposer: string; opponent: string; organizer: string; terms: Omit<Terms, 'version' | 'author'>; at: string; season: NonNullable<Challenge['season']> }): Challenge {
  if (input.proposer === input.opponent) fail('invalid', 'A fixture needs two golfers.');
  return {
    id: input.id, proposer: input.proposer, opponent: input.opponent, status: 'accepted',
    versions: [{ ...input.terms, version: 1, author: input.organizer }], acceptedVersion: 1, amendment: null,
    declared: {}, result: null, reason: null, seen: [`season:${input.season.fixtureId}`],
    history: [{ at: input.at, by: input.organizer, what: `scheduled: ${input.season.name}, ${input.season.label}`, version: 1 }],
    season: { ...input.season },
  };
}

/** The organiser closed a championship fixture without a played result (forfeit or void). */
export function closeForSeason(c: Challenge, r: { requestId: string; at: string; by: string; reason: string }): Challenge {
  if (c.seen.includes(r.requestId) || c.status === 'decided' || c.status === 'cancelled') return c;
  return log({ ...c, status: 'cancelled', reason: r.reason.slice(0, 200) }, r.requestId, r.by, r.at, 'settled by the organiser');
}
