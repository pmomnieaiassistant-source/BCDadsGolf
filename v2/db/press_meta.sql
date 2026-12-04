-- The V2 database job's own record of which files in v2/db/migrations have run (see .github/workflows/v2-db.yml).
-- Safe to run again. Members and the app cannot see it.
create schema if not exists press_meta;
revoke all on schema press_meta from public, anon, authenticated;
create table if not exists press_meta.applied_files (
  version text primary key,
  file text not null,
  sha256 text not null,
  applied_at timestamptz not null default now()
);
revoke all on press_meta.applied_files from public, anon, authenticated;
