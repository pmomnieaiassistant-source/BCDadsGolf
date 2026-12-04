-- The Press V2: club, members and invitation-only enrollment (spec §19.2).
-- A NEW schema ("press") for a NEW Supabase project. Nothing here touches the V1 tables, and no workflow applies this
-- file: it runs only in local tests until the owner approves a staging project and this exact migration.
--
-- Rules this file enforces in the database (not just in the app):
--   * Authentication is not membership. A signed-in auth user with no active member row sees nothing and can do nothing.
--   * The first owner is created once, by the server (service role) only. A visitor can never make themself admin.
--   * Invitations are single use, expire, can be revoked, are bound to one email, and store only a SHA-256 of the token.
--   * Redeeming needs the signed-in user's own verified email to match the invitation (a forwarded link cannot enroll
--     someone else). Retrying the same redemption is safe; a second account cannot redeem the same invitation.
--   * Tables are read-only to members through row level security; every change goes through a function that checks
--     the caller and writes an audit row. Emails stay private: only the admins see invitation emails.

create schema if not exists press;
revoke all on schema press from public;
grant usage on schema press to anon, authenticated, service_role;

create table press.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  created_at timestamptz not null default now()
);
-- One club per deployment for now; the singleton index makes the bootstrap impossible to repeat even under a race.
create unique index clubs_one on press.clubs ((true));

create table press.members (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references press.clubs(id),
  auth_user_id uuid not null unique references auth.users(id),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  invitation_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index members_one_owner on press.members (club_id) where role = 'owner';

create table press.invitations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references press.clubs(id),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  intended_name text check (intended_name is null or char_length(intended_name) <= 40),
  token_hash bytea not null unique, -- sha256 of the token; the token itself is never stored or logged
  issued_by uuid not null references press.members(id),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending', 'redeemed', 'revoked')),
  rotations int not null default 0,
  redeemed_member uuid references press.members(id),
  redeemed_at timestamptz,
  revoked_by uuid references press.members(id),
  revoked_at timestamptz
);
-- At most one open invitation per email per club (resend rotates it instead of making another).
create unique index invitations_one_open on press.invitations (club_id, email) where state = 'pending';
alter table press.members add constraint members_invitation_fk foreign key (invitation_id) references press.invitations(id);

create table press.invite_requests (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references press.clubs(id),
  requested_by uuid not null references press.members(id),
  guest_name text not null check (char_length(btrim(guest_name)) between 1 and 40),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  note text check (note is null or char_length(note) <= 280),
  state text not null default 'open' check (state in ('open', 'invited', 'declined')),
  created_at timestamptz not null default now()
);

create table press.audit (
  id bigint generated always as identity primary key,
  club_id uuid references press.clubs(id),
  actor uuid references press.members(id), -- null for the server (bootstrap)
  action text not null,
  subject uuid,
  detail jsonb not null default '{}',
  at timestamptz not null default now()
);

alter table press.clubs enable row level security;
alter table press.members enable row level security;
alter table press.invitations enable row level security;
alter table press.invite_requests enable row level security;
alter table press.audit enable row level security;

-- ------------------------------------------------------------------ who is calling

-- The caller's active member row, or nothing. Every policy and command starts here.
create or replace function press.me() returns press.members
language sql stable security definer set search_path = press, pg_temp as $$
  select m.* from press.members m where m.auth_user_id = auth.uid() and m.status = 'active'
$$;
create or replace function press.is_member() returns boolean language sql stable security definer set search_path = press, pg_temp as
  $$ select exists (select 1 from press.members m where m.auth_user_id = auth.uid() and m.status = 'active') $$;
create or replace function press.is_admin() returns boolean language sql stable security definer set search_path = press, pg_temp as
  $$ select exists (select 1 from press.members m where m.auth_user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) $$;

create or replace function press.require_member() returns press.members
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  select * into m from press.me();
  if m.id is null then raise exception 'Members only.' using errcode = '42501'; end if;
  return m;
end $$;
create or replace function press.require_admin() returns press.members
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if m.role not in ('owner', 'admin') then raise exception 'Only a club admin can do that.' using errcode = '42501'; end if;
  return m;
end $$;

-- ------------------------------------------------------------------ read access (members see the club; admins see invitations)

create policy clubs_read on press.clubs for select to authenticated using (press.is_member());
create policy members_read on press.members for select to authenticated using (press.is_member() and club_id = (press.me()).club_id);
create policy invitations_read on press.invitations for select to authenticated using (press.is_admin() and club_id = (press.me()).club_id);
create policy requests_read on press.invite_requests for select to authenticated
  using (press.is_member() and (requested_by = (press.me()).id or press.is_admin()));
create policy audit_read on press.audit for select to authenticated using (press.is_admin() and club_id = (press.me()).club_id);

grant select on press.clubs, press.members, press.invitations, press.invite_requests, press.audit to authenticated;
-- Members never see each other's auth ids; the app reads the directory view instead of the table.
revoke select on press.members from authenticated;
grant select (id, club_id, display_name, role, status, created_at) on press.members to authenticated;

