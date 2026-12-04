// Edge function entry for `invite` (Deno). Bundle with `npm run build:edge` (dist-edge/invite/index.js).
// Deploying it needs the owner's approval. Settings: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_DB_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform (the last is used only for the invitation email call);
// PRESS_APP_ORIGINS (comma-separated), PRESS_APP_URL (the address the email link opens) and optionally
// PRESS_PUBLISHABLE_KEY are set by the owner (none is a secret).
import { supabaseVerifier } from '../http';
import { handleInvite, supabaseMailer } from '../invite';
import { allowedOrigins, getPool, publishableKey, setting } from './pg';

declare const Deno: { serve(h: (r: Request) => Response | Promise<Response>): void };

Deno.serve((req) => handleInvite(req, {
  pool: getPool(2),
  verifyToken: supabaseVerifier(setting('SUPABASE_URL'), publishableKey()),
  allowedOrigins: allowedOrigins(),
  mail: supabaseMailer(setting('SUPABASE_URL'), setting('SUPABASE_SERVICE_ROLE_KEY'), publishableKey()),
  appUrl: setting('PRESS_APP_URL'),
  log: (line) => console.log(JSON.stringify(line)),
}));
