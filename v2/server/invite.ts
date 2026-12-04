// The `invite` server function: an admin invites someone by email. The invitation (and its one-time token) is made
// by the database as that admin, so only admins can do it; then the sign-in service emails the person a link that
// signs them in once on this app with the token attached. Public sign-up stays off: this is the only way in.
//
// The platform's own key is used only for that one email call, never stored in the repo or sent to the phone.
import { BadRequest, DoorError, door, int, str, uuid, type Caller, type HttpEnv } from './http';

export type InviteCommand =
  | { action: 'issue'; email: string; name: string | null; days: number }
  | { action: 'resend'; invitationId: string; days: number };

export interface Mailer {
  /** Email a sign-in link that brings the person to `redirectTo`. 'sent', or 'failed' (the invitation is kept). */
  send(email: string, redirectTo: string): Promise<'sent' | 'failed'>;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function parseInvite(b: unknown): InviteCommand {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new BadRequest('Send a command.');
  const x = b as Record<string, unknown>;
  const days = x.days == null ? 7 : int(x.days, 'The number of days', 1, 30);
  if (x.action === 'issue') {
    const email = str(x.email, 'The email', 254).trim().toLowerCase();
    if (!EMAIL.test(email)) throw new BadRequest('That email address does not look right.');
    const name = x.name == null || x.name === '' ? null : str(x.name, 'The name', 40).trim();
    return { action: 'issue', email, name, days };
  }
  if (x.action === 'resend') return { action: 'resend', invitationId: uuid(x.invitationId, 'The invitation'), days };
  throw new BadRequest('Unknown action.');
}

export async function invite(c: Caller, cmd: InviteCommand, mail: Mailer, appUrl: string) {
  type Issued = { invitation_id: string; token: string; expires_at: string };
  const row = cmd.action === 'issue'
    ? (await c.asUser.q<Issued>('select * from press.issue_invitation($1, $2, $3)', [cmd.email, cmd.name, cmd.days]))[0]
    : (await c.asUser.q<Issued>('select * from press.resend_invitation($1, $2)', [cmd.invitationId, cmd.days]))[0];
  if (!row) throw new DoorError('server', 'The invitation was not made. Try again.');
  const email = cmd.action === 'issue' ? cmd.email
    : (await c.asUser.q<{ email: string }>(`select x->>'email' as email from jsonb_array_elements(press.admin_invitations()) x where x->>'id' = $1`, [row.invitation_id]))[0]?.email;
  if (!email) throw new DoorError('server', 'The invitation was not made. Try again.');
  const link = `${appUrl.replace(/[?#].*$/, '')}?invite=${row.token}`;
  const sent = await mail.send(email, link).catch(() => 'failed' as const);
  // The token goes only into the email; the admin's phone never gets it.
  return { invitationId: row.invitation_id, expiresAt: row.expires_at, emailed: sent === 'sent' };
}

export function handleInvite(req: Request, env: HttpEnv & { mail: Mailer; appUrl: string }): Promise<Response> {
  return door(req, env, 'invite', parseInvite, (c, cmd) => invite(c, cmd, env.mail, env.appUrl));
}

/**
 * The hosted sign-in service as the mailer. A new person gets an invitation email; someone who already has an
 * account there (for example an earlier invitation was revoked) gets a one-time sign-in email instead.
 */
export function supabaseMailer(url: string, platformKey: string, publishableKey: string, f: typeof fetch = fetch): Mailer {
  const base = url.replace(/\/$/, '');
  return {
    async send(email, redirectTo) {
      const to = `?redirect_to=${encodeURIComponent(redirectTo)}`;
      const r = await f(`${base}/auth/v1/invite${to}`, { method: 'POST', headers: { apikey: platformKey, authorization: `Bearer ${platformKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
      if (r.ok) return 'sent';
      if (r.status !== 422) return 'failed';
      const m = await f(`${base}/auth/v1/otp${to}`, { method: 'POST', headers: { apikey: publishableKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, create_user: false }) });
      return m.ok ? 'sent' : 'failed';
    },
  };
}
