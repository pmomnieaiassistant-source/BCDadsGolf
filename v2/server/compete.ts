// The `compete` server function (spec §10): challenges and sealed async matches. It runs the same rule modules the
// app is tested against, holds the service key, and returns only what the caller may see.
//
// - `service` talks to the database with the service key (reads and writes the challenge and match tables).
// - `asUser` talks to the database as the signed-in golfer (used to write the chaser's own card, so the normal
//   round permissions and audit apply).
// Member text (reasons) is stored as plain data and capped; it is never interpreted.
import * as C from '../src/domain/competition/challenge';
import { planMatch, scoreMatch } from '../src/domain/competition/crossCourse';
import { commitChaseHole, newSession, sealFirstCard, viewFor, CommandError, type MatchSession, type SideId } from '../src/domain/competition/sealed';
import type { HoleSpec, LayoutSnapshot, TeeRating } from '../src/domain/golf/types';

export interface Sql { q<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<T[]> }
export interface Deps { service: Sql; asUser: Sql; authUid: string; now(): string; uuid(): string }

type TermsIn = Omit<C.Terms, 'version' | 'author'>;
export type CompeteCommand =
  | { action: 'offer'; requestId: string; opponent: string; terms: TermsIn }
  | { action: 'counter' | 'amend'; requestId: string; challengeId: string; terms: TermsIn }
  | { action: 'accept'; requestId: string; challengeId: string; version: number }
  | { action: 'decline' | 'withdraw'; requestId: string; challengeId: string; reason?: string }
  | { action: 'cancel'; requestId: string; challengeId: string; reason: string }
  | { action: 'declare'; requestId: string; challengeId: string; roundId: string }
  | { action: 'post_card'; requestId: string; challengeId: string }
  | { action: 'chase'; requestId: string; challengeId: string; expectedRevision: number; holeId: string; gross: number }
  | { action: 'settle'; requestId: string; challengeId: string }
  | { action: 'list' }
  | { action: 'view'; challengeId: string };

export class CompeteError extends Error { constructor(public code: 'forbidden' | 'conflict' | 'invalid' | 'state' | 'not_found', msg: string) { super(msg); } }

interface Member { id: string; club_id: string; display_name: string }
interface Row { id: string; club_id: string; proposer: string; opponent: string; doc: C.Challenge; revision: number }
interface RoundRow { id: string; created_by: string; layout_id: string; layout: { layoutId: string; version: number; courseName: string; tee: TeeRating | null; holes: HoleSpec[] }; scope: string; holes: HoleSpec[]; status: string; play_date: string }

const cap = (s: string | undefined, n = 200) => (s == null ? undefined : String(s).slice(0, n));

export async function compete(d: Deps, cmd: CompeteCommand): Promise<unknown> {
  const me = (await d.service.q<Member>('select id, club_id, display_name from press.member_for($1)', [d.authUid]))[0];
  if (!me?.id) throw new CompeteError('forbidden', 'Members only.');
  try {
    return await run(d, me, cmd);
  } catch (e) {
    if (e instanceof C.ChallengeError) throw new CompeteError(e.code === 'forbidden' ? 'forbidden' : e.code === 'stale' ? 'conflict' : e.code === 'invalid' ? 'invalid' : 'state', e.message);
    if (e instanceof CommandError) throw new CompeteError(e.code, e.message);
    throw e;
  }
}

