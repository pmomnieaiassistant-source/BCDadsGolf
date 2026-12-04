// Invitation-only membership on real Postgres (spec §19.2 tests). Synthetic users and emails only.
import { beforeEach, describe, expect, it } from 'vitest';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

const OWNER = 1, ADMIN = 2, BOB = 3, EVE = 4, CAROL = 5;
let db: PG;
let ids: Record<number, string>;

async function issue(by: string, email: string, days = 7) {
  return (await as(db, by, () => rows<{ invitation_id: string; token: string }>(db, 'select * from press.issue_invitation($1, null, $2)', [email, days])))[0]!;
}
const redeem = (uid: string, token: string, name = 'Someone') => as(db, uid, () => rows<{ m: string }>(db, 'select press.redeem_invitation($1, $2) m', [token, name])).then((r) => r[0]!.m);
const count = async (uid: string | null, table: string) => (await as(db, uid, () => rows<{ n: number }>(db, `select count(*)::int n from press.${table}`)))[0]!.n;

describe.skipIf(!hasPg)('invitation-only membership', () => {
  beforeEach(async () => {
    db = await freshDb();
    ids = {
      [OWNER]: await user(db, OWNER, 'owner@example.test'),
      [ADMIN]: await user(db, ADMIN, 'admin@example.test'),
      [BOB]: await user(db, BOB, 'bob@example.test'),
      [EVE]: await user(db, EVE, 'eve@example.test'),
      [CAROL]: await user(db, CAROL, 'carol@example.test', false),
    };
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive Owner')`, [ids[OWNER]]), 'service_role');
  });

  it('the owner is bootstrapped once, by the server only', async () => {
    await expect(as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Again', 'X')`, [ids[EVE]]), 'service_role')).rejects.toThrow('already set up');
    await expect(as(db, ids[EVE]!, () => rows(db, `select press.bootstrap_owner($1, 'Mine', 'Eve')`, [ids[EVE]]))).rejects.toThrow(/permission denied/i);
    await expect(as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Mine', 'Eve')`, [ids[EVE]]))).rejects.toThrow(/permission denied/i);
  });

  it('a signed-in account with no membership sees nothing and can do nothing', async () => {
    for (const t of ['clubs', 'members', 'invitations', 'audit', 'invite_requests']) expect(await count(ids[EVE]!, t)).toBe(0);
    await expect(as(db, ids[EVE]!, () => rows(db, `select * from press.issue_invitation('x@example.test')`))).rejects.toThrow('Members only');
    await expect(as(db, ids[EVE]!, () => rows(db, `select press.request_invite('G', 'g@example.test')`))).rejects.toThrow('Members only');
    // Writing tables directly is not possible for anyone but the functions.
    await expect(as(db, ids[EVE]!, () => rows(db, `insert into press.members (club_id, auth_user_id, display_name) select id, $1, 'Eve' from press.clubs`, [ids[EVE]]))).rejects.toThrow(/permission denied/i);
  });

  it('anonymous visitors can read nothing at all', async () => {
    for (const t of ['clubs', 'members', 'invitations', 'audit']) await expect(count(null, t)).rejects.toThrow(/permission denied/i);
  });

  it('invite -> verified matching email -> member; the token is stored only as a hash', async () => {
    const inv = await issue(ids[OWNER]!, 'Bob@Example.test ');
    expect(inv.token).toMatch(/^[0-9a-f]{64}$/);
    const raw = await rows(db, 'select * from press.invitations');
    expect(JSON.stringify(raw)).not.toContain(inv.token);
    expect(raw[0]).toMatchObject({ email: 'bob@example.test', state: 'pending' });
    expect(await as(db, null, () => rows(db, 'select * from press.invitation_status($1)', [inv.token]))).toEqual([{ email: 'bob@example.test', state: 'valid' }]);
    const m = await redeem(ids[BOB]!, inv.token, '  Bob  ');
    expect(await redeem(ids[BOB]!, inv.token, 'Bob')).toBe(m); // a retry after success returns the same membership
    expect(await count(ids[BOB]!, 'members')).toBe(2);
    expect((await as(db, ids[BOB]!, () => rows(db, 'select display_name, role from press.members order by role desc')))).toEqual([{ display_name: 'Olive Owner', role: 'owner' }, { display_name: 'Bob', role: 'member' }]);
    expect(await as(db, null, () => rows(db, 'select * from press.invitation_status($1)', [inv.token]))).toEqual([{ email: null, state: 'invalid' }]);
  });

  it('a forwarded link cannot enroll a different email; unverified email waits', async () => {
    const inv = await issue(ids[OWNER]!, 'bob@example.test');
    await expect(redeem(ids[EVE]!, inv.token)).rejects.toThrow('different email');
    const c = await issue(ids[OWNER]!, 'carol@example.test');
    await expect(redeem(ids[CAROL]!, c.token)).rejects.toThrow('Confirm your email');
    await db.query('update auth.users set email_confirmed_at = now() where id = $1', [ids[CAROL]]);
    await expect(redeem(ids[CAROL]!, c.token)).resolves.toBeTruthy();
  });

  it('expired, revoked, rotated and replayed links do not work; members cannot be duplicated', async () => {
    const a = await issue(ids[OWNER]!, 'bob@example.test');
    await db.query(`update press.invitations set expires_at = now() - interval '1 minute'`);
    await expect(redeem(ids[BOB]!, a.token)).rejects.toThrow('does not work');
    const again = (await as(db, ids[OWNER]!, () => rows<{ token: string }>(db, 'select * from press.resend_invitation($1)', [a.invitation_id])))[0]!;
    await expect(redeem(ids[BOB]!, a.token)).rejects.toThrow('does not work'); // old link died with the rotation
    await as(db, ids[OWNER]!, () => rows(db, 'select press.revoke_invitation($1)', [a.invitation_id]));
    await expect(redeem(ids[BOB]!, again.token)).rejects.toThrow('does not work');
    await expect(as(db, ids[OWNER]!, () => rows(db, 'select press.revoke_invitation($1)', [a.invitation_id]))).rejects.toThrow('Only an open');
    // A second account replaying a used link is refused.
    const e = await issue(ids[OWNER]!, 'eve@example.test');
    await redeem(ids[EVE]!, e.token);
    await db.query(`update auth.users set email = 'eve@example.test' where id = $1`, [ids[BOB]]); // pretend Bob changed his email to Eve's
    await expect(redeem(ids[BOB]!, e.token)).rejects.toThrow('does not work');
    await expect(issue(ids[OWNER]!, 'eve@example.test')).rejects.toThrow('already belongs');
    await expect(redeem(ids[BOB]!, 'not-a-token')).rejects.toThrow('does not work');
  });

  it('only admins issue invitations and see emails; members ask instead', async () => {
    const b = await issue(ids[OWNER]!, 'bob@example.test');
    await redeem(ids[BOB]!, b.token, 'Bob');
    await expect(issue(ids[BOB]!, 'friend@example.test')).rejects.toThrow('Only a club admin');
    expect(await count(ids[BOB]!, 'invitations')).toBe(0);
    expect(await count(ids[BOB]!, 'audit')).toBe(0);
    await as(db, ids[BOB]!, () => rows(db, `select press.request_invite('Pat', 'pat@example.test', 'plays Saturdays')`));
    expect(await count(ids[BOB]!, 'invite_requests')).toBe(1);
    expect(await count(ids[OWNER]!, 'invite_requests')).toBe(1);
    // members cannot read each other's auth ids
    await expect(as(db, ids[BOB]!, () => rows(db, 'select auth_user_id from press.members'))).rejects.toThrow(/permission denied/i);
  });

  it('roles: only the owner promotes; nobody becomes owner; admins cannot suspend the owner or other admins', async () => {
    const a = await issue(ids[OWNER]!, 'admin@example.test'); const am = await redeem(ids[ADMIN]!, a.token, 'Ada');
    const b = await issue(ids[OWNER]!, 'bob@example.test'); const bm = await redeem(ids[BOB]!, b.token, 'Bob');
    await expect(as(db, ids[BOB]!, () => rows(db, `select press.set_member_role($1, 'admin')`, [bm]))).rejects.toThrow('Only the owner');
    await as(db, ids[OWNER]!, () => rows(db, `select press.set_member_role($1, 'admin')`, [am]));
    await expect(as(db, ids[OWNER]!, () => rows(db, `select press.set_member_role($1, 'owner')`, [am]))).rejects.toThrow('admin or a member');
    await expect(as(db, ids[ADMIN]!, () => rows(db, `select press.set_member_role($1, 'admin')`, [bm]))).rejects.toThrow('Only the owner');
    const ownerId = (await rows<{ id: string }>(db, `select id from press.members where role = 'owner'`))[0]!.id;
    await expect(as(db, ids[ADMIN]!, () => rows(db, `select press.set_member_status($1, 'suspended')`, [ownerId]))).rejects.toThrow('owner cannot');
    // the admin can now issue invitations
    await expect(issue(ids[ADMIN]!, 'new@example.test')).resolves.toBeTruthy();
  });

  it('suspending a member removes all access at once; reactivating restores it', async () => {
    const b = await issue(ids[OWNER]!, 'bob@example.test'); const bm = await redeem(ids[BOB]!, b.token, 'Bob');
    await as(db, ids[OWNER]!, () => rows(db, `select press.set_member_status($1, 'suspended')`, [bm]));
    expect(await count(ids[BOB]!, 'members')).toBe(0);
    expect(await count(ids[BOB]!, 'clubs')).toBe(0);
    await expect(as(db, ids[BOB]!, () => rows(db, `select press.set_display_name('B')`))).rejects.toThrow('Members only');
    await as(db, ids[OWNER]!, () => rows(db, `select press.set_member_status($1, 'active')`, [bm]));
    expect(await count(ids[BOB]!, 'clubs')).toBe(1);
    const log = await as(db, ids[OWNER]!, () => rows<{ action: string }>(db, 'select action from press.audit order by id'));
    expect(log.map((x) => x.action)).toEqual(['bootstrap_owner', 'issue_invitation', 'redeem_invitation', 'set_member_status', 'set_member_status']);
  });
});
