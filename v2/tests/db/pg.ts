// Real Postgres (PGlite, in process) for the V2 schema. Fakes just enough of Supabase auth to run the migrations.
// Set PGLITE_DIR to an installed @electric-sql/pglite package; without it the database tests are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

type PG = { exec(sql: string): Promise<unknown>; query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> };
let Ctor: (new () => PG) | null = null;
try {
  if (process.env.PGLITE_DIR) Ctor = ((await import(pathToFileURL(path.join(process.env.PGLITE_DIR, 'dist/index.js')).href)) as { PGlite: new () => PG }).PGlite;
} catch { Ctor = null; }
export const hasPg = Ctor !== null;

const STUBS = `
  create schema auth;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

const dir = path.join(import.meta.dirname, '..', '..', 'db', 'migrations');

export async function freshDb(): Promise<PG> {
  const db = new Ctor!();
  await db.exec(STUBS);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  return db;
}

export const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export async function user(db: PG, n: number, email: string, verified = true) {
  await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, $3)', [U(n), email, verified ? new Date().toISOString() : null]);
  return U(n);
}

/** Run as a browser would: role authenticated (or anon) with that auth user id. */
export async function as<T>(db: PG, uid: string | null, f: () => Promise<T>, role: 'authenticated' | 'anon' | 'service_role' = uid ? 'authenticated' : 'anon'): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
  try { return await f(); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}

export const rows = async <T = Record<string, unknown>>(db: PG, sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;
export type { PG };
