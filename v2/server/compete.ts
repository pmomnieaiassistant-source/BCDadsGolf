// The `compete` server function (spec §10): challenges and sealed async matches. It runs the same rule modules the
// app is tested against, holds the service key, and returns only what the caller may see.
//
// - `service` talks to the database with the service key (reads and writes the challenge and match tables).
// - `asUser` talks to the database as the signed-in golfer (used to write the chaser's own card, so the normal
//   round permissions and audit apply).
// Member text (reasons) is stored as plain data and capped; it is never interpreted.
import * as C from '../src/domain/competition/challenge';
import * as S from '../src/domain/competition/season';
import * as T from '../src/domain/competition/tournament';
import { checkRound, matchFromRound, type FromRound, type LinkedRound } from '../src/domain/competition/tournamentRounds';
import { planMatch, scoreMatch } from '../src/domain/competition/crossCourse';
import { commitChaseHole, newSession, sealFirstCard, viewFor, CommandError, type MatchSession, type SideId } from '../src/domain/competition/sealed';
import type { HoleSpec, LayoutSnapshot, TeeRating } from '../src/domain/golf/types';
import { summarize } from '../src/data/compete';
import { summaryOf } from '../src/data/tournaments';
import { gameResult, type Round } from '../src/domain/round/round';
import { formatById } from '../src/domain/games/registry';
import { gameNet, LedgerError } from '../src/domain/ledger/ledger';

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
  | { action: 'play_together'; requestId: string; challengeId: string; roundId: string }
  | { action: 'tour_card'; requestId: string; tournamentId: string; matchId: string; hole: number; won: T.CardHole | null }
  | { action: 'list' }
  | { action: 'view'; challengeId: string }
  | { action: 'season_create'; requestId: string; name: string; players: string[]; config: S.SeasonConfig }
  | { action: 'season_list' }
  | { action: 'season_view'; seasonId: string }
  | { action: 'season_playoffs'; requestId: string; seasonId: string; seeds: string[] }
  | { action: 'season_settle'; requestId: string; seasonId: string; fixtureId: string; outcome: 'A' | 'B' | 'void'; reason: string }
  | { action: 'tour_create'; requestId: string; plan: TourPlan }
  | { action: 'tour_list' }
  | { action: 'tour_view'; tournamentId: string }
  | { action: 'tour_update'; requestId: string; tournamentId: string; plan: TourPlan }
  | { action: 'tour_result'; requestId: string; tournamentId: string; matchId: string; winner: 0 | 1 | null; label: string }
  | { action: 'tour_correct'; requestId: string; tournamentId: string; matchId: string; result: { winner: 0 | 1 | null; label: string } | null; reason: string }
  | { action: 'tour_link'; requestId: string; tournamentId: string; matchId: string; roundId: string | null; guestPids?: Record<string, string> }
  | { action: 'ledger_post'; roundId: string };
