// Authorization sweep: every press function a signed-in caller may run is called as someone who is NOT an active
// member (a stranger with a login, and a suspended member), with real ids from the club where a function takes one.
// Each must refuse, unless it is on the short reviewed list below; and whatever any of them answers must hold nothing
// of the club's. A new function that answers a non-member fails this test until it is reviewed and listed.
// Signed-out visitors (anon) may run only the invitation check and the guest scorecard calls (rounds and tournaments), which answer only
// for a live link's token.
import { beforeAll, describe, expect, it } from 'vitest';
import { as, freshDb, hasPg, rows, user, type PG } from './pg';

/** Reviewed: answers a non-member, by design, with nothing of the club's. */
const OPEN: Record<string, string> = {
  can_view_round: 'a yes/no about the caller; false for a non-member',
  is_member: 'a yes/no about the caller', is_admin: 'a yes/no about the caller', me: 'the caller, null for a non-member',
  course_handicap: 'arithmetic', holes_problem: 'checks a card the caller sends', holes_for: 'arithmetic on a card the caller sends',
  rating_for: 'arithmetic on a card the caller sends', token_hash: 'hashes what the caller sends', new_token: 'a random token',
  feature_on: 'the switches, already readable by any signed-in caller',
  invitation_status: 'the invitation check before joining', redeem_invitation: 'joining with an invitation',
  my_rounds: 'the caller’s own rounds: none', my_journal: 'the caller’s own notes: none', ghost_rounds: 'the caller’s own past rounds: none',
};
const ANON_OK = ['guest_set_score', 'guest_view', 'invitation_status', 'tour_guest_round', 'tour_guest_set_score', 'tour_guest_view'];

const R1 = '73000000-0000-4000-8000-000000000001';
let db: PG, owner: string, stranger: string, suspended: string, bob: string, ids: Record<string, string>;
const card = Array.from({ length: 9 }, (_, i) => ({ id: `h${i + 1}`, number: i + 1, par: 4, si: i + 1 }));
type Fn = { name: string; args: string; argnames: string[] | null; types: string[] };
let fns: Fn[];
// Things that belong to the club: none may reach a non-member.
const SECRETS = () => ['Bob Example', 'Harbor Links', R1, ids.bob!, ids.layout!, ids.course!, '17.3', 'Hit it fat on 4'];

const valueFor = (arg: string, type: string) => {
  const a = arg.toLowerCase();
  if (type === 'uuid') {
    if (a.includes('round')) return `'${R1}'::uuid`;
    if (a.includes('member') || a === 'p_for') return `'${ids.bob}'::uuid`;
    if (a.includes('layout') || a.includes('tee')) return `'${ids.layout}'::uuid`;
    if (a.includes('course')) return `'${ids.course}'::uuid`;
  }
  return `null::${type}`;
};

describe.skipIf(!hasPg)('authorization sweep', () => {
  beforeAll(async () => {
    db = await freshDb();
    owner = await user(db, 1, 'olive@example.test');
    await as(db, null, () => rows(db, `select press.bootstrap_owner($1, 'Sample Club', 'Olive')`, [owner]), 'service_role');
    await rows(db, 'update press.features set enabled = true'); // every switch on: the sweep must not lean on a switch
    const q = (uid: string, sql: string, args: unknown[] = []) => as(db, uid, () => rows<Record<string, unknown>>(db, sql, args));
    const join = async (n: number, email: string, name: string) => {
      const u = await user(db, n, email);
      const t = (await q(owner, 'select token from press.issue_invitation($1)', [email]))[0]!.token;
      const m = (await q(u, 'select press.redeem_invitation($1, $2) m', [t, name]))[0]!.m as string;
      return { u, m };
    };
    const b = await join(2, 'bob@example.test', 'Bob Example');
    bob = b.u;
    const s = await join(3, 'sam@example.test', 'Sam Example');
    suspended = s.u;
    await q(owner, `select press.set_member_status($1, 'suspended')`, [s.m]);
    stranger = await user(db, 9, 'stranger@example.test');
    const course = (await q(bob, `select press.add_course('Harbor Links', 'Coast') c`))[0]!.c as string;
    const layout = (await q(bob, `select press.save_layout($1, 'Blue', $2::jsonb, 35.1, 120) l`, [course, JSON.stringify(card)]))[0]!.l as string;
    ids = { bob: b.m, course, layout };
    await q(bob, 'select press.set_my_index(17.3, $1)', ['2026-01-01']);
    await q(bob, 'select press.start_round($1::jsonb)', [JSON.stringify({ id: R1, layout_id: layout, play_date: '2026-06-01', visibility: 'club', players: [{ pid: 'b', kind: 'member', member_id: b.m }] })]);
    await q(bob, 'select press.set_score($1, $2, $3, $4::jsonb, $5)', [R1, 'b', 'h1', JSON.stringify({ gross: 5 }), 's1']);
    await q(bob, 'select press.save_journal_note($1, $2, null, $3)', ['73000000-0000-4000-8000-0000000000a1', R1, 'Hit it fat on 4']);
    expect(JSON.stringify(await q(bob, 'select press.my_journal($1) j', [R1]))).toContain('Hit it fat on 4');
    fns = await rows<Fn>(db, `select p.proname name, pg_get_function_identity_arguments(p.oid) args, p.proargnames argnames,
        array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t) types
      from pg_proc p where p.pronamespace = 'press'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') order by 1, 2`);
  });

  it('finds the member functions to sweep', () => {
    expect(fns.length).toBeGreaterThan(60);
    expect(fns.map((f) => f.name)).not.toContain('current_index'); // tightened in 20270101150000
  });

  for (const who of ['stranger', 'suspended'] as const) {
    it(`a ${who} gets nothing from any of them`, async () => {
      const uid = who === 'stranger' ? stranger : suspended;
      const answered: string[] = [], leaks: string[] = [];
      for (const f of fns) {
        const call = `select press.${f.name}(${f.types.map((t, i) => valueFor(f.argnames?.[i] ?? '', t)).join(', ')}) x`;
        let out: unknown;
        try { out = await as(db, uid, () => rows(db, call)); } catch { continue; }
        if (!OPEN[f.name]) answered.push(`${f.name}(${f.args})`);
        const text = JSON.stringify(out);
        for (const s of SECRETS()) if (text.includes(s)) leaks.push(`${f.name} -> ${s}`);
      }
      expect(answered).toEqual([]);
      expect(leaks).toEqual([]);
    });
  }

  it('signed-out visitors may run only the invitation check and the guest scorecard', async () => {
    const open = (await rows<{ name: string }>(db, `select distinct p.proname name from pg_proc p
      where p.pronamespace = 'press'::regnamespace and has_function_privilege('anon', p.oid, 'execute') order by 1`)).map((r) => r.name);
    expect(open).toEqual(ANON_OK);
  });

  it('the same calls work for the member they belong to (the sweep is not passing by accident)', async () => {
    const got = await as(db, bob, () => rows<{ x: { name: string } }>(db, 'select press.my_profile() x'));
    expect(got[0]!.x.name).toBe('Bob Example');
    const state = await as(db, bob, () => rows<{ x: unknown }>(db, `select press.round_state('${R1}') x`));
    expect(JSON.stringify(state)).toContain('Harbor Links');
  });
});
