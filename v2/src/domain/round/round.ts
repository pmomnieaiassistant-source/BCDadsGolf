// The round aggregate (spec §4, §5, §7). One canonical gross per (round, participant, actual hole); games reference it.
// Commands are pure: (round, command) -> new round. Every change bumps the revision and appends an audit event.
// Retries with the same requestId are no-ops, so an offline outbox can resend safely.
import { courseHandicap, parChoicesNeeded, ratingFor } from '../golf/handicap';
import { applyParChoices, selectScope, snapshot, validateHoles, type Scope } from '../golf/layout';
import { emptyScore, girOf, summarize, validateScorePatch } from '../golf/scores';
import type { HoleScore, HoleSpec, LayoutSnapshot, SubjectKind } from '../golf/types';
import { formatById } from '../games/registry';
import { eligibility, type GameContext, type GameEvent, type GamePlayer, type GameResult } from '../games/types';
import { checkGhostStrokes, ghostCourseHandicap, type GhostSource } from '../ghost/ghost';
import { shownNames } from './names';

export const ROUND_SCHEMA = 1;

export interface Participant {
  id: string; // round-scoped participant id
  kind: SubjectKind;
  name: string;
  memberId: string | null; // a member's stable id; null for guests and ghosts
  index: number | null; // snapshot at start
  courseHandicap: number | null; // snapshot at start; null when there is no index or no rating
  canScore: boolean; // the scorekeeper and each member for their own card
}

export interface GameInstance {
  id: string; formatId: string; rulesetVersion: string; settings: unknown;
  playerIds: string[]; holeIds: string[]; events: GameEvent[]; createdAt: string;
}

export interface ScoreEvent { kind: 'score' | 'game' | 'status'; requestId: string; actor: string; at: string; participantId?: string; holeId?: string; before?: unknown; after?: unknown; note?: string }

export interface Round {
  schema: number;
  id: string;
  createdBy: string; // member id
  createdAt: string; // UTC ISO
  playDate: string; // YYYY-MM-DD in the round's time zone
  timeZone: string; // IANA
  status: 'in_progress' | 'finished' | 'abandoned';
  visibility: 'private' | 'club';
  layout: Readonly<LayoutSnapshot>; // the tee's full card, frozen at start
  scope: Scope;
  holes: HoleSpec[]; // the holes played, in order, with this round's par choices applied
  unresolved: string[]; // slash holes still "don't know"
  parChoices: Record<string, number>; // this round's answers for slash holes (holeId -> par)
  participants: Participant[];
  scores: Record<string, Record<string, HoleScore>>; // participant -> holeId -> score
  games: GameInstance[];
  ghosts: Record<string, GhostSource>; // participant id -> frozen past round (read-only)
  audit: ScoreEvent[];
  seen: string[]; // applied requestIds (idempotency)
  revision: number;
}

export class RoundError extends Error { constructor(public code: string, msg: string) { super(msg); } }

export interface RoundDraft {
  id: string; createdBy: string; createdAt: string; playDate: string; timeZone: string;
  layout: LayoutSnapshot; scope: Scope; parChoices?: Record<string, number>;
  players: Array<{ id: string; kind: SubjectKind; name: string; memberId?: string | null; index: number | null; ghost?: GhostSource }>;
  games?: Array<{ id: string; formatId: string; settings?: unknown; playerIds: string[]; holeIds?: string[] }>;
  visibility?: 'private' | 'club';
}