export type TourPlan = Pick<T.Tournament, 'name' | 'startDate' | 'endDate' | 'teams' | 'sessions' | 'guests'>;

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
    if (e instanceof S.SeasonError) throw new CompeteError(e.code, e.message);
    if (e instanceof T.TournamentError) throw new CompeteError(e.code, e.message);
    if (e instanceof LedgerError) throw new CompeteError('invalid', e.message);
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
    case 'counter': await fixedTerms(d, me, cmd.challengeId); checkCourse(cmd.terms); return mutate(d, me, cmd.challengeId, (c) => C.counter(c, me.id, { requestId: cmd.requestId, terms: cmd.terms, at }));
    case 'amend': await fixedTerms(d, me, cmd.challengeId); checkCourse(cmd.terms); return mutate(d, me, cmd.challengeId, (c) => C.proposeAmendment(c, me.id, { requestId: cmd.requestId, terms: cmd.terms, at }));
    case 'accept': return mutate(d, me, cmd.challengeId, (c) => C.accept(c, me.id, { requestId: cmd.requestId, version: cmd.version, at }));
    case 'decline': await fixedTerms(d, me, cmd.challengeId); return mutate(d, me, cmd.challengeId, (c) => C.decline(c, me.id, { requestId: cmd.requestId, at, reason: cap(cmd.reason) }));
    case 'withdraw': await fixedTerms(d, me, cmd.challengeId); return mutate(d, me, cmd.challengeId, (c) => C.withdraw(c, me.id, { requestId: cmd.requestId, at, reason: cap(cmd.reason) }));
    case 'cancel': await fixedTerms(d, me, cmd.challengeId); return mutate(d, me, cmd.challengeId, (c) => C.cancel(c, me.id, { requestId: cmd.requestId, at, reason: cap(cmd.reason) ?? '' }));
    case 'declare': return declareRound(d, me, cmd);
    case 'post_card': return postCard(d, me, cmd);
    case 'chase': return chase(d, me, cmd);
    case 'settle': return settle(d, me, cmd);
    case 'play_together': return playTogether(d, me, cmd);
    case 'season_create': return seasonCreate(d, me, cmd);
    case 'season_list': {
      const rows = await d.service.q<{ doc: S.Season }>('select doc from press.seasons where club_id = $1 order by created_at desc limit 50', [me.club_id]);
      return rows.map(({ doc: x }) => ({ id: x.id, name: x.name, status: x.status, organizer: x.organizer, players: x.players, champion: x.champion, startDate: x.config.startDate, weeks: x.config.weeks, week: S.currentWeek(x, at) }));
    }
    case 'season_view': return { season: (await loadSeason(d, cmd.seasonId, me)).doc, now: at };
    case 'season_playoffs': return mutateSeason(d, me, cmd.seasonId, (x) => S.startPlayoffs(x, me.id, { requestId: cmd.requestId, seeds: cmd.seeds, at, days: x.config.weekDays }, seasonIds(d)));
    case 'season_settle': return seasonSettle(d, me, cmd);
    case 'tour_create': return tourCreate(d, me, cmd);
    case 'tour_list': {
      const rows = await d.service.q<{ doc: T.Tournament }>('select doc from press.tournaments where club_id = $1 order by created_at desc limit 50', [me.club_id]);
      return rows.map(({ doc }) => summaryOf(doc));
    }
    case 'tour_view': return refreshTour(d, me, cmd.tournamentId);
    case 'tour_link': return tourLink(d, me, cmd);
    case 'tour_card': return mutateTour(d, me, cmd.tournamentId, (t) => T.cardHole(t, me.id, { requestId: cmd.requestId, matchId: cmd.matchId, hole: cmd.hole, won: cmd.won, at: d.now() }));
    case 'ledger_post': return ledgerPost(d, me, cmd.roundId);
    case 'tour_update': await checkGolfers(d, me, cmd.plan); return mutateTour(d, me, cmd.tournamentId, (t) => T.update(t, me.id, { requestId: cmd.requestId, at, ...cmd.plan }));
    case 'tour_result': return mutateTour(d, me, cmd.tournamentId, (t) => T.record(t, me.id, { requestId: cmd.requestId, matchId: cmd.matchId, winner: cmd.winner, label: cmd.label, at }));
    case 'tour_correct': return mutateTour(d, me, cmd.tournamentId, (t) => T.correct(t, me.id, { requestId: cmd.requestId, matchId: cmd.matchId, result: cmd.result, reason: cmd.reason, at }));
  }
}

/** A championship match keeps the season's terms: nobody counters, amends, declines or calls it off. */
async function fixedTerms(d: Deps, me: Member, id: string) {
  if ((await load(d, id, me)).doc.season) throw new CompeteError('state', 'This is a championship match: its terms are the season’s. Ask the organiser if it cannot be played.');
}

