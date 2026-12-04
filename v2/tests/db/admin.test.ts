// Club admin on real Postgres: the invite function (made as the admin, token only in the email), the admin reads,
// requests, suspension and roles. Synthetic people only.
import { beforeEach, describe, expect, it } from 'vitest';
import { handleInvite, parseInvite, type Mailer } from '../../server/invite';
import type { Pool } from '../../server/http';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OLIVE = 1, BOB = 2, NEW = 5;
const APP = 'https://press.example.test';
let db: PG, ids: Record<number, string>, mem: Record<number, string>, sent: Array<{ email: string; link: string }>, mailOk: boolean;

const pool = (): Pool => ({ begin: (f) => (db as unknown as { transaction<T>(g: (tx: { query(s: string, a?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }) => Promise<T>): Promise<T> }).transaction((tx) => f(async (s, a = []) => (await tx.query(s, a)).rows)) });
const mail: Mailer = { send: async (email, link) => { if (!mailOk) return 'failed'; sent.push({ email, link }); return 'sent'; } };
const post = async (tok: string, body: unknown) => {
  const res = await handleInvite(new Request('https://x.test/functions/v1/invite', { method: 'POST', headers: { origin: APP, authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }), {
    pool: pool(), allowedOrigins: [APP], mail, appUrl: `${APP}/v2/#/play`,
    verifyToken: async (t) => ({ 'tok-olive': ids[OLIVE]!, 'tok-bob': ids[BOB]! } as Record<string, string>)[t] ?? null,
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
};
const q = <T = Record<string, unknown>>(uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<T>(db, sql, args));
const j = (uid: string, sql: string, args: unknown[] = []) => q<{ j: any }>(uid, sql, args).then((r) => r[0]!.j);

describe('invite command shapes', () => {
  it('normalises the email and refuses junk', () => {
    expect(parseInvite({ action: 'issue', email: '  Pat@Example.TEST ', name: 'Pat' })).toEqual({ action: 'issue', email: 'pat@example.test', name: 'Pat', days: 7 });
    expect(() => parseInvite({ action: 'issue', email: 'not-an-email' })).toThrow('does not look right');
    expect(() => parseInvite({ action: 'resend', invitationId: 'x' })).toThrow('The invitation is not valid.');
    expect(() => parseInvite({ action: 'issue', email: 'a@b.co', days: 90 })).toThrow('number of days');
  });
});

describe.skipIf(!hasPg)('club admin on the server', () => {
  beforeEach(async () => {
    sent = []; mailOk = true;
    db = await freshDb();
    ids = { [OLIVE]: await user(db, OLIVE, 'olive@example.test'), [BOB]: await user(db, BOB, 'bob@example.test') };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [ids[OLIVE]]), 'service_role');
    const t = (await q<{ token: string }>(ids[OLIVE]!, `select token from press.issue_invitation('bob@example.test')`))[0]!.token;
    mem = { [OLIVE]: (await q<{ id: string }>(ids[OLIVE]!, 'select id from press.members'))[0]!.id, [BOB]: (await q<{ m: string }>(ids[BOB]!, `select press.redeem_invitation($1, 'Bob') m`, [t]))[0]!.m };
  });

  it('an invitation goes out by email only; the new person joins with the link; the admin never sees the token', async () => {
    const r = await post('tok-olive', { action: 'issue', email: 'Pat@Example.test', name: 'Pat' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ emailed: true });
    expect(sent).toHaveLength(1);
    const token = /\?invite=([0-9a-f]{64})$/.exec(sent[0]!.link)![1]!;
    expect(sent[0]).toMatchObject({ email: 'pat@example.test', link: `${APP}/v2/?invite=${token}` });
    expect(r.text).not.toContain(token);
    // The admin's list shows it waiting, without the token.
    const list = await j(ids[OLIVE]!, 'select press.admin_invitations() j');
    expect(list.find((x: any) => x.email === 'pat@example.test')).toMatchObject({ state: 'pending', name: 'Pat', resent: 0 });
    expect(JSON.stringify(list)).not.toContain(token);
    // Resend: a new link, the old one stops working.
    const again = await post('tok-olive', { action: 'resend', invitationId: r.json.invitationId });
    expect(again.json.emailed).toBe(true);
    const token2 = /\?invite=([0-9a-f]{64})$/.exec(sent[1]!.link)![1]!;
    expect(token2).not.toBe(token);
    expect(await as(db, null, () => rows(db, 'select state from press.invitation_status($1)', [token]))).toEqual([{ state: 'invalid' }]);
    // The person signs in from the email (the sign-in service made and confirmed their account) and joins.
    const pat = await user(db, NEW, 'pat@example.test');
    const m = await q<{ m: string }>(pat, `select press.redeem_invitation($1, 'Pat') m`, [token2]);
    expect(m[0]!.m).toBeTruthy();
    expect((await j(ids[OLIVE]!, 'select press.admin_members() j')).map((x: any) => [x.name, x.role, x.status])).toEqual([['Bob', 'member', 'active'], ['Olive', 'owner', 'active'], ['Pat', 'member', 'active']]);
  });

  it('only admins invite; a failed email keeps the invitation and says so; duplicates are refused in plain words', async () => {
    expect(await post('tok-bob', { action: 'issue', email: 'eve@example.test' })).toMatchObject({ status: 403, json: { error: { message: 'Only a club admin can do that.' } } });
    expect(sent).toEqual([]);
    mailOk = false;
    expect((await post('tok-olive', { action: 'issue', email: 'eve@example.test' })).json).toMatchObject({ emailed: false });
    mailOk = true;
    expect((await post('tok-olive', { action: 'issue', email: 'eve@example.test' })).json.error.message).toBe('That email already has an open invitation. Resend it instead.');
    expect((await post('tok-olive', { action: 'issue', email: 'bob@example.test' })).json.error.message).toBe('That email already belongs to a member.');
  });

  it('admin reads are for admins; requests can be answered once; suspension and roles follow the rules', async () => {
    for (const f of ['admin_members', 'admin_invitations', 'admin_invite_requests']) await expect(q(ids[BOB]!, `select press.${f}()`)).rejects.toThrow('Only a club admin');
    const req = (await q<{ r: string }>(ids[BOB]!, `select press.request_invite('Robin', 'robin@example.test', 'Thursdays') r`))[0]!.r;
    expect((await j(ids[OLIVE]!, 'select press.admin_invite_requests() j'))[0]).toMatchObject({ guestName: 'Robin', requestedBy: 'Bob', note: 'Thursdays' });
    await q(ids[OLIVE]!, `select press.close_invite_request($1, 'declined')`, [req]);
    await expect(q(ids[OLIVE]!, `select press.close_invite_request($1, 'invited')`, [req])).rejects.toThrow('already answered');
    expect(await j(ids[OLIVE]!, 'select press.admin_invite_requests() j')).toEqual([]);
    await q(ids[OLIVE]!, `select press.set_member_role($1, 'admin')`, [mem[BOB]]);
    expect((await j(ids[BOB]!, 'select press.admin_members() j')).find((x: any) => x.name === 'Bob').role).toBe('admin');
    await expect(q(ids[BOB]!, `select press.set_member_status($1, 'suspended')`, [mem[OLIVE]])).rejects.toThrow('owner cannot be suspended');
    await q(ids[OLIVE]!, `select press.set_member_status($1, 'suspended')`, [mem[BOB]]);
    await expect(q(ids[BOB]!, 'select press.admin_members()')).rejects.toThrow();
    // Every change is in the audit log.
    expect((await rows<{ action: string }>(db, `select action from press.audit order by id`)).map((x) => x.action)).toEqual(expect.arrayContaining(['close_invite_request', 'set_member_role', 'set_member_status']));
  });
});