async function run(d: Deps, me: Member, cmd: CompeteCommand): Promise<unknown> {
  const at = d.now();
  switch (cmd.action) {
    case 'list': {
      const rows = await d.service.q<Row>('select * from press.challenges where $1 in (proposer, opponent) order by updated_at desc limit 100', [me.id]);
      return rows.map((r) => summary(r.doc, me.id, at));
    }
    case 'view': {
      const r = await load(d, cmd.challengeId, me);
      const m = await loadMatch(d, r.id);
      return { challenge: summary(r.doc, me.id, at), match: m ? matchViewFor(m.session, r.doc, me.id) : null };
    }
    case 'offer': {
      const opp = (await d.service.q<{ id: string }>(`select id from press.members where id = $1 and club_id = $2 and status = 'active'`, [cmd.opponent, me.club_id]))[0];
      if (!opp) throw new CompeteError('invalid', 'Pick a member of your club to challenge.');
      const existing = (await d.service.q<Row>(`select * from press.challenges where proposer = $1 and doc->'seen' ? $2`, [me.id, cmd.requestId]))[0];
      if (existing) return summary(existing.doc, me.id, at); // a retried offer
      checkCourse(cmd.terms);
      const c = C.offer({ id: d.uuid(), requestId: cmd.requestId, proposer: me.id, opponent: opp.id, terms: cmd.terms, at });
      await d.service.q('insert into press.challenges (id, club_id, proposer, opponent, status, doc) values ($1, $2, $3, $4, $5, $6::jsonb)', [c.id, me.club_id, me.id, opp.id, c.status, JSON.stringify(c)]);
      return summary(c, me.id, at);
    }
    case 'counter': checkCourse(cmd.terms); return mutate(d, me, cmd.challengeId, (c) => C.counter(c, me.id, { requestId: cmd.requestId, terms: cmd.terms, at }));
    case 'amend': checkCourse(cmd.terms); return mutate(d, me, cmd.challengeId, (c) => C.proposeAmendment(c, me.id, { requestId: cmd.requestId, terms: cmd.terms, at }));
    case 'accept': return mutate(d, me, cmd.challengeId, (c) => C.accept(c, me.id, { requestId: cmd.requestId, version: cmd.version, at }));
    case 'decline': return mutate(d, me, cmd.challengeId, (c) => C.decline(c, me.id, { requestId: cmd.requestId, at, reason: cap(cmd.reason) }));
    case 'withdraw': return mutate(d, me, cmd.challengeId, (c) => C.withdraw(c, me.id, { requestId: cmd.requestId, at, reason: cap(cmd.reason) }));
    case 'cancel': return mutate(d, me, cmd.challengeId, (c) => C.cancel(c, me.id, { requestId: cmd.requestId, at, reason: cap(cmd.reason) ?? '' }));
    case 'declare': return declareRound(d, me, cmd);
    case 'post_card': return postCard(d, me, cmd);
    case 'chase': return chase(d, me, cmd);
    case 'settle': return settle(d, me, cmd);
  }
}

function checkCourse(t: TermsIn) {
  // Cross-course play stays behind its flag on the server too.
  if (t.course.kind === 'any') throw new CompeteError('invalid', 'Matches on different courses are not open yet.');
}

async function load(d: Deps, id: string, me: Member): Promise<Row> {
  const r = (await d.service.q<Row>('select * from press.challenges where id = $1', [id]))[0];
  if (!r || (r.proposer !== me.id && r.opponent !== me.id)) throw new CompeteError('not_found', 'No such challenge.');
  return r;
}

async function save(d: Deps, r: Row, c: C.Challenge, at: string) {
  const ok = await d.service.q('update press.challenges set doc = $1::jsonb, status = $2, revision = revision + 1, updated_at = now() where id = $3 and revision = $4 returning revision', [JSON.stringify(c), C.statusAt(c, at), r.id, r.revision]);
  if (!ok.length) throw new CompeteError('conflict', 'This challenge changed on another device. Refresh and try again.');
}

/** Load, apply a rule, save with a revision check. One quiet retry: every rule is idempotent and re-checks state. */
async function mutate(d: Deps, me: Member, id: string, f: (c: C.Challenge) => C.Challenge) {
  const at = d.now();
  for (let attempt = 0; ; attempt++) {
    const r = await load(d, id, me);
    const next = f(r.doc);
    if (next === r.doc) return summary(r.doc, me.id, at);
    try { await save(d, r, next, at); return summary(next, me.id, at); }
    catch (e) { if (!(e instanceof CompeteError && e.code === 'conflict') || attempt > 0) throw e; }
  }
}

function summary(c: C.Challenge, viewer: string, at: string) {
  return {
    id: c.id, proposer: c.proposer, opponent: c.opponent, status: C.statusAt(c, at), versions: c.versions, acceptedVersion: c.acceptedVersion,
    amendment: c.amendment, declared: Object.keys(c.declared), myRound: c.declared[viewer]?.roundId ?? null, result: c.result, reason: c.reason,
    history: c.history, waitingOn: C.waitingOn(c, at), firstToPost: C.firstToPost(c),
  };
}

// ------------------------------------------------------------------ rounds for a challenge