function checkCourse(t: TermsIn) {
  // Matches on different courses were switched on by the owner (2026-12-04). Each golfer then plays their own tees.
  if (t.course.kind === 'any' && t.teePolicy !== 'own') throw new CompeteError('invalid', 'On different courses each golfer plays their own tees.');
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

const summary = summarize;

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
  await seasonResult(d, next);
}

/**
 * A challenge played together, in one round: whoever keeps score names the round for both golfers at once (they agreed
 * to play together). Both must be in it, the round must fit the terms, and neither may have a score yet.
 */
async function playTogether(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'play_together' }>) {
  const r = await load(d, cmd.challengeId, me);
  if (r.doc.seen.includes(cmd.requestId)) return summary(r.doc, me.id, d.now());
  if (me.id !== r.doc.proposer && me.id !== r.doc.opponent) throw new CompeteError('forbidden', 'Only the two golfers can do that.');
  const t = C.agreed(r.doc);
  if (!t) throw new CompeteError('state', 'Accept the terms first.');
  if (t.timing !== 'same_time') throw new CompeteError('state', 'Only a challenge played together shares one round.');
  if (Object.keys(r.doc.declared).length) throw new CompeteError('state', 'A round is already named for this challenge.');
  const round = await roundOf(d, cmd.roundId);
  if (!round || round.created_by !== me.id) throw new CompeteError('invalid', 'Pick a round you keep score for.');
  if (round.status !== 'in_progress') throw new CompeteError('invalid', 'Name the round before you play it.');
  if (round.scope !== t.holes) throw new CompeteError('invalid', t.holes === 'all' ? 'This challenge is over 18 holes.' : `This challenge is the ${t.holes} nine.`);
  if (t.course.kind === 'same' && round.layout_id !== t.course.layoutId) throw new CompeteError('invalid', 'Play the course and tees in the terms.');
  for (const member of [r.doc.proposer, r.doc.opponent]) {
    const p = await pidOf(d, round.id, member);
    if (!p) throw new CompeteError('invalid', 'Both golfers must be in the round.');
    if (Object.keys(await grossFor(d, round.id, p.pid)).length) throw new CompeteError('invalid', 'Name the round before you play it.');
  }
  if (!t.reuseRound) {
    const used = await d.service.q(`select 1 from press.challenges where id <> $1 and jsonb_path_exists(doc->'declared', '$.*.roundId ? (@ == $rid)', jsonb_build_object('rid', $2::text))`, [r.id, round.id]);
    if (used.length) throw new CompeteError('invalid', 'That round already counts for another challenge.');
  }
  const at = d.now();
  const next = C.declare(C.declare(r.doc, r.doc.proposer, { requestId: cmd.requestId, roundId: round.id, at }), r.doc.opponent, { requestId: `${cmd.requestId}:2`, roundId: round.id, at });
  await save(d, r, next, at);
  return summary(next, me.id, at);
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
  const out = await mutate(d, me, r.id, (x) => C.recordResult(x, { requestId: cmd.requestId, winner, label: state.decided!.label, at: d.now() }));
  await seasonResult(d, (await load(d, r.id, me)).doc);
  return out;
}

// ------------------------------------------------------------------ championships

interface SeasonRow { id: string; club_id: string; doc: S.Season; revision: number }
const seasonIds = (d: Deps) => ({ fixture: () => d.uuid(), challenge: () => d.uuid() });
const ROUND = (s: S.Season, f: S.SeasonFixture) => {
  if (f.stage === 'regular') return `Week ${f.week}`;
  const n = s.bracket?.length ?? 1;
  const name = f.week === n ? 'Final' : f.week === n - 1 ? 'Semi-final' : f.week === n - 2 ? 'Quarter-final' : `Playoff round ${f.week}`;
  return f.game && f.game > 1 ? `${name}, game ${f.game}` : name;
};

async function loadSeason(d: Deps, id: string, me: Member): Promise<SeasonRow> {
  const r = (await d.service.q<SeasonRow>('select id, club_id, doc, revision from press.seasons where id = $1', [id]))[0];
  if (!r || r.club_id !== me.club_id) throw new CompeteError('not_found', 'No such championship.');
  return r;
}