/** Problems that stop Tee off, keyed to the setup row they belong to. Empty = ready. */
export function checkDraft(d: RoundDraft): Array<{ field: string; message: string }> {
  const p: Array<{ field: string; message: string }> = [];
  p.push(...validateHoles(d.layout.holes).map((x) => ({ field: 'course', message: x.message })));
  if (!d.players.length) p.push({ field: 'players', message: 'Add at least one player.' });
  if (d.players.length > 8) p.push({ field: 'players', message: 'A round has at most 8 players.' });
  if (new Set(d.players.map((x) => x.id)).size !== d.players.length) p.push({ field: 'players', message: 'A player is listed twice.' });
  d.players.forEach((x) => { if (!x.name.trim()) p.push({ field: 'players', message: 'Every player needs a name.' }); });
  if (d.layout.holes.length === 9 && d.scope !== 'all') p.push({ field: 'course', message: 'A nine-hole card is played as a whole.' });
  if (!p.length) {
    const { holes, unresolved } = applyParChoices(selectScope(d.layout.holes, d.scope), d.parChoices ?? {});
    for (const h of parChoicesNeeded(d.layout.tee, holes, unresolved)) p.push({ field: 'course', message: twoWayMessage(h) });
  }
  if (!p.length) {
    const r = tryBuild(d);
    if ('error' in r) p.push({ field: 'games', message: r.error });
  }
  return p;
}

function tryBuild(d: RoundDraft): Round | { error: string } {
  try { return startRound(d); } catch (e) { return { error: (e as Error).message }; }
}

/** Why a two-way hole must be set before tee off. */
export const twoWayMessage = (h: HoleSpec) => `Say whether hole ${h.number} plays as par ${h.par} or par ${h.altPar} today. It changes the course rating.`;

/** A ghost's agreed extra strokes go on top of its course handicap that day (negative: fewer strokes). */
export function withGhostStrokes(ch: number | null, strokes: number | undefined): number | null {
  const n = checkGhostStrokes(strokes);
  if (!n) return ch;
  if (ch == null) throw new RoundError('ghost', 'A ghost without a handicap on this tee cannot get extra strokes.');
  return ch + n;
}

/** Create the round. Everything a later rule needs is snapshotted here (layout, indexes, course handicaps). */
export function startRound(d: RoundDraft): Round {
  const scoped = selectScope(d.layout.holes, d.scope);
  const { holes, unresolved } = applyParChoices(scoped, d.parChoices ?? {});
  const open = parChoicesNeeded(d.layout.tee, holes, unresolved);
  if (open.length) throw new RoundError('par', twoWayMessage(open[0]!));
  const tee = ratingFor(d.layout.tee, holes);
  const ghosts: Record<string, GhostSource> = {};
  for (const x of d.players) {
    if (x.kind !== 'ghost') { if (x.ghost) throw new RoundError('ghost', 'Only a ghost player can have a past round.'); continue; }
    if (!x.ghost) throw new RoundError('ghost', 'Choose which past round the ghost plays.');
    if (holes.some((h) => x.ghost!.gross[h.id] == null)) throw new RoundError('ghost', 'That past round does not cover every hole of this round.');
    if (x.index !== x.ghost.indexAtPlay) throw new RoundError('ghost', 'A ghost keeps the handicap it had on the day.');
    ghosts[x.id] = x.ghost;
  }
  if (!d.players.some((x) => x.kind !== 'ghost')) throw new RoundError('ghost', 'A ghost needs someone to play against.');
  const participants: Participant[] = d.players.map((x) => ({
    id: x.id, kind: x.kind, name: x.name.trim().slice(0, 40), memberId: x.memberId ?? null,
    index: x.index,
    // A ghost from other tees or another course gets its handicap for where it played (ghostCourseHandicap).
    courseHandicap: withGhostStrokes(x.ghost ? ghostCourseHandicap(x.ghost, x.index, d.layout.tee, holes) : courseHandicap({ index: x.index, tee, holesPlayed: holes.length === 9 ? 9 : 18 }), x.ghost?.strokes),
    canScore: x.kind !== 'ghost',
  }));
  const base: Round = {
    schema: ROUND_SCHEMA, id: d.id, createdBy: d.createdBy, createdAt: d.createdAt, playDate: d.playDate, timeZone: d.timeZone,
    status: 'in_progress', visibility: d.visibility ?? 'private', layout: snapshot(d.layout), scope: d.scope, holes, unresolved, parChoices: { ...(d.parChoices ?? {}) },
    participants, scores: Object.fromEntries(participants.map((x) => [x.id, {}])), games: [], ghosts, audit: [], seen: [], revision: 1,
  };
  let r = base;
  for (const g of d.games ?? []) r = addGame(r, d.createdBy, { requestId: `start:${g.id}`, gameId: g.id, formatId: g.formatId, settings: g.settings, playerIds: g.playerIds, holeIds: g.holeIds, at: d.createdAt });
  return { ...r, revision: 1, audit: [], seen: [] };
}