-- ------------------------------------------------------------------ bootstrap (server only, once)

create or replace function press.bootstrap_owner(p_auth_user uuid, p_club_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare c uuid; m uuid;
begin
  if exists (select 1 from press.clubs) then raise exception 'The club is already set up.'; end if;
  if not exists (select 1 from auth.users u where u.id = p_auth_user and u.email_confirmed_at is not null) then
    raise exception 'The owner must have a verified email first.';
  end if;
  insert into press.clubs (name) values (btrim(p_club_name)) returning id into c;
  insert into press.members (club_id, auth_user_id, display_name, role) values (c, p_auth_user, btrim(p_display_name), 'owner') returning id into m;
  insert into press.audit (club_id, actor, action, subject) values (c, null, 'bootstrap_owner', m);
  return m;
end $$;
revoke all on function press.bootstrap_owner(uuid, text, text) from public, anon, authenticated;
grant execute on function press.bootstrap_owner(uuid, text, text) to service_role;

-- ------------------------------------------------------------------ invitations

create or replace function press.token_hash(p_token text) returns bytea language sql immutable set search_path = pg_catalog as
  $$ select sha256(convert_to(p_token, 'UTF8')) $$;

-- 244 random bits from two v4 UUIDs, hex. Returned to the admin exactly once, to put in the link; never stored.
create or replace function press.new_token() returns text language sql volatile set search_path = pg_catalog as
  $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;

create or replace function press.issue_invitation(p_email text, p_name text default null, p_days int default 7)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members; e text := lower(btrim(p_email)); t text := press.new_token(); i press.invitations;
begin
  a := press.require_admin();
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'An invitation lasts 1 to 30 days.'; end if;
  if exists (select 1 from press.members m join auth.users u on u.id = m.auth_user_id where m.club_id = a.club_id and lower(u.email) = e) then
    raise exception 'That email already belongs to a member.';
  end if;
  if exists (select 1 from press.invitations x where x.club_id = a.club_id and x.email = e and x.state = 'pending') then
    raise exception 'That email already has an open invitation. Resend it instead.';
  end if;
  insert into press.invitations (club_id, email, intended_name, token_hash, issued_by, expires_at)
    values (a.club_id, e, nullif(btrim(p_name), ''), press.token_hash(t), a.id, now() + make_interval(days => p_days))
    returning * into i;
  insert into press.audit (club_id, actor, action, subject, detail) values (a.club_id, a.id, 'issue_invitation', i.id, jsonb_build_object('days', p_days));
  return query select i.id, t, i.expires_at;
end $$;

-- Resend = rotate the token (the old link stops working) and restart the clock. Never for a used or revoked invitation.
create or replace function press.resend_invitation(p_invitation uuid, p_days int default 7)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members; t text := press.new_token(); i press.invitations;
begin
  a := press.require_admin();
  if p_days is null or p_days < 1 or p_days > 30 then raise exception 'An invitation lasts 1 to 30 days.'; end if;
  update press.invitations x set token_hash = press.token_hash(t), expires_at = now() + make_interval(days => p_days), rotations = x.rotations + 1
    where x.id = p_invitation and x.club_id = a.club_id and x.state = 'pending' returning * into i;
  if i.id is null then raise exception 'Only an open invitation can be resent.'; end if;
  insert into press.audit (club_id, actor, action, subject) values (a.club_id, a.id, 'resend_invitation', i.id);
  return query select i.id, t, i.expires_at;
end $$;

create or replace function press.revoke_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members; n int;
begin
  a := press.require_admin();
  update press.invitations x set state = 'revoked', revoked_by = a.id, revoked_at = now()
    where x.id = p_invitation and x.club_id = a.club_id and x.state = 'pending';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Only an open invitation can be revoked.'; end if;
  insert into press.audit (club_id, actor, action, subject) values (a.club_id, a.id, 'revoke_invitation', p_invitation);
end $$;

-- What the acceptance screen may show before sign-up: the locked email and whether the link still works. No club data.
-- Unknown, used, revoked and expired links all look alike to a stranger except for a plain "ask for a new one" state.
create or replace function press.invitation_status(p_token text) returns table (email text, state text)
language sql stable security definer set search_path = press, pg_temp as $$
  select case when x.state = 'pending' and x.expires_at > now() then x.email end,
         case when x.id is null then 'invalid'
              when x.state = 'pending' and x.expires_at > now() then 'valid'
              else 'invalid' end
  from (select 1) one left join press.invitations x on x.token_hash = press.token_hash(coalesce(p_token, ''))
$$;

-- Redeem: the signed-in user's verified email must match. Atomic and safe to retry.
create or replace function press.redeem_invitation(p_token text, p_display_name text) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare uid uuid := auth.uid(); u record; i press.invitations; m uuid; name text := btrim(coalesce(p_display_name, ''));
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select id, lower(email) as email, email_confirmed_at into u from auth.users where id = uid;
  if u.id is null or u.email_confirmed_at is null then raise exception 'Confirm your email address first.'; end if;
  select * into i from press.invitations where token_hash = press.token_hash(coalesce(p_token, '')) for update;
  if i.id is null then raise exception 'This invitation link does not work. Ask the club for a new one.'; end if;
  -- A retry by the same person after success returns the same membership.
  if i.state = 'redeemed' then
    select id into m from press.members where id = i.redeemed_member and auth_user_id = uid;
    if m is not null then return m; end if;
    raise exception 'This invitation link does not work. Ask the club for a new one.';
  end if;
  if i.state <> 'pending' or i.expires_at <= now() then raise exception 'This invitation link does not work. Ask the club for a new one.'; end if;
  if i.email <> u.email then raise exception 'This invitation is for a different email address.'; end if;
  if exists (select 1 from press.members where auth_user_id = uid) then raise exception 'You are already a member.'; end if;
  if char_length(name) < 1 or char_length(name) > 40 then raise exception 'Choose a name of 1 to 40 characters.'; end if;
  insert into press.members (club_id, auth_user_id, display_name, invitation_id) values (i.club_id, uid, name, i.id) returning id into m;
  update press.invitations set state = 'redeemed', redeemed_member = m, redeemed_at = now() where id = i.id;
  insert into press.audit (club_id, actor, action, subject) values (i.club_id, m, 'redeem_invitation', i.id);
  return m;
end $$;

-- ------------------------------------------------------------------ member administration

create or replace function press.set_member_status(p_member uuid, p_status text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members; t press.members;
begin
  a := press.require_admin();
  if p_status not in ('active', 'suspended') then raise exception 'Unknown status.'; end if;
  select * into t from press.members where id = p_member and club_id = a.club_id for update;
  if t.id is null then raise exception 'No such member.'; end if;
  if t.role = 'owner' then raise exception 'The owner cannot be suspended.'; end if;
  if t.id = a.id then raise exception 'You cannot change your own status.'; end if;
  if t.role = 'admin' and a.role <> 'owner' then raise exception 'Only the owner can suspend an admin.'; end if;
  update press.members set status = p_status, updated_at = now() where id = t.id;
  insert into press.audit (club_id, actor, action, subject, detail) values (a.club_id, a.id, 'set_member_status', t.id, jsonb_build_object('status', p_status));
end $$;

-- Role changes are the owner's alone; nobody can become owner through this.
create or replace function press.set_member_role(p_member uuid, p_role text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members; t press.members;
begin
  a := press.require_member();
  if a.role <> 'owner' then raise exception 'Only the owner can change roles.' using errcode = '42501'; end if;
  if p_role not in ('admin', 'member') then raise exception 'A member can be made an admin or a member.'; end if;
  select * into t from press.members where id = p_member and club_id = a.club_id for update;
  if t.id is null or t.role = 'owner' then raise exception 'No such member.'; end if;
  update press.members set role = p_role, updated_at = now() where id = t.id;
  insert into press.audit (club_id, actor, action, subject, detail) values (a.club_id, a.id, 'set_member_role', t.id, jsonb_build_object('role', p_role));
end $$;

create or replace function press.set_display_name(p_name text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; n text := btrim(coalesce(p_name, ''));
begin
  m := press.require_member();
  if char_length(n) < 1 or char_length(n) > 40 then raise exception 'Choose a name of 1 to 40 characters.'; end if;
  update press.members set display_name = n, updated_at = now() where id = m.id;
end $$;

-- An ordinary member asks the admins to invite a guest. It does not invite anyone by itself.
create or replace function press.request_invite(p_guest_name text, p_email text, p_note text default null) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r uuid; recent int;
begin
  m := press.require_member();
  select count(*) into recent from press.invite_requests where requested_by = m.id and created_at > now() - interval '1 day';
  if recent >= 5 then raise exception 'You can ask for 5 invitations a day.'; end if;
  insert into press.invite_requests (club_id, requested_by, guest_name, email, note)
    values (m.club_id, m.id, btrim(p_guest_name), lower(btrim(p_email)), nullif(btrim(p_note), '')) returning id into r;
  return r;
end $$;

-- Lock every function down, then grant exactly what each caller needs.
revoke all on all functions in schema press from public;
grant execute on function press.me(), press.is_member(), press.is_admin(), press.require_member(), press.require_admin(),
  press.token_hash(text), press.new_token() to authenticated;
grant execute on function press.issue_invitation(text, text, int), press.resend_invitation(uuid, int), press.revoke_invitation(uuid),
  press.redeem_invitation(text, text), press.set_member_status(uuid, text), press.set_member_role(uuid, text),
  press.set_display_name(text), press.request_invite(text, text, text) to authenticated;
grant execute on function press.invitation_status(text) to anon, authenticated;
grant execute on function press.bootstrap_owner(uuid, text, text) to service_role;