async function roundOf(d: Deps, roundId: string) {
  return (await d.service.q<RoundRow>('select id, created_by, layout_id, layout, scope, holes, status, play_date::text from press.rounds where id = $1', [roundId]))[0];
}
async function pidOf(d: Deps, roundId: string, member: string) {
  return (await d.service.q<{ pid: string; index_at_start: string | null }>('select pid, index_at_start from press.round_players where round_id = $1 and member_id = $2', [roundId, member]))[0];
}
async function grossFor(d: Deps, roundId: string, pid: string) {
  const rows = await d.service.q<{ hole_id: string; gross: number }>('select hole_id, gross from press.hole_scores where round_id = $1 and pid = $2 and gross is not null', [roundId, pid]);
  return Object.fromEntries(rows.map((r) => [r.hole_id, r.gross])) as Record<string, number>;
}
const snapshot = (r: RoundRow): LayoutSnapshot => ({ layoutId: r.layout.layoutId, version: r.layout.version, courseName: r.layout.courseName, holes: r.holes, tee: r.layout.tee ? { ...r.layout.tee, rating: Number(r.layout.tee.rating), slope: Number(r.layout.tee.slope), par: Number(r.layout.tee.par) } : null });

async function declareRound(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'declare' }>) {
  const r = await load(d, cmd.challengeId, me);
  if (r.doc.seen.includes(cmd.requestId)) return summary(r.doc, me.id, d.now());
  const t = C.agreed(r.doc);
  if (!t) throw new CompeteError('state', 'Accept the terms first.');
  const round = await roundOf(d, cmd.roundId);
  const p = round ? await pidOf(d, round.id, me.id) : undefined;
  if (!round || !p) throw new CompeteError('invalid', 'Pick one of your own rounds.');
  if (round.status !== 'in_progress') throw new CompeteError('invalid', 'Declare a round before you play it.');
  if (Object.keys(await grossFor(d, round.id, p.pid)).length) throw new CompeteError('invalid', 'Declare a round before you play it.');
  if (round.scope !== t.holes) throw new CompeteError('invalid', t.holes === 'all' ? 'This challenge is over 18 holes.' : `This challenge is the ${t.holes} nine.`);
  if (t.course.kind === 'same' && round.layout_id !== t.course.layoutId) throw new CompeteError('invalid', 'Play the course and tees in the terms.');
  if (!t.reuseRound) {
    const used = await d.service.q(`select 1 from press.challenges where id <> $1 and jsonb_path_exists(doc->'declared', '$.*.roundId ? (@ == $rid)', jsonb_build_object('rid', $2::text))`, [r.id, round.id]);
    if (used.length) throw new CompeteError('invalid', 'That round already counts for another challenge.');
  }
  const next = C.declare(r.doc, me.id, { requestId: cmd.requestId, roundId: round.id, at: d.now() });
  await save(d, r, next, d.now());
  if (t.timing === 'async') {
    await d.service.q('insert into press.round_seals (round_id, challenge_id) values ($1, $2) on conflict (round_id) do update set active = true, challenge_id = excluded.challenge_id, lifted_at = null', [round.id, r.id]);
    if (next.declared[next.proposer] && next.declared[next.opponent]) await startMatch(d, r, next);
  }
  return summary(next, me.id, d.now());
}

async function startMatch(d: Deps, r: Row, c: C.Challenge) {
  const t = C.agreed(c)!;
  const side = async (member: string) => {
    const round = (await roundOf(d, c.declared[member]!.roundId))!;
    const p = (await pidOf(d, round.id, member))!;
    return { layout: snapshot(round), index: p.index_at_start == null ? null : Number(p.index_at_start), allowancePct: t.allowancePct };
  };
  const plan = planMatch(await side(c.proposer), await side(c.opponent));
  const first = C.firstToPost(c);
  const session = newSession({ id: r.id, members: { A: c.proposer, B: c.opponent }, firstSide: first === c.opponent ? 'B' : 'A', plan });
  await d.service.q('insert into press.matches (id, challenge_id, club_id, session) values ($1, $1, $2, $3::jsonb) on conflict (id) do nothing', [r.id, r.club_id, JSON.stringify(session)]);
}

async function loadMatch(d: Deps, challengeId: string) {
  return (await d.service.q<{ session: MatchSession; revision: number }>('select session, revision from press.matches where challenge_id = $1', [challengeId]))[0];
}
async function saveMatch(d: Deps, id: string, revision: number, s: MatchSession) {
  const ok = await d.service.q('update press.matches set session = $1::jsonb, revision = revision + 1, updated_at = now() where id = $2 and revision = $3 returning 1', [JSON.stringify(s), id, revision]);
  if (!ok.length) throw new CompeteError('conflict', 'This match changed on another device. Refresh and try again.');
}

/** What a golfer or a club member may see of a match. */
function matchViewFor(s: MatchSession, c: C.Challenge, viewer: string) {
  const golfer = viewer === c.proposer || viewer === c.opponent;
  const spectators = C.agreed(c)?.spectators ?? 'private';
  if (!golfer && spectators === 'private') return null;
  const v = viewFor(s, golfer ? viewer : null);
  if (!golfer && spectators === 'result_only') return { id: v.id, viewer: v.viewer, status: v.status, result: v.result };
  return v;
}

