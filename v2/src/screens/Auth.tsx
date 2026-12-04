// Sign in, forgot password, accept an invitation, check your email, new password, link no longer works, suspended.
// No public join or register button: membership is by invitation only.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { passwordProblem, RESET_SENT, type AuthPort, type InviteState } from '../data/auth';

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main style={{ maxWidth: 420, margin: '0 auto', paddingTop: 48 }}>
      <div className="wordmark" style={{ font: 'italic 600 34px var(--display)', textAlign: 'center' }}>The Press</div>
      <p className="small muted" style={{ textAlign: 'center', marginTop: 4 }}>Membership by invitation only</p>
      <h1 style={{ fontSize: 26, marginTop: 28 }}>{title}</h1>
      {children}
    </main>
  );
}

function Password({ label, value, onChange, autoComplete, id }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; id: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <span><label htmlFor={id}>{label}</label></span>
      <div style={{ display: 'flex', gap: 6 }}>
        <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} spellCheck={false} autoCapitalize="none" style={{ flex: 1 }} />
        <button type="button" className="btn quiet" style={{ minWidth: 72 }} aria-pressed={show} aria-controls={id} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

export function SignIn({ auth, onDone }: { auth: AuthPort; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const r = await auth.signIn(email, pw);
    setBusy(false);
    if (r.ok) onDone(); else setMsg(r.message);
  };
  return (
    <Frame title="Sign in">
      <form onSubmit={submit} noValidate>
        <label className="field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" autoCapitalize="none" /></label>
        <Password id="pw" label="Password" value={pw} onChange={setPw} autoComplete="current-password" />
        {msg && <p className="problem" role="alert">{msg}</p>}
        <button className="btn primary block" disabled={busy || !email || !pw}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p style={{ textAlign: 'center' }}><a className="link" href="#/auth/forgot">Forgot password?</a></p>
      {iPhoneBrowser() && <p className="small muted" style={{ textAlign: 'center', marginTop: 24 }}>On iPhone, tap Share, then Add to Home Screen, and open The Press from there. You stay signed in.</p>}
    </Frame>
  );
}

/** An iPhone or iPad in Safari, not the Home Screen app. (Safari clears a site's storage after a week without a visit.) */
export function iPhoneBrowser(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> & { standalone?: boolean } = navigator, standaloneQuery = () => matchMedia('(display-mode: standalone)').matches): boolean {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  if (!ios) return false;
  try { return !(nav.standalone === true || standaloneQuery()); } catch { return nav.standalone !== true; }
}

export function Forgot({ auth }: { auth: AuthPort }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const submit = async (e: FormEvent) => { e.preventDefault(); await auth.requestReset(email); setSent(true); };
  return (
    <Frame title="Reset your password">
      {sent ? <p role="status">{RESET_SENT}</p> : (
        <form onSubmit={submit} noValidate>
          <label className="field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" autoCapitalize="none" /></label>
          <button className="btn primary block" disabled={!email.includes('@')}>Send a reset link</button>
        </form>
      )}
      <p style={{ textAlign: 'center' }}><a className="link" href="#/auth/sign-in">Back to sign in</a></p>
    </Frame>
  );
}

export function NewPassword({ auth, onDone }: { auth: AuthPort; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = passwordProblem(pw, pw2); if (p) { setMsg(p); return; }
    const r = await auth.setNewPassword(pw);
    if (r.ok) onDone(); else setMsg(r.message);
  };
  return (
    <Frame title="Choose a new password">
      <form onSubmit={submit} noValidate>
        <Password id="np1" label="New password" value={pw} onChange={setPw} autoComplete="new-password" />
        <Password id="np2" label="New password again" value={pw2} onChange={setPw2} autoComplete="new-password" />
        <p className="small muted">At least 12 characters. A few words together is easy to remember.</p>
        {msg && <p className="problem" role="alert">{msg}</p>}
        <button className="btn primary block">Save password</button>
      </form>
    </Frame>
  );
}

export function AcceptInvite({ auth, token, onDone }: { auth: AuthPort; token: string; onDone?: () => void }) {
  const [inv, setInv] = useState<InviteState | null>(null);
  const [name, setName] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { auth.invitation(token).then(setInv, () => setInv({ state: 'invalid' })); }, [auth, token]);
  if (!inv) return <Frame title="Your invitation"><p aria-busy="true">Checking the link…</p></Frame>;
  if (inv.state === 'invalid') return <LinkInvalid />;
  if (done) return <CheckEmail email={inv.email} />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setMsg('Choose the name other members will see.'); return; }
    const p = passwordProblem(pw, pw2); if (p) { setMsg(p); return; }
    setBusy(true);
    const r = await auth.acceptInvitation(token, name.trim(), pw);
    setBusy(false);
    // With the real sign-in service the invitation link already confirmed the email, so the golfer goes straight in.
    if (r.ok && onDone && !('verifyEmail' in r && r.verifyEmail)) onDone(); else if (r.ok) setDone(true); else setMsg(r.message);
  };
  return (
    <Frame title="Join the club">
      <form onSubmit={submit} noValidate>
        <label className="field"><span>Email (from your invitation)</span><input type="email" value={inv.email} readOnly aria-readonly="true" autoComplete="username" /></label>
        <label className="field"><span>Your name, as members will see it</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" /></label>
        <Password id="ip1" label="Choose a password" value={pw} onChange={setPw} autoComplete="new-password" />
        <Password id="ip2" label="Password again" value={pw2} onChange={setPw2} autoComplete="new-password" />
        <p className="small muted">At least 12 characters. A few words together is easy to remember.</p>
        {msg && <p className="problem" role="alert">{msg}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
    </Frame>
  );
}

export function CheckEmail({ email }: { email: string }) {
  return <Frame title="Check your email"><p>We sent a link to <b>{email}</b>. Open it on this phone to confirm the address; then your membership is active.</p><p className="small muted">Nothing arrived after a few minutes? Check spam, or ask the club to resend the invitation.</p></Frame>;
}
export function LinkInvalid() {
  return <Frame title="This link no longer works"><p>Invitation links work once and expire after a few days. Ask the club for a new one.</p><p style={{ textAlign: 'center' }}><a className="link" href="#/auth/sign-in">Already a member? Sign in</a></p></Frame>;
}
export function Suspended({ onSignOut }: { onSignOut: () => void }) {
  return <Frame title="Your membership is paused"><p>Please contact the club. Your rounds are kept.</p><button className="btn quiet block" onClick={onSignOut}>Sign out</button></Frame>;
}
