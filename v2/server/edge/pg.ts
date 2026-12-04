// Shared by the edge entries: the database connection (the platform's own SUPABASE_DB_URL) and settings.
// `npm:postgres` is imported statically so Supabase's deploy bundler includes it; the bundle build leaves it as an
// outside import (see build:edge) and `deno.d.ts` describes it for the type check.
import postgres from 'npm:postgres@3.4.5';
import type { Pool } from '../http';

declare const Deno: { env: { get(k: string): string | undefined } };

export const setting = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing setting ${k}`); return v; };
/** The publishable key for calls to the sign-in service: ours if set, else the platform's. */
export const publishableKey = () => Deno.env.get('PRESS_PUBLISHABLE_KEY') || setting('SUPABASE_ANON_KEY');
export const allowedOrigins = () => (Deno.env.get('PRESS_APP_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

let pool: Pool | null = null;
export function getPool(max: number): Pool {
  if (pool) return pool;
  const sql = postgres(setting('SUPABASE_DB_URL'), { max, prepare: false, idle_timeout: 20 });
  pool = { begin: (f) => sql.begin((tx) => f((s, a = []) => tx.unsafe(s, a as unknown[]))) };
  return pool;
}