async function postCard(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'post_card' }>) {
  const r = await load(d, cmd.challengeId, me);
  const m = await loadMatch(d, r.id);
  if (!m) throw new CompeteError('state', 'Both golfers must declare a round first.');
  const side: SideId | null = m.session.members.A === me.id ? 'A' : m.session.members.B === me.id ? 'B' : null;
  if (side !== m.session.firstSide) throw new CompeteError('forbidden', 'Only the first golfer can post the first card.');
  if (m.session.status !== 'accepted') return matchViewFor(m.session, r.doc, me.id); // already posted: a retry
  const round = (await roundOf(d, r.doc.declared[me.id]!.roundId))!;
  if (round.status !== 'finished') throw new CompeteError('state', 'Finish your round, then post it.');
  const p = (await pidOf(d, round.id, me.id))!;
  const next = sealFirstCard(m.session, me.id, await grossFor(d, round.id, p.pid));
  await saveMatch(d, r.id, m.revision, next);
  return matchViewFor(next, r.doc, me.id);
}

async function chase(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'chase' }>) {
  const r = await load(d, cmd.challengeId, me);
  const m = await loadMatch(d, r.id);
  if (!m) throw new CompeteError('state', 'The chase has not started.');
  if (m.session.requests[cmd.requestId]) return matchViewFor(m.session, r.doc, me.id);
  // Check the move against the rules before touching the card, so a refused hole leaves no trace.
  const next = commitChaseHole(m.session, me.id, cmd);
  const roundId = r.doc.declared[me.id]!.roundId;
  const p = (await pidOf(d, roundId, me.id))!;
  await d.asUser.q('select press.set_score($1, $2, $3, $4::jsonb, $5)', [roundId, p.pid, cmd.holeId, JSON.stringify({ gross: cmd.gross }), `chase:${cmd.requestId}`]);
  await saveMatch(d, r.id, m.revision, next);
  if (next.result) await finishChallenge(d, r, next, d.now(), `result:${r.id}`);
  return matchViewFor(next, r.doc, me.id);
}

async function finishChallenge(d: Deps, r0: Row, s: MatchSession, at: string, requestId: string) {
  const r = (await d.service.q<Row>('select * from press.challenges where id = $1', [r0.id]))[0]!;
  const w = s.result!.winner;
  const winner = w === 'halve' ? null : s.members[w];
  const next = C.recordResult(r.doc, { requestId, winner, label: s.result!.label, at });
  if (next !== r.doc) await save(d, r, next, at);
  await d.service.q('update press.round_seals set active = false, lifted_at = now() where challenge_id = $1 and active', [r.id]);
}

/** Same-time challenges: once both declared rounds are finished, the server scores them together. */
async function settle(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'settle' }>) {
  const r = await load(d, cmd.challengeId, me);
  const t = C.agreed(r.doc);
  if (!t || t.timing !== 'same_time') throw new CompeteError('state', 'Only a same-day challenge is settled this way.');
  const c = r.doc;
  if (!c.declared[c.proposer] || !c.declared[c.opponent]) throw new CompeteError('state', 'Both golfers must declare a round first.');
  const sides = await Promise.all([c.proposer, c.opponent].map(async (member) => {
    const round = (await roundOf(d, c.declared[member]!.roundId))!;
    const p = (await pidOf(d, round.id, member))!;
    return { round, gross: await grossFor(d, round.id, p.pid), index: p.index_at_start == null ? null : Number(p.index_at_start) };
  }));
  const [A, B] = sides as [typeof sides[0], typeof sides[0]];
  if (A.round.status !== 'finished' || B.round.status !== 'finished') throw new CompeteError('state', 'Both rounds must be finished.');
  const plan = planMatch({ layout: snapshot(A.round), index: A.index, allowancePct: t.allowancePct }, { layout: snapshot(B.round), index: B.index, allowancePct: t.allowancePct });
  if (!plan.eligible) throw new CompeteError('invalid', plan.problems.join(' '));
  const { state } = scoreMatch(plan, A.gross, B.gross);
  if (!state.decided) throw new CompeteError('state', 'Some holes have no score yet.');
  const winner = state.decided.winner === 'halve' ? null : state.decided.winner === 'A' ? c.proposer : c.opponent;
  return mutate(d, me, r.id, (x) => C.recordResult(x, { requestId: cmd.requestId, winner, label: state.decided!.label, at: d.now() }));
}
