// Edge function entry for `compete` (Deno, as Supabase runs it). Bundle with `npm run build:edge`, which writes
// dist-edge/compete/index.js. Deploying it needs the owner's approval (docs/v2/STATUS.md); nothing deploys it now.
//
// Settings it reads (none are secrets except the database address, which the platform provides itself):
//   SUPABASE_URL, SUPABASE_ANON_KEY (the publishable key), SUPABASE_DB_URL (set by the platform),
//   PRESS_APP_ORIGINS (comma-separated addresses the app is served from, e.g. https://example.github.io).
// The service key is never needed here: database work runs over the platform's own connection, inside a
// transaction with the narrow role for each step (see server/http.ts).
import { handleCompete, supabaseVerifier, type Pool } from '../http';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): void };

// Loaded at run time so the bundle stays small and type checks do not need Deno's package resolver.
const PG_MODULE = 'npm:postgres@3.4.5';
type Tx = { unsafe(sql: string, args?: unknown[]): Promise<Array<Record<string, unknown>>> };
type PgClient = { begin<T>(f: (tx: Tx) => Promise<T>): Promise<T> };

const need = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing setting ${k}`); return v; };

let pool: Pool | null = null;
async function getPool(): Promise<Pool> {
  if (pool) return pool;
  const { default: postgres } = (await import(PG_MODULE)) as { default: (url: string, o: Record<string, unknown>) => PgClient };
  const sql = postgres(need('SUPABASE_DB_URL'), { max: 3, prepare: false, idle_timeout: 20 });
  pool = { begin: (f) => sql.begin((tx) => f((s, a = []) => tx.unsafe(s, a as unknown[]))) };
  return pool;
}

Deno.serve(async (req) => handleCompete(req, {
  pool: await getPool(),
  verifyToken: supabaseVerifier(need('SUPABASE_URL'), need('SUPABASE_ANON_KEY')),
  allowedOrigins: (Deno.env.get('PRESS_APP_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  log: (line) => console.log(JSON.stringify(line)),
}));
