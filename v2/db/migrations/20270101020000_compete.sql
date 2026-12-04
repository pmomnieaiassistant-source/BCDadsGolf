-- The Press V2: challenges and sealed asynchronous matches (spec §10). Local tests only until approved.
--
-- The rules live once, in TypeScript (src/domain/competition): the `compete` server function loads a challenge or
-- match here with the service key, applies the rule, and saves it with a revision check. The browser never reads a
-- sealed match: it gets only the projection the server builds for that golfer (viewFor). Members may read the
-- challenges they are part of (terms and history hold no secrets). No stakes: there is no money field anywhere.

create table press.challenges (
  id uuid primary key,
  club_id uuid not null references press.clubs(id),
  proposer uuid not null references press.members(id),
  opponent uuid not null references press.members(id),
  status text not null check (status in ('offered', 'accepted', 'declined', 'withdrawn', 'cancelled', 'expired', 'decided')),
  doc jsonb not null check (octet_length(doc::text) <= 60000), -- the Challenge object from challenge.ts
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (proposer <> opponent)
);
create index challenges_proposer on press.challenges (proposer, updated_at desc);
create index challenges_opponent on press.challenges (opponent, updated_at desc);

-- One sealed match per async challenge. No grants to members at all.
create table press.matches (
  id uuid primary key,
  challenge_id uuid not null unique references press.challenges(id),
  club_id uuid not null references press.clubs(id),
  session jsonb not null, -- the MatchSession from sealed.ts, including the sealed card
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- From the moment a round is declared for an async challenge until the match is decided, the round is visible to its
-- own players only, whatever its sharing setting.
create table press.round_seals (
  round_id uuid primary key references press.rounds(id),
  challenge_id uuid not null references press.challenges(id),
  active boolean not null default true,
  sealed_at timestamptz not null default now(),
  lifted_at timestamptz
);

alter table press.challenges enable row level security;
alter table press.matches enable row level security;
alter table press.round_seals enable row level security;
create policy challenges_read on press.challenges for select to authenticated
  using (press.is_member() and (press.me()).id in (proposer, opponent));
grant select on press.challenges to authenticated;
grant select, insert, update on press.challenges, press.matches, press.round_seals to service_role;
grant select on press.members, press.rounds, press.round_players, press.hole_scores, press.layouts, press.courses to service_role;

-- A sealed round is hidden from everyone but its players until the seal is lifted.
create or replace function press.can_view_round(p_round uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select exists (
    select 1 from press.rounds r, press.me() m
    where r.id = p_round and m.id is not null and r.club_id = m.club_id
      and (r.created_by = m.id
        or exists (select 1 from press.round_players p where p.round_id = r.id and p.member_id = m.id)
        or (r.visibility = 'club' and not exists (select 1 from press.round_seals s where s.round_id = r.id and s.active)))
  )
$$;

-- The server function's only way to find the caller: the active member for an auth id.
create or replace function press.member_for(p_auth uuid) returns press.members
language sql stable security definer set search_path = press, pg_temp as $$
  select m.* from press.members m where m.auth_user_id = p_auth and m.status = 'active'
$$;
revoke all on function press.member_for(uuid) from public, anon, authenticated;
grant execute on function press.member_for(uuid) to service_role;
