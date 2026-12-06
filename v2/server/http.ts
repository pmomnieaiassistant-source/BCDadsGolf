// The HTTP door for the `compete` server function. Runtime-neutral (web Request/Response), so the same code runs in
// an edge function and in tests. It:
// - answers only POST from the app's own address (CORS) and refuses anything else;
// - checks the caller's sign-in token with the sign-in service and uses only the id it returns (never an id sent
//   by the phone);
// - checks the shape of every command before the rules see it;
// - runs database work inside a transaction with a narrow role: `service_role` for the challenge tables, and
//   `authenticated` with the caller's id when writing their own card (so normal round rules and audit apply);
// - answers errors as {error:{code,message}} in plain words; anything unexpected becomes a generic message, and
//   only the error's code (never member text, never a score, never a key) is logged.
import { compete, CompeteError, type CompeteCommand, type Deps, type Sql, type TourPlan } from './compete';

export type Query = (sql: string, args?: unknown[]) => Promise<Array<Record<string, unknown>>>;
/** A database connection that can run a function inside one transaction. */
export interface Pool { begin<T>(f: (q: Query) => Promise<T>): Promise<T> }

export interface HttpEnv {
  pool: Pool;
  /** Who the token belongs to: the auth user id, or null when it is not a valid sign-in. */
  verifyToken(token: string): Promise<string | null>;
  allowedOrigins: readonly string[];
  now?(): string;
  uuid?(): string;
  log?(line: Record<string, unknown>): void;
}

const MAX_BODY = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BadRequest extends Error {}
export const str = (v: unknown, name: string, max = 100): string => { if (typeof v !== 'string' || !v || v.length > max) throw new BadRequest(`${name} is missing or too long.`); return v; };
export const uuid = (v: unknown, name: string): string => { if (typeof v !== 'string' || !UUID.test(v)) throw new BadRequest(`${name} is not valid.`); return v; };
export const int = (v: unknown, name: string, min: number, max: number): number => { if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new BadRequest(`${name} is not valid.`); return v as number; };
const optText = (v: unknown, name: string): string | undefined => (v == null ? undefined : str(v, name, 200));
const terms = (v: unknown) => { if (!v || typeof v !== 'object' || Array.isArray(v) || JSON.stringify(v).length > 4000) throw new BadRequest('The terms are not valid.'); return v as never; };

/** Check the command's shape. The rules check what the values mean. */
const side = (v: unknown): 0 | 1 | null => { if (v !== 0 && v !== 1 && v !== null) throw new BadRequest('Pick the winner.'); return v; };
const list = <T>(v: unknown, name: string, max: number, each: (x: unknown) => T): T[] => { if (!Array.isArray(v) || v.length > max) throw new BadRequest(`${name}: too many or not a list.`); return v.map(each); };
const obj = (v: unknown, name: string) => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new BadRequest(`${name} is not valid.`); return v as Record<string, unknown>; };
const oneOf = <T extends string>(v: unknown, name: string, ok: readonly T[]): T => { if (!ok.includes(v as T)) throw new BadRequest(`${name} is not valid.`); return v as T; };
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const GUEST = /^guest-[a-z0-9]{8}$/;
/** A golfer on a team or in a match: a member id, or a guest's id from the tournament's own list. */
const golfer = (v: unknown): string => (typeof v === 'string' && GUEST.test(v) ? v : uuid(v, 'A golfer'));

