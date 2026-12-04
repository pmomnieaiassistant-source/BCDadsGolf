// The compete function's HTTP door on real Postgres: sign-in check, address check, command shapes, narrow roles in
// each transaction, and plain-words errors that never carry a hidden score. Synthetic people only.
import { beforeEach, describe, expect, it } from 'vitest';
import { handleCompete, parseCommand, type HttpEnv, type Pool } from '../../server/http';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, EVE = 4;
const APP = 'https://press.example.test';
const R1 = '10000000-0000-4000-8000-0000000000a1', R2 = '10000000-0000-4000-8000-0000000000b2';
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const SENTINEL = /"(aGross|bGross|own|gross)":97\b/;
let db: PG, ids: Record<number, string>, mem: Record<number, string>, layout: string, logs: Array<Record<string, unknown>>;
let n = 0;

const pool = (): Pool => ({
  begin: (f) => (db as unknown as { transaction<T>(g: (tx: { query(s: string, a?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }) => Promise<T>): Promise<T> })
    .transaction((tx) => f(async (s, a = []) => (await tx.query(s, a)).rows)),
});
const env = (): HttpEnv => ({
  pool: pool(), allowedOrigins: [APP], log: (l) => logs.push(l),
  verifyToken: async (t) => ({ 'tok-olive': ids[OLIVE]!, 'tok-bob': ids[BOB]!, 'tok-eve': ids[EVE]! } as Record<string, string>)[t] ?? null,
  uuid: () => `30000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
});
const post = async (tok: string | null, body: unknown, init: { origin?: string | null; method?: string } = {}) => {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (tok) headers.authorization = `Bearer ${tok}`;
  if (init.origin !== null) headers.origin = init.origin ?? APP;
  const res = await handleCompete(new Request('https://x.test/functions/v1/compete', { method: init.method ?? 'POST', headers, body: init.method === 'GET' || init.method === 'OPTIONS' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), env());
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, json: text ? JSON.parse(text) : null };
};
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const terms = () => ({ holes: 'all', course: { kind: 'same', layoutId: layout }, teePolicy: 'same', allowancePct: 100, timing: 'async', firstPoster: 'proposer', tie: 'halved', spectators: 'scores', reuseRound: false, deadline: new Date(Date.now() + 14 * 864e5).toISOString() });

describe('command shapes', () => {
  it('checks types before the rules see anything', () => {
    expect(parseCommand({ action: 'list' })).toEqual({ action: 'list' });
    expect(() => parseCommand({ action: 'chase', requestId: 'r', challengeId: R1, expectedRevision: 1, holeId: 'h1', gross: 4.5 })).toThrow('The score is not valid.');
    expect(() => parseCommand({ action: 'view', challengeId: "x' or 1=1" })).toThrow('The challenge is not valid.');
    expect(() => parseCommand({ action: 'offer', requestId: 'r', opponent: R1, terms: 'all' })).toThrow('terms');
    expect(() => parseCommand({ action: 'drop_tables' })).toThrow('Unknown action.');
    expect(() => parseCommand([])).toThrow('Send a command.');
  });
});

describe.skipIf(!hasPg)('compete over HTTP', () => {
  beforeEach(async () => {
    logs = [];
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test'), [EVE]: await user(db, EVE, 'eve@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const t = (await q<{ token: string }>(ids[OLIVE]!, `select token from press.issue_invitation('bob@example.test')`))[0]!.token;
    mem = { [OLIVE]: (await q<{ id: string }>(ids[OLIVE]!, 'select id from press.members'))[0]!.id, [BOB]: (await q<{ m: string }>(ids[BOB]!, `select press.redeem_invitation($1, 'Bob') m`, [t]))[0]!.m };
    await q(ids[OLIVE]!, `select press.set_my_index(12.4, '2026-01-01')`);
    await q(ids[BOB]!, `select press.set_my_index(14.0, '2026-01-01')`);
    const course = (await q<{ c: string }>(ids[OLIVE]!, `select press.add_course('Harbor Links') c`))[0]!.c;
    layout = (await q<{ l: string }>(ids[OLIVE]!, `select press.save_layout($1, 'Blue', $2::jsonb, 71.2, 128) l`, [course, JSON.stringify(PARS.map((par, i) => ({ id: `h${i + 1}`, number: i + 1, par, si: ((i * 7) % 18) + 1 })))]))[0]!.l;
  });

  it('the door: address, method, sign-in, body', async () => {
    const pre = await post(null, null, { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(APP);
    expect((await post(null, null, { method: 'OPTIONS', origin: 'https://elsewhere.test' })).status).toBe(403);
    expect((await post('tok-olive', { action: 'list' }, { origin: 'https://elsewhere.test' })).status).toBe(403);
    expect((await post('tok-olive', null, { method: 'GET' })).status).toBe(405);
    expect(await post(null, { action: 'list' })).toMatchObject({ status: 401, json: { error: { code: 'unauthorized' } } });
    expect((await post('forged', { action: 'list' })).status).toBe(401);
    expect(await post('tok-olive', '{not json')).toMatchObject({ status: 400, json: { error: { code: 'invalid', message: 'Send a command.' } } });
    expect((await post('tok-olive', 'x'.repeat(70_000))).status).toBe(413);
    // Signed in but never invited: members only.
    expect(await post('tok-eve', { action: 'list' })).toMatchObject({ status: 403, json: { error: { message: 'Members only.' } } });
  });

  it('a whole sealed match over HTTP: roles switch per transaction, nothing hidden leaks, logs hold no scores', async () => {
    const offer = await post('tok-olive', { action: 'offer', requestId: 'o', opponent: mem[BOB], terms: terms() });
    expect(offer.status).toBe(200);
    const c = offer.json.id;
    expect((await post('tok-olive', { action: 'accept', requestId: 'a0', challengeId: c, version: 1 })).status).toBe(409); // must be the other golfer
    expect((await post('tok-bob', { action: 'accept', requestId: 'a', challengeId: c, version: 1 })).json.status).toBe('accepted');
    await q(ids[OLIVE]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R1, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: mem[OLIVE] }] })]);
    expect((await post('tok-olive', { action: 'declare', requestId: 'd1', challengeId: c, roundId: R1 })).status).toBe(200);
    for (let i = 1; i <= 18; i++) await q(ids[OLIVE]!, `select press.set_score($1, 'me', $2, $3::jsonb, $4)`, [R1, `h${i}`, JSON.stringify({ gross: i === 18 ? 97 : PARS[i - 1]! + 1 }), `s${i}`]);
    await q(ids[OLIVE]!, `select press.set_round_status($1, 'finished', 'f')`, [R1]);
    await q(ids[BOB]!, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R2, layout_id: layout, players: [{ pid: 'me', kind: 'member', member_id: mem[BOB] }] })]);
    expect((await post('tok-bob', { action: 'declare', requestId: 'd2', challengeId: c, roundId: R2 })).status).toBe(200);
    expect((await post('tok-olive', { action: 'post_card', requestId: 'p', challengeId: c })).json.status).toBe('first_submitted');
    let v = (await post('tok-bob', { action: 'view', challengeId: c })).json.match;
    // The chase writes Bob's own card as Bob (normal round rules), then reveals exactly one pair.
    const r = await post('tok-bob', { action: 'chase', requestId: 'c1', challengeId: c, expectedRevision: v.revision, holeId: 'h1', gross: 4 });
    expect(r.status).toBe(200);
    expect(r.json.cells.filter((x: any) => x.kind === 'released')).toHaveLength(1);
    expect(r.text).not.toMatch(SENTINEL);
    expect(await q(ids[BOB]!, 'select gross from press.hole_scores where round_id = $1', [R2])).toEqual([{ gross: 4 }]);
    // Stale copy: conflict, nothing written.
    v = r.json;
    expect((await post('tok-bob', { action: 'chase', requestId: 'c2', challengeId: c, expectedRevision: v.revision + 3, holeId: 'h2', gross: 4 })).status).toBe(409);
    expect(await q(ids[BOB]!, 'select count(*)::int n from press.hole_scores where round_id = $1', [R2])).toEqual([{ n: 1 }]);
    // Each transaction dropped its role: the connection is back to its own role afterwards.
    expect((await rows<{ r: string }>(db, 'select current_user r'))[0]!.r).not.toMatch(/service_role|authenticated/);
    // Logs carry ids of actions and codes only.
    expect(logs.length).toBeGreaterThan(5);
    expect(JSON.stringify(logs)).not.toMatch(/97|Bob|Olive|@/);
    expect(Object.keys(logs[0]!).sort()).toEqual(['action', 'fn', 'ms', 'ok']);
  });
});
