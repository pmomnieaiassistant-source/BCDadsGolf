// Account settings for the signed-in member (spec §19.2): sign out, sign out on every device, change password.
// Shown only with the club's server (the phone-only app has no account).
import { useState } from 'react';
import { useAccount } from '../app/backend';
import { PASSWORD_MIN } from '../data/auth';

export function AccountCard() {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  if (!account) return null;
  const change = async () => {
    setBusy(true); setMsg(null);
    const r = await account.changePassword(cur, next);
    setBusy(false);
    if (r.ok) { setCur(''); setNext(''); setOpen(false); setMsg({ text: 'Password changed.' }); }
    else setMsg({ text: r.message, bad: true });
  };
  return (
    <section aria-labelledby="account-h">
      <h2 id="account-h">Account</h2>
      <div className="card">
        {!open && <button className="btn block" onClick={() => { setOpen(true); setMsg(null); }}>Change password</button>}
        {open && (
          <form onSubmit={(e) => { e.preventDefault(); void change(); }}>
            <label className="field"><span>Current password</span><input type={show ? 'text' : 'password'} autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></label>
            <label className="field"><span>New password (at least {PASSWORD_MIN} characters)</span><input type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></label>
            <label className="small"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords</label>
            <div className="btns" style={{ marginTop: 10 }}>
              <button className="btn primary" disabled={busy || !cur || !next}>{busy ? 'Changing…' : 'Change password'}</button>
              <button type="button" className="btn quiet" onClick={() => { setOpen(false); setCur(''); setNext(''); }}>Cancel</button>
            </div>
          </form>
        )}
        {msg && <p className={msg.bad ? 'problem' : 'small muted'} role="status">{msg.text}</p>}
        <hr className="rule" />
        <button className="btn block" onClick={() => void account.signOut(false)}>Sign out</button>
        <button className="btn quiet block" style={{ marginTop: 8 }} onClick={() => void account.signOut(true)}>Sign out on every device</button>
        <p className="small muted">Scores not yet sent stay on this phone and go the next time you sign in here.</p>
      </div>
    </section>
  );
}