/** A tournament plan, rebuilt field by field so nothing else is stored. The rules (sizes, dates, teams) are checked by tournament.ts. */
export function tourPlan(v: unknown): TourPlan {
  if (JSON.stringify(v ?? null).length > 40000) throw new BadRequest('The plan is too big.');
  const p = obj(v, 'The plan');
  const team = (t: unknown) => { const o = obj(t, 'A team'); return { name: str(o.name, 'A team name', 30), captain: o.captain == null ? null : uuid(o.captain, 'A captain'), players: list(o.players, 'A team', 12, golfer) }; };
  const teams = list(p.teams, 'The teams', 2, team);
  if (teams.length !== 2) throw new BadRequest('A tournament has two teams.');
  const id = (x: unknown, name: string) => { const s = str(x, name, 40); if (!ID.test(s)) throw new BadRequest(`${name} is not valid.`); return s; };
  const sessions = list(p.sessions, 'The sessions', 12, (s) => {
    const o = obj(s, 'A session');
    return {
      id: id(o.id, 'A session id'), name: str(o.name, 'A session name', 40), date: str(o.date, 'A session day', 10),
      format: oneOf(o.format, 'A format', ['singles', 'fourball', 'foursomes', 'scramble'] as const), holes: oneOf(o.holes, 'The holes', ['all', 'front', 'back'] as const),
      points: int(o.points, 'The points', 1, 5),
      ...(o.allowancePct == null ? {} : { allowancePct: int(o.allowancePct, 'The handicap allowance', 0, 100) }),
      matches: list(o.matches, 'The matches', 12, (m) => { const mo = obj(m, 'A match'); const sides = list(mo.sides, 'A match', 2, (x) => list(x, 'A side', 2, golfer)); if (sides.length !== 2) throw new BadRequest('A match has two sides.'); return { id: id(mo.id, 'A match id'), sides: sides as [string[], string[]], result: null }; }),
    };
  });
  const guests = p.guests == null ? [] : list(p.guests, 'The guests', 12, (g) => {
    const o = obj(g, 'A guest');
    if (typeof o.id !== 'string' || !GUEST.test(o.id)) throw new BadRequest('A guest is not valid.');
    return { id: o.id, name: str(o.name, 'A guest name', 40) };
  });
  return { name: str(p.name, 'The name', 60), startDate: str(p.startDate, 'The first day', 10), endDate: str(p.endDate, 'The last day', 10), teams: teams as TourPlan['teams'], sessions, ...(guests.length ? { guests } : {}) };
}