// ------------------------------------------------------------------ commands

export interface ScoreCommand { requestId: string; expectedRevision?: number; participantId: string; holeId: string; patch: Partial<HoleScore>; at: string }

/** Actors who may write a participant's card: the round's creator (scorekeeper) or that member themself. */
export function canWrite(r: Round, actor: string, participantId: string) {
  const p = r.participants.find((x) => x.id === participantId);
  if (!p || !p.canScore) return false;
  return actor === r.createdBy || (p.memberId !== null && p.memberId === actor);
}

export function setScore(r: Round, actor: string, c: ScoreCommand): Round {
  if (r.seen.includes(c.requestId)) return r; // retry of something already applied
  if (r.status !== 'in_progress') throw new RoundError('closed', 'This round is finished. Reopen it to change a score.');
  if (c.expectedRevision !== undefined && c.expectedRevision !== r.revision) throw new RoundError('stale', 'This card changed on another device. Refresh and try again.');
  if (!canWrite(r, actor, c.participantId)) throw new RoundError('forbidden', 'You cannot change this player’s card.');
  const hole = r.holes.find((h) => h.id === c.holeId);
  if (!hole) throw new RoundError('hole', 'That hole is not part of this round.');
  const clean = validateScorePatch(c.patch, hole);
  const prev = r.scores[c.participantId]![c.holeId] ?? emptyScore(c.holeId);
  const merged: HoleScore = { ...prev, ...clean, revision: prev.revision + 1 };
  if (merged.gross != null && merged.putts != null && merged.putts > merged.gross) throw new RoundError('invalid', 'Putts cannot be more than the score.');
  if (merged.gross != null && merged.penalties != null && merged.penalties >= merged.gross) throw new RoundError('invalid', 'Penalty strokes are part of the score, so they must be fewer than it.');
  if (hole.par === 3) merged.teeDirection = 'na';
  if (merged.gir.source !== 'explicit') merged.gir = girOf({ ...merged, gir: { value: null, source: 'unknown' } }, hole.par);
  return {
    ...r,
    scores: { ...r.scores, [c.participantId]: { ...r.scores[c.participantId], [c.holeId]: merged } },
    audit: [...r.audit, { kind: 'score', requestId: c.requestId, actor, at: c.at, participantId: c.participantId, holeId: c.holeId, before: prev.gross, after: merged.gross }],
    seen: [...r.seen, c.requestId], revision: r.revision + 1,
  };
}

/** Resolve a slash hole for this round only (never the course). */
export function choosePar(r: Round, actor: string, c: { requestId: string; holeId: string; par: number; at: string }): Round {
  if (r.seen.includes(c.requestId)) return r;
  if (actor !== r.createdBy) throw new RoundError('forbidden', 'Only the scorekeeper can change the round’s par.');
  if (r.status !== 'in_progress') throw new RoundError('closed', 'This round is finished.');
  const base = selectScope(r.layout.holes, r.scope);
  const choices = { ...r.parChoices, [c.holeId]: c.par };
  const { holes, unresolved } = applyParChoices(base, choices);
  // A tee with a second rating: the course handicaps follow the choice (the same index, the rating for the new par).
  const tee = ratingFor(r.layout.tee, holes);
  // A ghost from other tees or another course compares its par with the par here, so it follows any par choice.
  const participants = r.participants.map((p) => {
    const g = r.ghosts[p.id];
    if (g?.rated) return { ...p, courseHandicap: withGhostStrokes(ghostCourseHandicap(g, p.index, r.layout.tee, holes), g.strokes) };
    return r.layout.tee?.long ? { ...p, courseHandicap: withGhostStrokes(courseHandicap({ index: p.index, tee, holesPlayed: holes.length === 9 ? 9 : 18 }), g?.strokes) } : p;
  });
  return { ...r, holes, unresolved, parChoices: choices, participants, audit: [...r.audit, { kind: 'status', requestId: c.requestId, actor, at: c.at, holeId: c.holeId, after: c.par, note: 'par' }], seen: [...r.seen, c.requestId], revision: r.revision + 1 };
}

