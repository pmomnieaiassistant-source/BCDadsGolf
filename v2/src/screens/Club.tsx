// Club admin (spec §15): invite by email, resend or revoke, answer members' requests, suspend or restore a member,
// and (owner only) make someone an admin. Every action is checked again by the server and kept in its audit log.
import { useState } from 'react';
import { useApi, useLoad } from '../app/backend';
import { Empty, Top } from '../components/ui';
import type { AdminInvitation, AdminMember, AdminPort } from '../data/admin';

const day = (iso: string) => iso.slice(0, 10);
const STATE: Record<AdminInvitation['state'], string> = { pending: 'Waiting', redeemed: 'Joined', revoked: 'Cancelled', expired: 'Expired' };

export function ClubAdmin({ admin, back = '#/home' }: { admin: AdminPort; back?: string }) {
  const { me } = useApi();
  const [tick, setTick] = useState(0);
  const data = useLoad(async () => ({ members: await admin.members(), invitations: await admin.invitations(), requests: await admin.requests() }), [admin, tick]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { const r = await f(); setMsg({ text: r && typeof r === 'object' && 'emailed' in r && !(r as { emailed: boolean }).emailed ? 'Saved, but the email did not send. Try Resend in a minute.' : ok }); setTick((n) => n + 1); return true; }
    catch (e) { setMsg({ text: (e as Error).message, bad: true }); return false; }
    finally { setBusy(false); }
  };
  if (data.error) return <main><Top back={back} title="Club" /><p className="problem">{data.error}</p></main>;
  if (!data.data) return <main aria-busy="true"><Top back={back} title="Club" /></main>;
  const { members, invitations, requests } = data.data;
  const owner = me.role === 'owner';
  const open = invitations.filter((x) => x.state === 'pending' || x.state === 'expired');
  const past = invitations.filter((x) => x.state === 'redeemed' || x.state === 'revoked');

  return (
    <main>
      <Top back={back} title="Club" ctx={`${members.filter((m) => m.status === 'active').length} members`} />
      {msg && <p className={msg.bad ? 'problem' : 'small'} role="status">{msg.text}</p>}

      <h2>Invite someone</h2>
      <form className="card" onSubmit={(e) => { e.preventDefault(); void act(() => admin.invite(email, name.trim() || null), `Invitation sent to ${email.trim().toLowerCase()}.`).then((ok) => { if (ok) { setEmail(''); setName(''); } }); }}>
        <label className="field"><span>Email</span><input type="email" inputMode="email" autoComplete="off" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="field"><span>Name (optional, helps you remember)</span><input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
        <button className="btn primary" disabled={busy || !email.trim()}>Send invitation</button>
        <p className="small muted">They get an email with a link that works once, for 7 days, and only for that address.</p>
      </form>

      {requests.length > 0 && <>
        <h2>Asked for by members</h2>
        <ul className="list card" style={{ padding: '0 14px' }}>{requests.map((r) => (
          <li key={r.id} className="row" style={{ flexWrap: 'wrap' }}>
            <div className="grow"><div className="title">{r.guestName}</div><div className="small muted">{r.email} · asked by {r.requestedBy}</div>{r.note && <div className="small">{r.note}</div>}</div>
            <div className="btns">
              <button className="btn quiet" disabled={busy} onClick={() => void act(async () => { const res = await admin.invite(r.email, r.guestName); await admin.closeRequest(r.id, 'invited'); return res; }, `Invitation sent to ${r.email}.`)}>Invite</button>
              <button className="link" disabled={busy} onClick={() => void act(() => admin.closeRequest(r.id, 'declined'), 'Request declined.')}>Decline</button>
            </div>
          </li>
        ))}</ul>
      </>}

      <h2>Invitations</h2>
      {!open.length && <p className="small muted">No open invitations.</p>}
      <ul className="list card" style={{ padding: open.length ? '0 14px' : 0, display: open.length ? undefined : 'none' }}>{open.map((x) => (
        <li key={x.id} className="row" style={{ flexWrap: 'wrap' }}>
          <div className="grow"><div className="title">{x.name ?? x.email}</div><div className="small muted">{x.name ? `${x.email} · ` : ''}{STATE[x.state]}{x.state === 'pending' ? ` until ${day(x.expiresAt)}` : ''}{x.resent ? ` · resent ${x.resent}×` : ''}</div></div>
          <div className="btns">
            <button className="btn quiet" disabled={busy} onClick={() => void act(() => admin.resend(x.id), `Sent again to ${x.email}. The earlier link no longer works.`)}>Resend</button>
            {x.state === 'pending' && <button className="link" disabled={busy} onClick={() => { if (confirm(`Cancel the invitation for ${x.email}?`)) void act(() => admin.revoke(x.id), 'Invitation cancelled. Its link no longer works.'); }}>Cancel</button>}
          </div>
        </li>
      ))}</ul>
      {past.length > 0 && <details><summary className="small">Earlier invitations ({past.length})</summary>
        <ul className="list small" style={{ padding: 0 }}>{past.map((x) => <li key={x.id} className="row" style={{ minHeight: 0 }}><span className="grow">{x.name ?? x.email}</span><span className="muted">{STATE[x.state]} · {day(x.issuedAt)}</span></li>)}</ul>
      </details>}

      <h2>Members</h2>
      {!members.length && <Empty title="No members yet" />}
      <ul className="list card" style={{ padding: '0 14px' }}>{members.map((m) => <MemberRow key={m.id} m={m} meId={me.id} owner={owner} busy={busy} act={act} admin={admin} />)}</ul>
      <p className="small muted">A suspended member cannot sign in to the club. Their rounds stay as they are.{owner ? '' : ' Only the owner can make someone an admin.'}</p>

      {owner && <AiKeyCheck admin={admin} />}
    </main>
  );
}