export function parseCommand(b: unknown): CompeteCommand {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new BadRequest('Send a command.');
  const x = b as Record<string, unknown>;
  const req = () => str(x.requestId, 'The request id', 80);
  const ch = () => uuid(x.challengeId, 'The challenge');
  switch (x.action) {
    case 'list': return { action: 'list' };
    case 'view': return { action: 'view', challengeId: ch() };
    case 'offer': return { action: 'offer', requestId: req(), opponent: uuid(x.opponent, 'The opponent'), terms: terms(x.terms) };
    case 'counter': case 'amend': return { action: x.action, requestId: req(), challengeId: ch(), terms: terms(x.terms) };
    case 'accept': return { action: 'accept', requestId: req(), challengeId: ch(), version: int(x.version, 'The version', 1, 1000) };
    case 'decline': case 'withdraw': return { action: x.action, requestId: req(), challengeId: ch(), reason: optText(x.reason, 'The reason') };
    case 'cancel': return { action: 'cancel', requestId: req(), challengeId: ch(), reason: str(x.reason, 'The reason', 200) };
    case 'declare': return { action: 'declare', requestId: req(), challengeId: ch(), roundId: uuid(x.roundId, 'The round') };
    case 'play_together': return { action: 'play_together', requestId: req(), challengeId: ch(), roundId: uuid(x.roundId, 'The round') };
    case 'tour_card': {
      const won = x.won === null || x.won === undefined ? null : x.won === 0 || x.won === 1 || x.won === 'h' ? x.won : (() => { throw new BadRequest('Pick who won the hole.'); })();
      if (!Number.isInteger(x.hole) || (x.hole as number) < 1 || (x.hole as number) > 18) throw new BadRequest('No such hole.');
      return { action: 'tour_card', requestId: req(), tournamentId: uuid(x.tournamentId, 'The tournament'), matchId: str(x.matchId, 'The match', 40), hole: x.hole as number, won };
    }
    case 'post_card': case 'settle': return { action: x.action, requestId: req(), challengeId: ch() };
    case 'chase': return { action: 'chase', requestId: req(), challengeId: ch(), expectedRevision: int(x.expectedRevision, 'The revision', 0, 1_000_000), holeId: str(x.holeId, 'The hole', 64), gross: int(x.gross, 'The score', 1, 99) };
    case 'season_list': return { action: 'season_list' };
    case 'season_view': return { action: 'season_view', seasonId: uuid(x.seasonId, 'The championship') };
    case 'season_create': {
      const players = Array.isArray(x.players) && x.players.length <= 16 ? x.players.map((p) => uuid(p, 'A golfer')) : (() => { throw new BadRequest('Pick 2 to 16 golfers.'); })();
      const c = x.config;
      if (!c || typeof c !== 'object' || Array.isArray(c) || JSON.stringify(c).length > 2000) throw new BadRequest('The settings are not valid.');
      return { action: 'season_create', requestId: req(), name: str(x.name, 'The name', 60), players, config: c as never };
    }
    case 'season_playoffs': {
      const seeds = Array.isArray(x.seeds) && x.seeds.length <= 8 ? x.seeds.map((p) => uuid(p, 'A seed')) : (() => { throw new BadRequest('Pick the seeds.'); })();
      return { action: 'season_playoffs', requestId: req(), seasonId: uuid(x.seasonId, 'The championship'), seeds };
    }
    case 'season_settle': {
      if (x.outcome !== 'A' && x.outcome !== 'B' && x.outcome !== 'void') throw new BadRequest('Pick a result.');
      return { action: 'season_settle', requestId: req(), seasonId: uuid(x.seasonId, 'The championship'), fixtureId: str(x.fixtureId, 'The fixture', 80), outcome: x.outcome, reason: str(x.reason, 'The reason', 200) };
    }
    case 'tour_list': return { action: 'tour_list' };
    case 'ledger_post': return { action: 'ledger_post', roundId: uuid(x.roundId, 'The round') };
    case 'tour_view': return { action: 'tour_view', tournamentId: uuid(x.tournamentId, 'The tournament') };
    case 'tour_create': return { action: 'tour_create', requestId: req(), plan: tourPlan(x.plan) };
    case 'tour_update': return { action: 'tour_update', requestId: req(), tournamentId: uuid(x.tournamentId, 'The tournament'), plan: tourPlan(x.plan) };
    case 'tour_result': return { action: 'tour_result', requestId: req(), tournamentId: uuid(x.tournamentId, 'The tournament'), matchId: str(x.matchId, 'The match', 40), winner: side(x.winner), label: str(x.label, 'The score', 10) };
    case 'tour_link': return { action: 'tour_link', requestId: req(), tournamentId: uuid(x.tournamentId, 'The tournament'), matchId: str(x.matchId, 'The match', 40), roundId: x.roundId == null ? null : uuid(x.roundId, 'The round'),
      ...(x.guestPids == null ? {} : { guestPids: Object.fromEntries(Object.entries(obj(x.guestPids, 'The guests\' places')).slice(0, 4).map(([k, v]) => {
        if (!GUEST.test(k)) throw new BadRequest('A guest is not valid.');
        return [k, str(v, 'A place in the round', 64)];
      })) }) };
    case 'tour_correct': {
      const r = x.result == null ? null : (() => { const o = x.result as Record<string, unknown>; return { winner: side(o.winner), label: str(o.label, 'The score', 10) }; })();
      return { action: 'tour_correct', requestId: req(), tournamentId: uuid(x.tournamentId, 'The tournament'), matchId: str(x.matchId, 'The match', 40), result: r, reason: str(x.reason, 'The reason', 200) };
    }
    default: throw new BadRequest('Unknown action.');
  }
}

const STATUS: Record<string, number> = { invalid: 400, state: 409, conflict: 409, forbidden: 403, not_found: 404, unauthorized: 401, method: 405, too_large: 413, server: 500 };

