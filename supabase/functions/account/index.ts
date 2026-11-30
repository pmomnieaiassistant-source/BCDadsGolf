// Supabase Edge Function: join and sign in with just an email (see handler.ts). Uses Supabase's admin calls, which send no email:
// the email is saved as confirmed, and sign-in mints a one-time token that the app trades for a session.
// Supabase supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY itself.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './handler.ts';
import type { Deps } from './handler.ts';

const env = (k: string): string => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });

const deps: Deps = {
  async userIdFromToken(token) {
    const { data, error } = await db.auth.getUser(token);
    return error ? null : data.user?.id ?? null;
  },
  async memberOf(uid) {
    const { data, error } = await db.from('members').select('id, merged_into').eq('id', uid).maybeSingle();
    if (error) throw error;
    return data;
  },
  async userByEmail(email) {
    const { data, error } = await db.rpc('account_user_by_email', { p_email: email });
    if (error) throw error;
    return data || null;
  },
  async setEmail(uid, email) {
    const { error } = await db.auth.admin.updateUserById(uid, { email, email_confirm: true });
    if (error) throw error;
  },
  async createMember(uid, name) {
    const { error } = await db.from('members').insert({ id: uid, name, is_admin: false });
    if (error) throw error;
  },
  async signInToken(email) {
    const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
    if (error) throw error;
    const t = data?.properties?.hashed_token;
    if (!t) throw new Error('no token');
    return t;
  },
  async attempt(key, windowSec) {
    const { data, error } = await db.rpc('account_attempt', { p_key: key, p_window_seconds: windowSec });
    if (error) throw error;
    return Number(data) || 0;
  },
  log(event, detail) { console.log(JSON.stringify({ fn: 'account', event, ...detail })); },
};

Deno.serve((req) => handle(req, deps));