/** Owner only: one tiny request to prove the saved AI key works. The server decides whether it is switched on. */
function AiKeyCheck({ admin }: { admin: AdminPort }) {
  const [tick, setTick] = useState(0);
  const st = useLoad(() => admin.aiCheckStatus(), [admin, tick]);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setMsg(null);
    try { await admin.aiCheck(); setMsg({ text: 'The AI key works. The request is in the usage log.' }); }
    catch (e) { setMsg({ text: (e as Error).message, bad: true }); }
    finally { setBusy(false); setTick((n) => n + 1); }
  };
  const s = st.data;
  return (
    <>
      <h2>AI</h2>
      <div className="card">
        {!s && !st.error && <p className="small muted" aria-busy="true">Checking…</p>}
        {st.error && <p className="problem">{st.error}</p>}
        {s?.state === 'unreachable' && <p className="small muted">The AI service is not set up yet.</p>}
        {s?.state === 'off' && <p className="small muted">The key test is switched off on the server.</p>}
        {s?.state === 'on' && <>
          <button className="btn quiet" disabled={busy || s.left <= 0} onClick={() => void run()}>Check the AI key</button>
          <p className="small muted">Sends a few words to the AI and back. {s.left} {s.left === 1 ? 'try' : 'tries'} left today.</p>
        </>}
        {msg && <p className={msg.bad ? 'problem' : 'small'} role="status">{msg.text}</p>}
      </div>
    </>
  );
}

function MemberRow({ m, meId, owner, busy, act, admin }: { m: AdminMember; meId: string; owner: boolean; busy: boolean; act: (f: () => Promise<unknown>, ok: string) => Promise<boolean>; admin: AdminPort }) {
  const role = m.role === 'owner' ? 'Owner' : m.role === 'admin' ? 'Admin' : 'Member';
  const self = m.id === meId;
  return (
    <li className="row" style={{ flexWrap: 'wrap' }}>
      <div className="grow"><div className="title">{m.name}{self ? ' (you)' : ''}</div><div className="small muted">{role}{m.status === 'suspended' ? ' · suspended' : ''} · joined {day(m.joinedAt)}</div></div>
      {!self && m.role !== 'owner' && (
        <div className="btns">
          {owner && <button className="link" disabled={busy} onClick={() => void act(() => admin.setRole(m.id, m.role === 'admin' ? 'member' : 'admin'), m.role === 'admin' ? `${m.name} is no longer an admin.` : `${m.name} is now an admin.`)}>{m.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>}
          {m.status === 'active'
            ? <button className="link" style={{ color: 'var(--rust)' }} disabled={busy} onClick={() => { if (confirm(`Suspend ${m.name}? They will not be able to sign in.`)) void act(() => admin.setStatus(m.id, 'suspended'), `${m.name} is suspended.`); }}>Suspend</button>
            : <button className="link" disabled={busy} onClick={() => void act(() => admin.setStatus(m.id, 'active'), `${m.name} can sign in again.`)}>Restore</button>}
        </div>
      )}
    </li>
  );
}