export function gameContext(r: Round, g: Pick<GameInstance, 'playerIds' | 'holeIds'>): GameContext {
  const names = shownNames(r); // a ghost reads "Ghost Paul" in every game line, never just "Paul"
  const players: GamePlayer[] = g.playerIds.map((id) => {
    const p = r.participants.find((x) => x.id === id);
    if (!p) throw new RoundError('game', 'A game player is not in this round.');
    return { id: p.id, name: names[p.id] ?? p.name, kind: p.kind, courseHandicap: p.courseHandicap };
  });
  const holes = g.holeIds.map((id) => r.holes.find((h) => h.id === id)!).filter(Boolean);
  return { holes, players, mode: { asynchronous: false, crossCourse: false } };
}

export function addGame(r: Round, actor: string, c: { requestId: string; gameId: string; formatId: string; settings?: unknown; playerIds: string[]; holeIds?: string[]; at: string }): Round {
  if (r.seen.includes(c.requestId)) return r;
  if (actor !== r.createdBy) throw new RoundError('forbidden', 'Only the scorekeeper can add a game.');
  if (r.games.some((g) => g.id === c.gameId)) throw new RoundError('game', 'That game already exists.');
  const f = formatById(c.formatId);
  if (!f) throw new RoundError('game', 'Unknown game.');
  const inst = { playerIds: c.playerIds, holeIds: c.holeIds ?? r.holes.map((h) => h.id) };
  const ctx = gameContext(r, inst);
  if (ctx.holes.length !== inst.holeIds.length) throw new RoundError('game', 'A game hole is not part of this round.');
  const why = eligibility(f, ctx);
  if (why.length) throw new RoundError('game', `${f.name}: ${why[0]}`);
  const settings = f.validateSettings(c.settings ?? {}, ctx);
  const g: GameInstance = { id: c.gameId, formatId: f.id, rulesetVersion: f.rulesetVersion, settings, playerIds: [...c.playerIds], holeIds: inst.holeIds, events: [], createdAt: c.at };
  return { ...r, games: [...r.games, g], audit: [...r.audit, { kind: 'game', requestId: c.requestId, actor, at: c.at, note: `add ${f.id}` }], seen: [...r.seen, c.requestId], revision: r.revision + 1 };
}

export function addGameEvent(r: Round, actor: string, c: { requestId: string; gameId: string; event: GameEvent }): Round {
  if (r.seen.includes(c.requestId)) return r;
  const g = r.games.find((x) => x.id === c.gameId);
  if (!g) throw new RoundError('game', 'No such game.');
  const allowed = actor === r.createdBy || r.participants.some((p) => p.memberId === actor && g.playerIds.includes(p.id));
  if (!allowed) throw new RoundError('forbidden', 'Only a player in this game can make that call.');
  if (!g.holeIds.includes(c.event.holeId)) throw new RoundError('game', 'That hole is not part of this game.');
  const games = r.games.map((x) => (x.id === g.id ? { ...x, events: [...x.events, { ...c.event, by: actor }] } : x));
  return { ...r, games, audit: [...r.audit, { kind: 'game', requestId: c.requestId, actor, at: c.event.at, holeId: c.event.holeId, note: c.event.type }], seen: [...r.seen, c.requestId], revision: r.revision + 1 };
}

