// Request handler for joining and signing in with just an email (Paul's call: a small group, no codes, no passwords).
// Three actions:
//   sign_in     (anyone)              - email in, a one-time sign-in token out for the account that saved that email.
//   join        (a fresh visitor)     - email and name: makes the caller's new account a member with that email.
//   save_email  (signed-in member)    - saves an email on the caller's own account (members who joined before emails).
// Nothing is ever sent to the email.
// Everything outside (the database, Supabase's admin calls) comes in through `deps`, so every path is tested without the network.

export type Deps = {
  userIdFromToken: (token: string) => Promise<string | null>;
  memberOf: (uid: string) => Promise<{ id: string; merged_into: string | null } | null>;
  userByEmail: (email: string) => Promise<string | null>; // the account (auth user id) that saved this email
  setEmail: (uid: string, email: string) => Promise<void>; // saves it as confirmed; sends nothing
  createMember: (uid: string, name: string) => Promise<void>; // a new member (never an admin)
  signInToken: (email: string) => Promise<string>; // a one-time token the app trades for a session; sends nothing
  // Records one attempt for `key` and returns how many there were in the last `windowSec` seconds (this one included).
  attempt: (key: string, windowSec: number) => Promise<number>;
  log: (event: string, detail: Record<string, unknown>) => void; // ids and counts only, never an email
};

export const LIMITS = { signInPerIp: 10, windowSec: 600, savePerAccount: 5, joinPerIp: 5 };

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (status: number, body: Record<string, unknown>): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

// A plain email check: something@something.something, no spaces, at most 254 characters. Lower-cased and trimmed.
export function normEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  if (e.length < 5 || e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return e;
}

// The caller's address, hashed, so attempts can be counted without storing anyone's IP.
export async function ipKey(req: Request): Promise<string> {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('press-account:' + ip));
  return 'ip:' + [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'POST only.' });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch (_) { return json(400, { error: 'Send JSON.' }); }
  if (!body || typeof body !== 'object') return json(400, { error: 'Send JSON.' });

  try {
    if (body.action === 'save_email') {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const uid = token ? await deps.userIdFromToken(token) : null;
      if (!uid) return json(401, { error: 'Sign in first.' });
      const member = await deps.memberOf(uid);
      if (!member) return json(403, { error: 'Only members can do this.' });
      if (member.merged_into) return json(403, { error: 'This account was merged into another one.' });
      const email = normEmail(body.email);
      if (!email) return json(400, { error: 'Write your email like name@example.com.' });
      if ((await deps.attempt('save:' + uid, 3600)) > LIMITS.savePerAccount) return json(429, { error: 'Too many changes just now. Try again in an hour.' });
      const owner = await deps.userByEmail(email);
      if (owner && owner !== uid) return json(409, { error: 'That email is already saved on another account. Ask Paul to merge your accounts.' });
      if (!owner) await deps.setEmail(uid, email);
      deps.log('email_saved', { uid });
      return json(200, { ok: true, email });
    }

    if (body.action === 'join') {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const uid = token ? await deps.userIdFromToken(token) : null;
      if (!uid) return json(401, { error: 'Something went wrong. Try again.' });
      if ((await deps.attempt('join:' + (await ipKey(req)), 3600)) > LIMITS.joinPerIp) return json(429, { error: 'Too many new accounts from here just now. Try again later.' });
      if (await deps.memberOf(uid)) return json(409, { error: 'This phone is already signed in.' });
      const email = normEmail(body.email);
      if (!email) return json(400, { error: 'Write your email like name@example.com.' });
      const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      if (name.length < 2 || name.length > 40) return json(400, { error: 'Your name must be 2 to 40 characters.' });
      if (await deps.userByEmail(email)) return json(409, { error: 'That email already has an account. Go back and sign in with it.' });
      await deps.createMember(uid, name);
      await deps.setEmail(uid, email);
      deps.log('joined', { uid });
      return json(200, { ok: true, email });
    }

    if (body.action === 'sign_in') {
      const n = await deps.attempt(await ipKey(req), LIMITS.windowSec);
      if (n > LIMITS.signInPerIp) { deps.log('sign_in_limited', { n }); return json(429, { error: 'Too many tries just now. Wait a few minutes.' }); }
      const email = normEmail(body.email);
      if (!email) return json(400, { error: 'Write your email like name@example.com.' });
      const uid = await deps.userByEmail(email);
      const member = uid ? await deps.memberOf(uid) : null;
      if (!uid || !member) return json(404, { error: 'No account has that email yet.', new_here: true });
      const token_hash = await deps.signInToken(email);
      deps.log('sign_in', { uid, merged: !!member.merged_into });
      return json(200, { ok: true, token_hash });
    }

    return json(400, { error: 'Unknown action.' });
  } catch (e) {
    deps.log('error', { reason: String((e as Error)?.message || e).slice(0, 120) });
    return json(500, { error: 'Something went wrong. Try again.' });
  }
}