/** Every fixture that needs a challenge gets one (idempotent: safe after a retry or a half-finished save). */
async function ensureChallenges(d: Deps, club: string, s: S.Season, only?: S.SeasonFixture[]) {
  const at = d.now();
  for (const f of only ?? s.fixtures) {
    if (!f.challengeId || f.b === '__bye__' || f.result) continue;
    const c = C.scheduled({
      id: f.challengeId, proposer: f.a, opponent: f.b, organizer: s.organizer, at,
      season: { id: s.id, fixtureId: f.id, name: s.name, label: ROUND(s, f) },
      terms: { holes: s.config.holes, course: s.config.course, teePolicy: s.config.course.kind === 'any' ? 'own' : 'same', allowancePct: s.config.allowancePct, timing: 'async', firstPoster: 'proposer', tie: 'halved', spectators: 'scores', reuseRound: false, deadline: f.closes },
    });
    await d.service.q('insert into press.challenges (id, club_id, proposer, opponent, status, doc) values ($1, $2, $3, $4, $5, $6::jsonb) on conflict (id) do nothing', [c.id, club, c.proposer, c.opponent, c.status, JSON.stringify(c)]);
  }
}

async function seasonCreate(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'season_create' }>) {
  const prior = (await d.service.q<SeasonRow>(`select id, club_id, doc, revision from press.seasons where organizer = $1 and doc->'seen' ? $2`, [me.id, cmd.requestId]))[0];
  if (prior) { await ensureChallenges(d, me.club_id, prior.doc); return { season: prior.doc, now: d.now() }; }
  const players = [...new Set(cmd.players ?? [])];
  const found = await d.service.q<{ id: string }>(`select id from press.members where club_id = $1 and status = 'active' and id = any($2::uuid[])`, [me.club_id, players]);
  if (found.length !== players.length || players.length !== (cmd.players ?? []).length) throw new CompeteError('invalid', 'Pick active members of your club.');
  const course = cmd.config?.course;
  if (course?.kind === 'same' && !(await d.service.q('select 1 from press.layouts where id = $1', [course.layoutId])).length) throw new CompeteError('invalid', 'Pick a course from the club’s list.');
  const cfg: S.SeasonConfig = { startDate: String(cmd.config.startDate), weeks: Number(cmd.config.weeks), weekDays: Number(cmd.config.weekDays) as 7 | 14, holes: cmd.config.holes, course: course?.kind === 'same' ? { kind: 'same', layoutId: course.layoutId } : { kind: 'any' }, allowancePct: Number(cmd.config.allowancePct), points: { win: Number(cmd.config.points?.win), tie: Number(cmd.config.points?.tie), loss: Number(cmd.config.points?.loss) }, playoffSize: Number(cmd.config.playoffSize) as 0 | 2 | 4 | 8, bestOf: Number(cmd.config.bestOf) as 1 | 3, timeZone: String(cmd.config.timeZone) };
  const s = S.createSeason({ id: d.uuid(), requestId: cmd.requestId, name: String(cmd.name ?? '').slice(0, 80), organizer: me.id, players, config: cfg, at: d.now(), challengeId: () => d.uuid() });
  await d.service.q('insert into press.seasons (id, club_id, organizer, status, doc) values ($1, $2, $3, $4, $5::jsonb)', [s.id, me.club_id, me.id, s.status, JSON.stringify(s)]);
  await ensureChallenges(d, me.club_id, s);
  return { season: s, now: d.now() };
}

