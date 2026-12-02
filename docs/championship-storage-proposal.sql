-- PROPOSAL ONLY — not an applied migration.
-- Review and approve explicitly before creating a timestamped migration.
-- No existing tables, functions or policies are changed.
begin;
create table if not exists public.press_championships (
 id uuid primary key default gen_random_uuid(),
 revision integer not null default 0 check (revision >= 0),
 state jsonb not null check (jsonb_typeof(state) = 'object'),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.press_championships enable row level security;
revoke all on public.press_championships from public, anon, authenticated;
grant select, insert, update on public.press_championships to service_role;
-- No policies for browser roles. All access goes through the authenticated edge handler.
commit;
