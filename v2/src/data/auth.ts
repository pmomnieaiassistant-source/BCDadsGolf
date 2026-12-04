// The sign-in boundary (spec §19.2). Screens talk to this port; the real implementation uses the managed auth
// provider (passwords are never stored or seen by the app) plus press.redeem_invitation on the server.
export type AuthResult = { ok: true } | { ok: false; message: string };
export type InviteState = { state: 'valid'; email: string } | { state: 'invalid' };

export interface AuthPort {
  signIn(email: string, password: string): Promise<AuthResult>;
  signOut(everywhere?: boolean): Promise<void>;
  requestReset(email: string): Promise<AuthResult>; // always the same answer, whether or not the email exists
  setNewPassword(password: string): Promise<AuthResult>;
  invitation(token: string): Promise<InviteState>;
  acceptInvitation(token: string, displayName: string, password: string): Promise<AuthResult & { verifyEmail?: boolean }>;
}

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 256;

/** Length only: long passphrases, paste and password managers welcome; no composition or rotation rules. */
export function passwordProblem(pw: string, confirm?: string): string | null {
  if ([...pw].length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters. A few words together works well.`;
  if ([...pw].length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (confirm !== undefined && confirm !== pw) return 'The two passwords do not match.';
  return null;
}

export const RESET_SENT = 'If that email belongs to a member, a reset link is on its way. It works once and expires soon.';
export const SIGN_IN_FAILED = 'That email and password do not match a member account.';

/** In-memory stand-in for the design lab and tests. Never used with real accounts. */
export class FakeAuth implements AuthPort {
  constructor(private users: Record<string, string> = { 'alex@example.test': 'correct horse battery staple' }, private tokens: Record<string, string> = { 'lab-token': 'pat@example.test' }) {}
  signedIn: string | null = null;
  async signIn(email: string, pw: string): Promise<AuthResult> {
    const e = email.trim().toLowerCase();
    if (this.users[e] && this.users[e] === pw) { this.signedIn = e; return { ok: true }; }
    return { ok: false, message: SIGN_IN_FAILED };
  }
  async signOut() { this.signedIn = null; }
  async requestReset(_email: string): Promise<AuthResult> { return { ok: true }; }
  async setNewPassword(pw: string): Promise<AuthResult> { const p = passwordProblem(pw); return p ? { ok: false, message: p } : { ok: true }; }
  async invitation(token: string): Promise<InviteState> { const e = this.tokens[token]; return e ? { state: 'valid', email: e } : { state: 'invalid' }; }
  async acceptInvitation(token: string, name: string, pw: string) {
    const e = this.tokens[token];
    if (!e) return { ok: false as const, message: 'This invitation link does not work. Ask the club for a new one.' };
    const p = passwordProblem(pw) ?? (name.trim() ? null : 'Choose the name other members will see.');
    if (p) return { ok: false as const, message: p };
    this.users[e] = pw; delete this.tokens[token];
    return { ok: true as const, verifyEmail: true };
  }
}
