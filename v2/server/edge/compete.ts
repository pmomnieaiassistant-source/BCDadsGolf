// Edge function entry for `compete` (Deno, as Supabase runs it). Bundle with `npm run build:edge`, which writes
// dist-edge/compete/index.js. Deploying it needs the owner's approval (docs/v2/STATUS.md); nothing deploys it now.
//
// Settings it reads (none are secrets except the database address, which the platform provides itself):
//   SUPABASE_URL, SUPABASE_ANON_KEY (the publishable key), SUPABASE_DB_URL (set by the platform),
//   PRESS_APP_ORIGINS (comma-separated addresses the app is served from, e.g. https://example.github.io), and
//   optionally PRESS_PUBLISHABLE_KEY (used instead of SUPABASE_ANON_KEY when set).
// The service key is never needed here: database work runs over the platform's own connection, inside a
// transaction with the narrow role for each step (see server/http.ts).
import { handleCompete, supabaseVerifier } from '../http';
import { allowedOrigins, getPool, publishableKey, setting } from './pg';

declare const Deno: { serve(h: (r: Request) => Response | Promise<Response>): void };

Deno.serve((req) => handleCompete(req, {
  pool: getPool(3),
  verifyToken: supabaseVerifier(setting('SUPABASE_URL'), publishableKey()),
  allowedOrigins: allowedOrigins(),
  log: (line) => console.log(JSON.stringify(line)),
}));
