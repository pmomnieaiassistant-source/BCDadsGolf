// Edge function entry for `invite` (Deno). Bundle with `npm run build:edge` (dist-edge/invite/index.js).
// Deploying it needs the owner's approval. Settings: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_DB_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform (the last is used only for the invitation email call);
// PRESS_APP_ORIGINS (comma-separated) and PRESS_APP_URL (the address the email link opens) are set by the owner.
import { supabaseVerifier, type Pool } from '../http';
import { handleInvite, supabaseMailer } from '../invite';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

const PG_MODULE = 'npm:postgres@3.4.5';
type Tx = { unsafe(sql: string, args?: unknown[]): Promise<Array<Record<string, unknown>>> };
type PgClient = { begin<T>(f: (tx: Tx) => Promise<T>): Promise<T> };
const need = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing setting ${k}`); return v; };

let pool: Pool | null = null;
async function getPool(): Promise<Pool> {
  if (pool) return pool;
  const { default: postgres } = (await import(PG_MODULE)) as { default: (url: string, o: Record<string, unknown>) => PgClient };
  const sql = postgres(need('SUPABASE_DB_URL'), { max: 2, prepare: false, idle_timeout: 20 });
  pool = { begin: (f) => sql.begin((tx) => f((s, a = []) => tx.unsafe(s, a as unknown[]))) };
  return pool;
}

Deno.serve(async (req) => handleInvite(req, {
  pool: await getPool(),
  verifyToken: supabaseVerifier(need('SUPABASE_URL'), need('SUPABASE_ANON_KEY')),
  allowedOrigins: (Deno.env.get('PRESS_APP_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  mail: supabaseMailer(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY'), need('SUPABASE_ANON_KEY')),
  appUrl: need('PRESS_APP_URL'),
  log: (line) => console.log(JSON.stringify(line)),
}));
