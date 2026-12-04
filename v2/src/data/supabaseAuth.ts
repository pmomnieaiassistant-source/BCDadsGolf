// AuthPort over the hosted sign-in service's REST routes (spec §19.2). The app never sees or stores a password
// beyond sending it once over HTTPS; the session (short-lived access token + refresh token) is kept on this device.
// Every failure the golfer sees is one of a few fixed sentences, so the screens never reveal whether an email exists.
import { passwordProblem, SIGN_IN_FAILED, type AuthPort, type AuthResult, type InviteState } from './auth';
import { RpcError, type Rpc } from './rpc';

export interface Session { access_token: string; refresh_token: string; expires_at: number } // seconds since 1970
export interface SessionStore { get(): Session | null; set(s: Session | null): void }

export const memoryStore = (): SessionStore => { let s: Session | null = null; return { get: () => s, set: (x) => { s = x; } }; };
export const localStore = (key = 'press2.session'): SessionStore => ({
  get: () => { try { const r = localStorage.getItem(key); return r ? (JSON.parse(r) as Session) : null; } catch { return null; } },
  set: (s) => { try { if (s) localStorage.setItem(key, JSON.stringify(s)); else localStorage.removeItem(key); } catch { /* private mode: session lasts this tab */ } },
});

/**
 * Links in emails (invitation, password reset) come back as "#access_token=...&refresh_token=...&type=recovery".
 * Take the session out of the address and say where the app should go next. Returns null for ordinary routes.
 */
export function sessionFromHash(hash: string, nowSec: number): { session: Session; kind: 'recovery' | 'invite' | 'signup' | 'magiclink'; next: string } | { error: string; next: string } | null {
  const h = hash.replace(/^#\/?/, '');
  if (!/(^|&)(access_token|error)=/.test(h)) return null;
  const p = new URLSearchParams(h);
  if (p.get('error')) return { error: 'This link has expired or was already used.', next: '#/auth/link-invalid' };
  const at = p.get('access_token'), rt = p.get('refresh_token');
  const kind = (p.get('type') ?? 'magiclink') as 'recovery' | 'invite' | 'signup' | 'magiclink';
  if (!at || !rt) return { error: 'This link has expired or was already used.', next: '#/auth/link-invalid' };
  const exp = Number(p.get('expires_at')) || nowSec + (Number(p.get('expires_in')) || 3600);
  return { session: { access_token: at, refresh_token: rt, expires_at: exp }, kind, next: kind === 'recovery' ? '#/auth/new-password' : '#/play' };
}

export interface AuthConfig { url: string; publishableKey: string; store: SessionStore; rpc: Rpc; redirectTo: string; fetch?: typeof fetch; nowSec?: () => number }

export class SupabaseAuth implements AuthPort {
  private refreshing: Promise<string | null> | null = null;
  constructor(private cfg: AuthConfig) {}

  private f() { return this.cfg.fetch ?? fetch; }
  private now() { return this.cfg.nowSec?.() ?? Math.floor(Date.now() / 1000); }
  private async post(path: string, body: unknown, token?: string, method = 'POST') {
    return this.f()(`${this.cfg.url.replace(/\/$/, '')}/auth/v1/${path}`, {
      method, headers: { apikey: this.cfg.publishableKey, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
    });
  }
  private keep(j: { access_token: string; refresh_token: string; expires_in?: number; expires_at?: number }) {
    this.cfg.store.set({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at ?? this.now() + (j.expires_in ?? 3600) });
  }

  signedIn() { return this.cfg.store.get() !== null; }

  /** A fresh access token for the database, refreshing it a minute before it runs out. null when signed out. */
  async token(): Promise<string | null> {
    const s = this.cfg.store.get();
    if (!s) return null;
    if (s.expires_at - 60 > this.now()) return s.access_token;
    this.refreshing ??= (async () => {
      try {
        const res = await this.post('token?grant_type=refresh_token', { refresh_token: s.refresh_token });
        if (!res.ok) { if (res.status === 400 || res.status === 401) this.cfg.store.set(null); return null; }
        this.keep(await res.json());
        return this.cfg.store.get()!.access_token;
      } catch { return s.access_token; } // no signal: the old token may still work for a moment; calls will queue
      finally { this.refreshing = null; }
    })();
    return this.refreshing;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    try {
      const res = await this.post('token?grant_type=password', { email: email.trim().toLowerCase(), password });
      if (!res.ok) return { ok: false, message: res.status === 429 ? 'Too many tries. Wait a few minutes and try again.' : SIGN_IN_FAILED };
      this.keep(await res.json());
      return { ok: true };
    } catch { return { ok: false, message: 'No signal. Try again when you are back online.' }; }
  }

  async signOut(everywhere = false) {
    const t = this.cfg.store.get()?.access_token;
    this.cfg.store.set(null); // signed out on this phone whatever the server says
    if (t) { try { await this.post(`logout?scope=${everywhere ? 'global' : 'local'}`, {}, t); } catch { /* offline: the token simply expires */ } }
  }

  async requestReset(email: string): Promise<AuthResult> {
    try { await this.post(`recover?redirect_to=${encodeURIComponent(this.cfg.redirectTo)}`, { email: email.trim().toLowerCase() }); } catch { /* same answer either way */ }
    return { ok: true }; // the screen always shows RESET_SENT
  }

  async setNewPassword(password: string): Promise<AuthResult> {
    const p = passwordProblem(password);
    if (p) return { ok: false, message: p };
    const t = await this.token();
    if (!t) return { ok: false, message: 'This link has expired. Ask for a new one.' };
    try {
      const res = await this.post('user', { password }, t, 'PUT');
      if (res.ok) return { ok: true };
      return { ok: false, message: res.status === 422 ? 'Choose a password you have not used here before.' : 'That did not work. Ask for a new link.' };
    } catch { return { ok: false, message: 'No signal. Try again when you are back online.' }; }
  }

  async invitation(token: string): Promise<InviteState> {
    try {
      const rows = await this.cfg.rpc.call<Array<{ email: string | null; state: string }>>('invitation_status', { p_token: token });
      const r = rows[0];
      return r?.state === 'valid' && r.email ? { state: 'valid', email: r.email } : { state: 'invalid' };
    } catch { return { state: 'invalid' }; }
  }

  /**
   * The invitation email signs the golfer in for this one step (an "invite" link). They choose a password and a
   * name; the server checks the link's email matches the invitation before making them a member.
   */
  async acceptInvitation(token: string, displayName: string, password: string): Promise<AuthResult & { verifyEmail?: boolean }> {
    if (!displayName.trim()) return { ok: false, message: 'Choose the name other members will see.' };
    if (!this.signedIn()) return { ok: false, message: 'Open the link from your invitation email on this phone.' };
    const pw = await this.setNewPassword(password);
    if (!pw.ok) return pw;
    try {
      await this.cfg.rpc.call('redeem_invitation', { p_token: token, p_display_name: displayName.trim() });
      return { ok: true };
    } catch (e) {
      if (e instanceof RpcError && /confirm your email/i.test(e.message)) return { ok: false, message: 'Confirm your email address first, then open the link again.', verifyEmail: true };
      return { ok: false, message: e instanceof RpcError && e.code === 'invalid' ? e.message : 'This invitation link does not work. Ask the club for a new one.' };
    }
  }
}