/** A required stat is only required of participants and holes actually in that game. Zero putts is a recorded value. */
export function requiresPutts(r: Round, pid: string, holeId: string): boolean {
  return r.games.some(g => g.playerIds.includes(pid) && g.holeIds.includes(holeId) && formatById(g.formatId)?.compatibility.needsPutts);
}
export function missingRequiredPutts(r: Round) {
  return r.participants.filter(p => p.canScore).map(p => ({ id: p.id, name: p.name,
    holes: r.holes.filter(h => requiresPutts(r, p.id, h.id) && r.scores[p.id]?.[h.id]?.putts == null).map(h => h.number)
  })).filter(p => p.holes.length);
}
export function setStatus(r: Round, actor: string, c: { requestId: string; status: Round['status']; at: string }): Round {
  if (r.seen.includes(c.requestId)) return r;
  if (actor !== r.createdBy) throw new RoundError('forbidden', 'Only the scorekeeper can finish or reopen the round.');
  if (c.status === 'finished' && r.status !== 'finished' && missingRequiredPutts(r).length) throw new RoundError('game', 'Enter putts for every player and hole in Snake before finishing.');
  if (c.status === 'finished' && r.status !== 'finished' && r.games.some(g => g.formatId === 'snake' && gameResult(r, g).needs)) throw new RoundError('game', 'Resolve who putted last in Snake before finishing.');
  return { ...r, status: c.status, audit: [...r.audit, { kind: 'status', requestId: c.requestId, actor, at: c.at, before: r.status, after: c.status }], seen: [...r.seen, c.requestId], revision: r.revision + 1 };
}

// ------------------------------------------------------------------ queries

/** A ghost's score on a hole shows only once every live golfer has a score there (score-only reveal). */
export function ghostRevealed(r: Round, holeId: string) {
  return r.participants.filter((p) => p.canScore).every((p) => r.scores[p.id]?.[holeId]?.gross != null);
}
export function ghostGross(r: Round, pid: string, holeId: string): number | null {
  const g = r.ghosts?.[pid];
  return g && ghostRevealed(r, holeId) ? g.gross[holeId] ?? null : null;
}

export function grossFor(r: Round): Record<string, Record<string, number | null>> {
  const out: Record<string, Record<string, number | null>> = Object.fromEntries(Object.entries(r.scores).map(([pid, s]) => [pid, Object.fromEntries(Object.values(s).map((x) => [x.holeId, x.gross]))]));
  for (const pid of Object.keys(r.ghosts ?? {})) out[pid] = Object.fromEntries(r.holes.map((h) => [h.id, ghostGross(r, pid, h.id)]));
  return out;
}
export function puttsFor(r: Round): Record<string, Record<string, number | null>> {
  return Object.fromEntries(Object.entries(r.scores).map(([pid, s]) => [pid, Object.fromEntries(Object.values(s).map((x) => [x.holeId, x.putts]))]));
}

export function gameResult(r: Round, g: GameInstance): GameResult {
  const f = formatById(g.formatId);
  if (!f) return { status: 'not_started', headline: 'Unknown game', points: {}, lines: [], needs: null };
  return f.compute({ ctx: gameContext(r, g), settings: g.settings, gross: grossFor(r), putts: puttsFor(r), events: g.events });
}

export function participantSummary(r: Round, pid: string) {
  if (r.ghosts?.[pid]) {
    const shown = Object.fromEntries(r.holes.map((h) => [h.id, { ...emptyScore(h.id), gross: ghostGross(r, pid, h.id) }]));
    return summarize(r.holes, shown, r.unresolved);
  }
  return summarize(r.holes, r.scores[pid] ?? {}, r.unresolved);
}

/** The first hole with a missing gross or required putts; else the last hole. */
export function nextHole(r: Round): HoleSpec {
  const live = r.participants.filter((p) => p.canScore);
  return r.holes.find((h) => live.some((p) => r.scores[p.id]?.[h.id]?.gross == null || (requiresPutts(r,p.id,h.id) && r.scores[p.id]?.[h.id]?.putts == null))) ?? r.holes[r.holes.length - 1]!;
}

/** What Finish has to tell the golfer before closing: never fabricate missing holes. */
export function finishReview(r: Round) {
  const missing = r.participants.filter((p) => p.canScore).map((p) => ({ id: p.id, name: p.name, holes: r.holes.filter((h) => r.scores[p.id]?.[h.id]?.gross == null).map((h) => h.number) })).filter((x) => x.holes.length);
  const provisional = r.games.filter((g) => gameResult(r, g).status !== 'complete').map((g) => g.id);
  return { missing, provisional, complete: missing.length === 0, missingPutts: missingRequiredPutts(r), unresolvedSnake: r.games.some(g => g.formatId === 'snake' && !!gameResult(r, g).needs) };
}