/** Load, apply a season rule, save with a revision check (one quiet retry), then open any new playoff challenges. */
async function mutateSeason(d: Deps, me: Member | null, id: string, f: (s: S.Season) => { season: S.Season; created: S.SeasonFixture[] }) {
  for (let attempt = 0; ; attempt++) {
    const r = me ? await loadSeason(d, id, me) : (await d.service.q<SeasonRow>('select id, club_id, doc, revision from press.seasons where id = $1', [id]))[0];
    if (!r) throw new CompeteError('not_found', 'No such championship.');
    const { season, created } = f(r.doc);
    if (season === r.doc) return { season, now: d.now() };
    const ok = await d.service.q('update press.seasons set doc = $1::jsonb, status = $2, revision = revision + 1, updated_at = now() where id = $3 and revision = $4 returning 1', [JSON.stringify(season), season.status, r.id, r.revision]);
    if (!ok.length) { if (attempt > 0) throw new CompeteError('conflict', 'This championship changed on another device. Refresh and try again.'); continue; }
    await ensureChallenges(d, r.club_id, season, created);
    return { season, now: d.now() };
  }
}

/** A championship match was decided: record it in its season. */
async function seasonResult(d: Deps, c: C.Challenge) {
  if (!c.season || !c.result) return;
  const r = c.result;
  await mutateSeason(d, null, c.season.id, (s) => S.recordFixture(s, c.season!.fixtureId, { winner: r.winner, label: r.label, at: r.at }, seasonIds(d)));
}

/** The organiser settles a fixture that was not played (forfeit or void). Its challenge is closed and any seal lifted. */
async function seasonSettle(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'season_settle' }>) {
  const reason = String(cmd.reason ?? '').slice(0, 200);
  const out = await mutateSeason(d, me, cmd.seasonId, (s) => S.adjudicate(s, me.id, { requestId: cmd.requestId, fixtureId: cmd.fixtureId, outcome: cmd.outcome, reason, at: d.now() }, seasonIds(d)));
  const f = out.season.fixtures.find((x) => x.id === cmd.fixtureId);
  if (f?.challengeId) {
    const r = (await d.service.q<Row>('select * from press.challenges where id = $1', [f.challengeId]))[0];
    if (r) {
      const next = C.closeForSeason(r.doc, { requestId: `settle:${cmd.requestId}`, at: d.now(), by: me.id, reason });
      if (next !== r.doc) await save(d, r, next, d.now());
      await d.service.q('update press.round_seals set active = false, lifted_at = now() where challenge_id = $1 and active', [r.id]);
    }
  }
  return out;
}

// ------------------------------------------------------------------ tournaments

interface TourRow { id: string; club_id: string; doc: T.Tournament; revision: number }

async function loadTour(d: Deps, id: string, me: Member): Promise<TourRow> {
  const r = (await d.service.q<TourRow>('select id, club_id, doc, revision from press.tournaments where id = $1', [id]))[0];
  if (!r || r.club_id !== me.club_id) throw new CompeteError('not_found', 'No such tournament.');
  return r;
}

/** Every golfer on a team is an active member of the organiser's club, or a guest from the plan's own list. */
async function checkGolfers(d: Deps, me: Member, plan: TourPlan) {
  const all = [...new Set(plan.teams.flatMap((x) => x.players))].filter((x) => !T.isGuestId(x));
  const found = await d.service.q<{ id: string }>(`select id from press.members where club_id = $1 and status = 'active' and id = any($2::uuid[])`, [me.club_id, all]);
  if (found.length !== all.length) throw new CompeteError('invalid', 'Pick active members of your club.');
}

async function tourCreate(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'tour_create' }>) {
  const prior = (await d.service.q<TourRow>(`select id, club_id, doc, revision from press.tournaments where organizer = $1 and doc->'seen' ? $2`, [me.id, cmd.requestId]))[0];
  if (prior) return { tournament: prior.doc, now: d.now() }; // a retried create
  await checkGolfers(d, me, cmd.plan);
  const t = T.create({ id: d.uuid(), requestId: cmd.requestId, organizer: me.id, at: d.now(), ...cmd.plan });
  await d.service.q('insert into press.tournaments (id, club_id, organizer, doc) values ($1, $2, $3, $4::jsonb)', [t.id, me.club_id, me.id, JSON.stringify(t)]);
  return { tournament: t, now: d.now() };
}

