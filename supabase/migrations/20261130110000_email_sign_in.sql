-- Sign in with just an email (the `account` function), and the admin choosing who else is an admin. Re-runnable.
-- Paul's call: a small group of friends, so an email alone signs you in to the account that saved it (no code, no password).

-- Which account saved this email. Only the server function (service role) can ask; members and visitors cannot.
create or replace function public.account_user_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
$$;
revoke all on function public.account_user_by_email(text) from public, anon, authenticated;
grant execute on function public.account_user_by_email(text) to service_role;

-- Counting sign-in tries (per hashed address, per account), so the email door cannot be hammered. Server function only.
create table if not exists public.account_attempts (
  id bigint generated always as identity primary key,
  key text not null check (char_length(key) <= 80),
  at timestamptz not null default now()
);
create index if not exists account_attempts_key on public.account_attempts (key, at desc);
alter table public.account_attempts enable row level security;
revoke all on public.account_attempts from anon, authenticated;

create or replace function public.account_attempt(p_key text, p_window_seconds int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.account_attempts where at < now() - interval '1 day'; -- old tries are not kept
  insert into public.account_attempts (key) values (left(p_key, 80));
  select count(*) into n from public.account_attempts where key = left(p_key, 80) and at > now() - make_interval(secs => greatest(p_window_seconds, 1));
  return n;
end $$;
revoke all on function public.account_attempt(text, int) from public, anon, authenticated;
grant execute on function public.account_attempt(text, int) to service_role;

-- The admin makes another member an admin, or takes it away. There is always at least one admin.
create or replace function public.admin_set_admin(p_member uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change who is an admin.'; end if;
  if not exists (select 1 from public.members where id = p_member and merged_into is null) then raise exception 'That account was not found.'; end if;
  if not coalesce(p_admin, false)
     and not exists (select 1 from public.members where is_admin and merged_into is null and id <> p_member) then
    raise exception 'There must always be at least one admin.';
  end if;
  update public.members set is_admin = coalesce(p_admin, false) where id = p_member;
end $$;
revoke all on function public.admin_set_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;