/** Run one query in its own transaction under a narrow role. The caller's id is set only for `authenticated`. */
function roleSql(pool: Pool, role: 'service_role' | 'authenticated', authUid: string): Sql {
  return {
    q: <T,>(sql: string, args: unknown[] = []) => pool.begin(async (q) => {
      if (role === 'authenticated') {
        await q(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)`, [authUid, JSON.stringify({ sub: authUid, role: 'authenticated' })]);
      }
      await q(`set local role ${role}`);
      return (await q(sql, args)) as T[];
    }),
  };
}

/** What every function behind the door gets: narrow-role SQL for this caller. */
export interface Caller { service: Sql; asUser: Sql; authUid: string; now(): string; uuid(): string }
export class DoorError extends Error { constructor(public code: string, msg: string) { super(msg); } }

/**
 * The shared door: address, method, sign-in, body size and shape, then `run`. Errors become {error:{code,message}}.
 * `name` and the command's `action` are the only things logged with the outcome. `maxBody` raises the 64 KB body
 * limit for one function (the AI's card photo); the content is still checked field by field by `parse`.
 */
export async function door<C extends { action: string }>(req: Request, env: HttpEnv, name: string, parse: (b: unknown) => C, run: (c: Caller, cmd: C) => Promise<unknown>, opts: { maxBody?: number } = {}): Promise<Response> {
  const origin = req.headers.get('origin');
  const allowed = origin !== null && env.allowedOrigins.includes(origin);
  const cors: Record<string, string> = allowed
    ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' }
    : {};
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
  const fail = (code: string, message: string) => reply(STATUS[code] ?? 400, { error: { code, message } });
  const started = Date.now();

  if (req.method === 'OPTIONS') return allowed ? new Response(null, { status: 204, headers: cors }) : new Response(null, { status: 403 });
  if (origin !== null && !allowed) return fail('forbidden', 'Not allowed from this address.');
  if (req.method !== 'POST') return fail('method', 'Use POST.');

  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  const authUid = token ? await env.verifyToken(token).catch(() => null) : null;
  if (!authUid) return fail('unauthorized', 'Please sign in again.');

  const raw = await req.text();
  if (raw.length > (opts.maxBody ?? MAX_BODY)) return fail('too_large', 'That request is too large.');
  let cmd: C;
  try { cmd = parse(JSON.parse(raw)); }
  catch (e) { return fail('invalid', e instanceof BadRequest ? e.message : 'Send a command.'); }

  const caller: Caller = {
    service: roleSql(env.pool, 'service_role', authUid), asUser: roleSql(env.pool, 'authenticated', authUid), authUid,
    now: env.now ?? (() => new Date().toISOString()), uuid: env.uuid ?? (() => crypto.randomUUID()),
  };
  const log = (x: Record<string, unknown>) => env.log?.({ fn: name, action: cmd.action, ...x, ms: Date.now() - started });
  try {
    const out = await run(caller, cmd);
    log({ ok: true });
    return reply(200, out);
  } catch (e) {
    if (e instanceof CompeteError || e instanceof DoorError) { log({ ok: false, code: e.code }); return fail(e.code, e.message); }
    // A database function said no in plain words (raise exception), or something moved on another phone.
    const pg = e as { code?: string; message?: string };
    if (pg.code === '40001') { log({ ok: false, code: 'conflict' }); return fail('conflict', 'This changed on another device. Refresh and try again.'); }
    if ((pg.code === 'P0001' || pg.code === '42501') && typeof pg.message === 'string' && pg.message.length < 200) { log({ ok: false, code: 'refused' }); return fail(pg.code === '42501' ? 'forbidden' : 'invalid', pg.message); }
    log({ ok: false, code: 'server', pg: typeof pg.code === 'string' ? pg.code : null });
    return fail('server', 'Something went wrong. Try again in a moment.');
  }
}

export function handleCompete(req: Request, env: HttpEnv): Promise<Response> {
  return door(req, env, 'compete', parseCommand, (c, cmd) => compete(c satisfies Deps, cmd));
}

/** Ask the sign-in service who a token belongs to. A suspended or uninvited account still fails later (members only). */
export function supabaseVerifier(url: string, publishableKey: string, f: typeof fetch = fetch) {
  return async (token: string): Promise<string | null> => {
    const r = await f(`${url.replace(/\/$/, '')}/auth/v1/user`, { headers: { apikey: publishableKey, authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = (await r.json()) as { id?: unknown };
    return typeof u.id === 'string' && UUID.test(u.id) ? u.id : null;
  };
}