/** Load, apply a tournament rule, save with a revision check (one quiet retry). */
async function mutateTour(d: Deps, me: Member, id: string, f: (t: T.Tournament) => T.Tournament) {
  for (let attempt = 0; ; attempt++) {
    const r = await loadTour(d, id, me);
    const t = f(r.doc);
    if (t === r.doc) return { tournament: t, now: d.now() };
    const ok = await d.service.q('update press.tournaments set doc = $1::jsonb, revision = revision + 1, updated_at = now() where id = $2 and revision = $3 returning 1', [JSON.stringify(t), r.id, r.revision]);
    if (ok.length) return { tournament: t, now: d.now() };
    if (attempt > 0) throw new CompeteError('conflict', 'This tournament changed on another device. Refresh and try again.');
  }
}

// ------------------------------------------------------------------ tournament matches scored from a round

/** The round as the tournament rules need it, read with the service key (the caller's rights are checked first). */
async function linkedRound(d: Deps, roundId: string, club: string): Promise<(LinkedRound & { created_by: string }) | null> {
  const r = (await d.service.q<{ id: string; club_id: string; created_by: string; scope: string; status: string; holes: HoleSpec[] }>(
    'select id, club_id, created_by, scope, status, holes from press.rounds where id = $1', [roundId]))[0];
  if (!r || r.club_id !== club) return null;
  const players = await d.service.q<{ pid: string; member_id: string | null; name: string; course_handicap: number | null }>(
    `select pid, member_id, name, course_handicap from press.round_players where round_id = $1 and kind <> 'ghost' order by ord`, [roundId]);
  const scores = await d.service.q<{ pid: string; hole_id: string; gross: number }>('select pid, hole_id, gross from press.hole_scores where round_id = $1 and gross is not null', [roundId]);
  const pickups = await d.service.q<{ player: string; hole_id: string }>(`select distinct e.event->>'player' player, e.event->>'holeId' hole_id from press.game_events e where e.round_id = $1 and e.event->>'type' = 'pickup'`, [roundId]);
  const sealed = (await d.service.q('select 1 from press.round_seals where round_id = $1 and active', [roundId])).length > 0;
  const gross: LinkedRound['gross'] = {};
  for (const x of scores) (gross[x.pid] ??= {})[x.hole_id] = x.gross;
  return {
    id: r.id, created_by: r.created_by, scope: r.scope, status: r.status, holes: r.holes, sealed, gross,
    players: players.map((p) => ({ pid: p.pid, memberId: p.member_id, name: p.name, courseHandicap: p.course_handicap == null ? null : Number(p.course_handicap) })),
    pickups: pickups.map((x) => ({ player: x.player, holeId: x.hole_id })),
  };
}

/**
 * Link the golfers' round to a match. The linker plays in that round (or started it), so nobody links a round they
 * are not part of; everyone in the match must be playing in it, over the match's holes.
 */
async function tourLink(d: Deps, me: Member, cmd: Extract<CompeteCommand, { action: 'tour_link' }>) {
  if (cmd.roundId) {
    const t = (await loadTour(d, cmd.tournamentId, me)).doc;
    const found = t.sessions.flatMap((s) => s.matches.map((m) => ({ s, m }))).find((x) => x.m.id === cmd.matchId);
    if (!found) throw new CompeteError('invalid', 'No such match.');
    if (!T.canRecord(t, found.m, me.id)) throw new CompeteError('forbidden', 'Only the golfers in this match, a captain or the organiser can link its round.');
    const r = await linkedRound(d, cmd.roundId, me.club_id);
    if (!r || (r.created_by !== me.id && !r.players.some((p) => p.memberId === me.id))) throw new CompeteError('invalid', 'Pick a round you are playing in.');
    checkRound(found.s, { ...found.m, guestPids: cmd.guestPids ?? null }, r);
  }
  await mutateTour(d, me, cmd.tournamentId, (t) => T.link(t, me.id, { requestId: cmd.requestId, matchId: cmd.matchId, roundId: cmd.roundId, guestPids: cmd.guestPids ?? null, at: d.now() }));
  return refreshTour(d, me, cmd.tournamentId);
}

/**
 * The tournament with every linked match worked out from its round: a decided match gets its result (once), the rest
 * show how they stand. A sealed round shows nothing until it is revealed. A round that no longer fits shows why.
 */
async function refreshTour(d: Deps, me: Member, id: string) {
  const t0 = (await loadTour(d, id, me)).doc;
  const live: Record<string, FromRound | { state: 'problem'; headline: string }> = {};
  const finals: Array<{ matchId: string; outcome: { winner: 0 | 1 | null; label: string } }> = [];
  const names: [string, string] = [t0.teams[0].name, t0.teams[1].name];
  for (const s of t0.sessions) for (const m of s.matches) {
    if (!m.roundId || m.result) continue;
    const r = await linkedRound(d, m.roundId, me.club_id);
    if (!r) { live[m.id] = { state: 'problem', headline: 'The linked round is not available.' }; continue; }
    try {
      const x = matchFromRound(s, m, r, names);
      live[m.id] = x;
      if (x.state === 'final') finals.push({ matchId: m.id, outcome: x.outcome });
    } catch (e) {
      if (!(e instanceof T.TournamentError)) throw e;
      live[m.id] = { state: 'problem', headline: e.message };
    }
  }
  const out = finals.length
    ? await mutateTour(d, me, id, (t) => finals.reduce((acc, f) => T.resultFromRound(acc, f.matchId, f.outcome, d.now()), t))
    : { tournament: t0, now: d.now() };
  return { ...out, live };
}

// ------------------------------------------------------------------ the money ledger: game stakes

/**
 * The money from each staked game in a finished round, worked out here from the round's own scores with the same
 * game rules the app shows (never sent by a phone), and written with press.ledger_put_game. Safe to run again: a
 * game already written is left alone unless its amounts changed (a corrected score), which its thread notes.
 */
async function ledgerPost(d: Deps, me: Member, roundId: string) {
  const r = (await d.asUser.q<{ r: Round }>('select press.round_state($1) r', [roundId]))[0]?.r;
  if (!r) throw new CompeteError('not_found', 'No such round.');
  if (r.status !== 'finished') throw new CompeteError('state', 'Game money is worked out once the round is finished.');
  const stakes = await d.service.q<{ game_id: string; cents: number }>('select game_id::text, cents from press.ledger_stakes where round_id = $1 order by game_id', [roundId]);
  const posted: string[] = [], skipped: Array<{ gameId: string; why: string }> = [];
  for (const s of stakes) {
    const g = r.games.find((x) => x.id === s.game_id);
    if (!g) continue;
    const res = gameResult(r, g);
    if (res.status !== 'complete') { skipped.push({ gameId: g.id, why: 'The game did not finish, so it has no result to pay out.' }); continue; }
    const member = (pid: string) => r.participants.find((p) => p.id === pid)?.memberId ?? null;
    if (g.playerIds.some((pid) => !member(pid))) { skipped.push({ gameId: g.id, why: 'Only games between members carry money.' }); continue; }
    const points = Object.fromEntries(g.playerIds.map((pid) => [member(pid)!, res.points[pid] ?? 0]));
    try {
      const net = gameNet(g.formatId, points, s.cents);
      const title = `${formatById(g.formatId)?.name ?? 'Game'} · ${r.layout.courseName}`.slice(0, 80);
      await d.service.q('select press.ledger_put_game($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)', [me.id, roundId, g.id, title, g.formatId, JSON.stringify(points), JSON.stringify(net)]);
      posted.push(g.id);
    } catch (e) {
      if (!(e instanceof LedgerError)) throw e;
      skipped.push({ gameId: g.id, why: e.message });
    }
  }
  return { posted, skipped };
}
