-- The Press V2: courses, handicaps, rounds, scores, games (spec §4, §6.1, §7, §18). Local tests only until approved.
--
-- The server is the authority for: who may see a round, who may write a card, every score value, the handicap
-- snapshot at the start, the holes played and their pars, idempotent retries and the audit trail.
-- Game results are worked out by the shared TypeScript rules from these canonical scores (points only, no money).
-- A ghost's past card is copied into a table nobody can read; a hole is revealed only once the live golfers score it.

-- ------------------------------------------------------------------ handicaps

create table press.handicap_history (
  id bigint generated always as identity primary key,
  member_id uuid not null references press.members(id),
  index_value numeric(3,1) not null check (index_value between -10 and 54),
  effective_on date not null,
  source text not null default 'self' check (source in ('self', 'admin', 'import')),
  recorded_at timestamptz not null default now()
);
create index handicap_history_member on press.handicap_history (member_id, effective_on desc, id desc);
alter table press.handicap_history enable row level security;
create policy handicap_read on press.handicap_history for select to authenticated
  using (press.is_member() and exists (select 1 from press.members m where m.id = member_id and m.club_id = (press.me()).club_id));
grant select on press.handicap_history to authenticated;

create or replace function press.current_index(p_member uuid) returns numeric
language sql stable security definer set search_path = press, pg_temp as $$
  select index_value from press.handicap_history where member_id = p_member order by effective_on desc, id desc limit 1
$$;

create or replace function press.set_my_index(p_index numeric, p_effective date default current_date) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if p_index is null or p_index < -10 or p_index > 54 then raise exception 'A handicap index is from +10 to 54.'; end if;
  if p_effective is null or p_effective > current_date + 1 then raise exception 'The date cannot be in the future.'; end if;
  insert into press.handicap_history (member_id, index_value, effective_on) values (m.id, round(p_index, 1), p_effective);
end $$;

-- Must agree with courseHandicap() in src/domain/golf/handicap.ts (a test checks a grid of values).
create or replace function press.course_handicap(p_index numeric, p_rating numeric, p_slope int, p_par int, p_tee_holes int, p_holes_played int)
returns int language sql immutable set search_path = pg_catalog as $$
  -- float8 on purpose: the same arithmetic as JavaScript, so a value on a .5 boundary rounds the same way.
  select case
    when p_index is null or p_rating is null or p_slope is null or p_par is null then null
    when p_slope < 55 or p_slope > 155 then null
    when p_tee_holes = 9 and p_holes_played <> 9 then null
    when p_tee_holes = 9 then floor((p_index::float8 / 2) * (p_slope::float8 / 113) + (p_rating::float8 - p_par) + 0.5)::int
    when p_holes_played = 9 then floor((p_index::float8 * (p_slope::float8 / 113) + (p_rating::float8 - p_par)) / 2 + 0.5)::int
    else floor(p_index::float8 * (p_slope::float8 / 113) + (p_rating::float8 - p_par) + 0.5)::int
  end
$$;

-- ------------------------------------------------------------------ courses and layouts

create table press.courses (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references press.clubs(id),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  place text not null default '' check (char_length(place) <= 80),
  verified boolean not null default false,
  created_by uuid not null references press.members(id),
  created_at timestamptz not null default now()
);
create unique index courses_name on press.courses (club_id, lower(btrim(name)));

-- One row per tee and version. A layout is never changed once saved: a correction is a new version.
create table press.layouts (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references press.courses(id),
  tee_name text not null check (char_length(btrim(tee_name)) between 1 and 30),
  version int not null default 1,
  holes jsonb not null,
  holes_count int not null check (holes_count in (9, 18)),
  rating numeric(4,1) check (rating is null or rating between 25 and 85),
  slope int check (slope is null or slope between 55 and 155),
  par int not null,
  created_by uuid not null references press.members(id),
  created_at timestamptz not null default now(),
  unique (course_id, tee_name, version)
);

alter table press.courses enable row level security;
alter table press.layouts enable row level security;
create policy courses_read on press.courses for select to authenticated using (press.is_member() and club_id = (press.me()).club_id);
create policy layouts_read on press.layouts for select to authenticated
  using (press.is_member() and exists (select 1 from press.courses c where c.id = course_id and c.club_id = (press.me()).club_id));
grant select on press.courses, press.layouts to authenticated;

/** Plain-words problem with a hole list, or null. Same rules as validateHoles() in layout.ts. */
create or replace function press.holes_problem(p jsonb) returns text language plpgsql immutable set search_path = pg_catalog as $$
declare n int; h jsonb; nums int[] := '{}'; sis int[] := '{}'; ids text[] := '{}';
begin
  if p is null or jsonb_typeof(p) <> 'array' then return 'The card needs a list of holes.'; end if;
  n := jsonb_array_length(p);
  if n not in (9, 18) then return 'A card has 9 or 18 holes.'; end if;
  for h in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(h->'id') <> 'string' or char_length(h->>'id') not between 1 and 64 then return 'Every hole needs an id.'; end if;
    if jsonb_typeof(h->'number') <> 'number' or jsonb_typeof(h->'par') <> 'number' or jsonb_typeof(h->'si') <> 'number' then return 'Every hole needs a number, par and stroke index.'; end if;
    if (h->>'number')::numeric not between 1 and 18 or (h->>'number')::numeric % 1 <> 0 then return 'Hole numbers run from 1 to 18.'; end if;
    if (h->>'par')::numeric not in (3, 4, 5, 6) then return format('Hole %s: par must be 3 to 6.', h->>'number'); end if;
    if (h->>'si')::numeric not between 1 and 18 or (h->>'si')::numeric % 1 <> 0 then return format('Hole %s: stroke index must be 1 to 18.', h->>'number'); end if;
    if h ? 'yards' and jsonb_typeof(h->'yards') = 'number' and (h->>'yards')::numeric not between 40 and 800 then return format('Hole %s: yards look wrong.', h->>'number'); end if;
    if h ? 'altPar' and jsonb_typeof(h->'altPar') = 'number' and (h->>'altPar')::numeric <> (h->>'par')::numeric + 1 then return format('Hole %s: the other par must be one more.', h->>'number'); end if;
    nums := nums || (h->>'number')::int; sis := sis || (h->>'si')::int; ids := ids || (h->>'id');
  end loop;
  if (select count(distinct x) from unnest(nums) x) <> n then return 'Two holes have the same number.'; end if;
  if (select count(distinct x) from unnest(sis) x) <> n then return 'Two holes have the same stroke index.'; end if;
  if (select count(distinct x) from unnest(ids) x) <> n then return 'Two holes have the same id.'; end if;
  return null;
end $$;

create or replace function press.add_course(p_name text, p_place text default '') returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; c uuid;
begin
  m := press.require_member();
  if exists (select 1 from press.courses where club_id = m.club_id and lower(btrim(name)) = lower(btrim(p_name))) then
    raise exception 'That course is already in the library.';
  end if;
  insert into press.courses (club_id, name, place, created_by) values (m.club_id, btrim(p_name), btrim(coalesce(p_place, '')), m.id) returning id into c;
  return c;
end $$;

-- Any member may add a tee card (it starts unverified); a change to a card makes a new version and never edits a played one.
create or replace function press.save_layout(p_course uuid, p_tee text, p_holes jsonb, p_rating numeric default null, p_slope int default null) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; prob text; v int; lid uuid; tpar int;
begin
  m := press.require_member();
  if not exists (select 1 from press.courses where id = p_course and club_id = m.club_id) then raise exception 'No such course.'; end if;
  prob := press.holes_problem(p_holes);
  if prob is not null then raise exception '%', prob; end if;
  if (p_rating is null) <> (p_slope is null) then raise exception 'Give both the rating and the slope, or neither.'; end if;
  select coalesce(max(version), 0) + 1 into v from press.layouts where course_id = p_course and tee_name = btrim(p_tee);
  select sum((h->>'par')::int) into tpar from jsonb_array_elements(p_holes) h;
  insert into press.layouts (course_id, tee_name, version, holes, holes_count, rating, slope, par, created_by)
    values (p_course, btrim(p_tee), v, p_holes, jsonb_array_length(p_holes), p_rating, p_slope, tpar, m.id) returning layouts.id into lid;
  update press.courses set verified = false where id = p_course and v > 1;
  return lid;
end $$;

create or replace function press.verify_course(p_course uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare a press.members;
begin
  a := press.require_admin();
  update press.courses set verified = p_verified where id = p_course and club_id = a.club_id;
  insert into press.audit (club_id, actor, action, subject, detail) values (a.club_id, a.id, 'verify_course', p_course, jsonb_build_object('verified', p_verified));
end $$;

-- ------------------------------------------------------------------ rounds

create table press.rounds (
  id uuid primary key, -- made by the phone, so Tee off can be retried safely
  club_id uuid not null references press.clubs(id),
  created_by uuid not null references press.members(id),
  layout_id uuid not null references press.layouts(id),
  layout jsonb not null, -- frozen snapshot: course name, tee, full card
  scope text not null check (scope in ('all', 'front', 'back')),
  holes jsonb not null, -- holes played, in order, with this round's par choices
  par_choices jsonb not null default '{}',
  unresolved text[] not null default '{}',
  play_date date not null,
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  status text not null default 'in_progress' check (status in ('in_progress', 'finished', 'abandoned')),
  visibility text not null default 'private' check (visibility in ('private', 'club')),
  revision int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table press.round_players (
  round_id uuid not null references press.rounds(id),
  pid text not null check (char_length(pid) between 1 and 64),
  kind text not null check (kind in ('member', 'guest', 'ghost')),
  member_id uuid references press.members(id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  index_at_start numeric(3,1),
  course_handicap int,
  can_score boolean not null,
  ghost_source uuid references press.rounds(id), -- the past round a ghost replays
  ghost_owner text, ghost_date date,
  ord int not null,
  primary key (round_id, pid),
  unique (round_id, member_id),
  check ((kind = 'member') = (member_id is not null)),
  check ((kind = 'ghost') = (ghost_source is not null))
);

-- The ghost's past card. No grants: only the functions below read it, and only for revealed holes.
create table press.ghost_cards (
  round_id uuid not null, pid text not null, hole_id text not null, gross smallint not null,
  primary key (round_id, pid, hole_id),
  foreign key (round_id, pid) references press.round_players(round_id, pid)
);

create table press.hole_scores (
  round_id uuid not null, pid text not null, hole_id text not null,
  gross smallint check (gross between 1 and 99),
  putts smallint check (putts between 0 and 20),
  penalties smallint check (penalties between 0 and 20),
  bunker_shots smallint check (bunker_shots between 0 and 20),
  tee_direction text not null default 'unknown' check (tee_direction in ('left', 'center', 'right', 'unknown', 'na')),
  tee_outcome text not null default 'unknown' check (tee_outcome in ('fairway', 'rough', 'bunker', 'ob', 'water', 'other', 'unknown', 'na')),
  gir_value boolean, gir_source text not null default 'unknown' check (gir_source in ('explicit', 'derived', 'unknown')),
  revision int not null default 1,
  updated_by uuid not null references press.members(id),
  updated_at timestamptz not null default now(),
  primary key (round_id, pid, hole_id),
  foreign key (round_id, pid) references press.round_players(round_id, pid),
  check (putts is null or gross is null or putts <= gross),
  check (penalties is null or gross is null or penalties < gross)
);

create table press.round_games (
  round_id uuid not null references press.rounds(id),
  game_id uuid not null,
  format_id text not null check (format_id in ('match', 'stroke', 'skins', 'nassau', 'stableford', 'vegas', 'wolf', 'snake')),
  ruleset text not null check (char_length(ruleset) <= 40),
  settings jsonb not null check (octet_length(settings::text) <= 4000),
  player_ids text[] not null,
  hole_ids text[] not null,
  created_at timestamptz not null default now(),
  primary key (round_id, game_id)
);
create table press.game_events (
  id bigint generated always as identity primary key,
  round_id uuid not null, game_id uuid not null,
  event jsonb not null check (octet_length(event::text) <= 1000),
  by_member uuid not null references press.members(id),
  at timestamptz not null default now(),
  foreign key (round_id, game_id) references press.round_games(round_id, game_id)
);

-- Idempotency keys and the append-only audit of every change.
create table press.round_requests (round_id uuid not null references press.rounds(id), request_id text not null check (char_length(request_id) between 1 and 80), at timestamptz not null default now(), primary key (round_id, request_id));
create table press.round_audit (
  id bigint generated always as identity primary key,
  round_id uuid not null references press.rounds(id), request_id text not null, actor uuid not null references press.members(id),
  kind text not null, pid text, hole_id text, before jsonb, after jsonb, at timestamptz not null default now()
);

-- Who may see a round: its creator, its players, and (for club rounds) the club. Private is the default.
create or replace function press.can_view_round(p_round uuid) returns boolean
language sql stable security definer set search_path = press, pg_temp as $$
  select exists (
    select 1 from press.rounds r, press.me() m
    where r.id = p_round and m.id is not null and r.club_id = m.club_id
      and (r.created_by = m.id or r.visibility = 'club' or exists (select 1 from press.round_players p where p.round_id = r.id and p.member_id = m.id))
  )
$$;

alter table press.rounds enable row level security;
alter table press.round_players enable row level security;
alter table press.ghost_cards enable row level security;
alter table press.hole_scores enable row level security;
alter table press.round_games enable row level security;
alter table press.game_events enable row level security;
alter table press.round_requests enable row level security;
alter table press.round_audit enable row level security;
create policy rounds_read on press.rounds for select to authenticated using (press.can_view_round(id));
create policy players_read on press.round_players for select to authenticated using (press.can_view_round(round_id));
create policy scores_read on press.hole_scores for select to authenticated using (press.can_view_round(round_id));
create policy games_read on press.round_games for select to authenticated using (press.can_view_round(round_id));
create policy events_read on press.game_events for select to authenticated using (press.can_view_round(round_id));
create policy audit_round_read on press.round_audit for select to authenticated using (press.can_view_round(round_id));
grant select on press.rounds, press.round_players, press.hole_scores, press.round_games, press.game_events, press.round_audit to authenticated;
-- ghost_cards and round_requests: no grants at all.

-- ------------------------------------------------------------------ commands

create or replace function press.round_lock(p_round uuid, p_request text, p_expected int) returns press.rounds
language plpgsql security definer set search_path = press, pg_temp as $$
declare r press.rounds;
begin
  select * into r from press.rounds where id = p_round for update;
  if r.id is null or not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
  if p_expected is not null and p_expected <> r.revision and not exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then
    raise exception 'This card changed on another device. Refresh and try again.' using errcode = '40001';
  end if;
  return r;
end $$;

-- Applies the round's par choices to the selected holes and lists slash holes still unknown.
create or replace function press.holes_for(p_card jsonb, p_scope text, p_choices jsonb, out holes jsonb, out unresolved text[])
language plpgsql immutable set search_path = pg_catalog as $$
declare n int := jsonb_array_length(p_card); h jsonb; c int; lo int; hi int;
begin
  holes := '[]'; unresolved := '{}';
  if p_scope <> 'all' and n <> 18 then raise exception 'A nine-hole card is played as a whole.'; end if;
  lo := case p_scope when 'back' then 9 else 0 end; hi := case p_scope when 'front' then 8 when 'back' then 17 else n - 1 end;
  for i in lo..hi loop
    h := p_card->i;
    if p_choices ? (h->>'id') then
      c := (p_choices->>(h->>'id'))::int;
      if not (h ? 'altPar' and jsonb_typeof(h->'altPar') = 'number') or c not in ((h->>'par')::int, (h->>'altPar')::int) then
        raise exception 'Hole %: that par is not one of its choices.', h->>'number';
      end if;
      h := jsonb_set(h, '{par}', to_jsonb(c));
    elsif h ? 'altPar' and jsonb_typeof(h->'altPar') = 'number' then
      unresolved := unresolved || (h->>'id');
    end if;
    holes := holes || jsonb_build_array(h);
  end loop;
end $$;

/**
 * Tee off. p: {id, layout_id, scope, par_choices, play_date, time_zone, visibility,
 *   players: [{pid, kind: member|guest|ghost, member_id?, name?, index? (guests only), ghost_round?, ghost_pid? or ghost_member?}],
 *   games: [{game_id, format_id, ruleset, settings, player_ids, hole_ids?}]}
 * Member handicaps come from the server's history, never from the phone. Retrying with the same id returns the round.
 */
create or replace function press.start_round(p jsonb) returns uuid
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; l press.layouts; c press.courses; rid uuid := (p->>'id')::uuid; x jsonb; i int := 0;
  hs jsonb; un text[]; idx numeric; nm text; src press.rounds; sp press.round_players; n_live int := 0; g jsonb; hid text;
begin
  m := press.require_member();
  if rid is null then raise exception 'A round needs an id.'; end if;
  if exists (select 1 from press.rounds where id = rid) then
    if exists (select 1 from press.rounds where id = rid and created_by = m.id) then return rid; end if;
    raise exception 'That round id is already used.';
  end if;
  select * into l from press.layouts where id = (p->>'layout_id')::uuid;
  select * into c from press.courses where id = l.course_id and club_id = m.club_id;
  if c.id is null then raise exception 'Pick a course from the library.'; end if;
  select * into hs, un from press.holes_for(l.holes, coalesce(p->>'scope', 'all'), coalesce(p->'par_choices', '{}'));
  if jsonb_array_length(coalesce(p->'players', '[]')) not between 1 and 8 then raise exception 'A round has 1 to 8 players.'; end if;
  insert into press.rounds (id, club_id, created_by, layout_id, layout, scope, holes, par_choices, unresolved, play_date, time_zone, visibility)
    values (rid, m.club_id, m.id, l.id,
      jsonb_build_object('layoutId', l.id, 'version', l.version, 'courseName', c.name, 'holes', l.holes,
        'tee', case when l.rating is null then null else jsonb_build_object('teeId', l.id, 'name', l.tee_name, 'holes', l.holes_count, 'rating', l.rating, 'slope', l.slope, 'par', l.par) end),
      coalesce(p->>'scope', 'all'), hs, coalesce(p->'par_choices', '{}'), un,
      coalesce((p->>'play_date')::date, current_date), coalesce(p->>'time_zone', 'UTC'), coalesce(p->>'visibility', 'private'));
  for x in select * from jsonb_array_elements(p->'players') loop
    i := i + 1;
    if x->>'kind' = 'member' then
      select display_name into nm from press.members where id = (x->>'member_id')::uuid and club_id = m.club_id and status = 'active';
      if nm is null then raise exception 'A player is not an active member.'; end if;
      idx := press.current_index((x->>'member_id')::uuid);
      insert into press.round_players (round_id, pid, kind, member_id, name, index_at_start, course_handicap, can_score, ord)
        values (rid, x->>'pid', 'member', (x->>'member_id')::uuid, nm, idx, press.course_handicap(idx, l.rating, l.slope, l.par, l.holes_count, jsonb_array_length(hs)), true, i);
      n_live := n_live + 1;
    elsif x->>'kind' = 'guest' then
      idx := (x->>'index')::numeric;
      if idx is not null and (idx < -10 or idx > 54) then raise exception 'A guest''s handicap index is from +10 to 54.'; end if;
      insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ord)
        values (rid, x->>'pid', 'guest', btrim(x->>'name'), idx, press.course_handicap(idx, l.rating, l.slope, l.par, l.holes_count, jsonb_array_length(hs)), true, i);
      n_live := n_live + 1;
    elsif x->>'kind' = 'ghost' then
      select * into src from press.rounds where id = (x->>'ghost_round')::uuid;
      if src.id is null or not press.can_view_round(src.id) or src.status <> 'finished' then raise exception 'That past round cannot be used as a ghost.'; end if;
      if src.layout_id <> l.id then raise exception 'A ghost must have played the same course and tees.'; end if;
      select * into sp from press.round_players where round_id = src.id and kind <> 'ghost'
        and (pid = x->>'ghost_pid' or (x->>'ghost_pid' is null and member_id = (x->>'ghost_member')::uuid));
      if sp.pid is null then raise exception 'That past round cannot be used as a ghost.'; end if;
      if sp.member_id is distinct from m.id and src.visibility <> 'club' then raise exception 'Not shared by its owner.'; end if;
      insert into press.round_players (round_id, pid, kind, name, index_at_start, course_handicap, can_score, ghost_source, ghost_owner, ghost_date, ord)
        values (rid, x->>'pid', 'ghost', sp.name, sp.index_at_start,
          press.course_handicap(sp.index_at_start, l.rating, l.slope, l.par, l.holes_count, jsonb_array_length(hs)), false, src.id, sp.name, src.play_date, i);
      for hid in select h->>'id' from jsonb_array_elements(hs) h loop
        insert into press.ghost_cards (round_id, pid, hole_id, gross)
          select rid, x->>'pid', hid, s.gross from press.hole_scores s where s.round_id = src.id and s.pid = sp.pid and s.hole_id = hid and s.gross is not null;
        if not found then raise exception 'That past round does not cover every hole of this round.'; end if;
      end loop;
    else
      raise exception 'Unknown kind of player.';
    end if;
  end loop;
  if n_live = 0 then raise exception 'A ghost needs someone to play against.'; end if;
  for g in select * from jsonb_array_elements(coalesce(p->'games', '[]')) loop
    perform press.add_game(rid, (g->>'game_id')::uuid, g->>'format_id', g->>'ruleset', g->'settings',
      array(select jsonb_array_elements_text(g->'player_ids')), case when g ? 'hole_ids' then array(select jsonb_array_elements_text(g->'hole_ids')) end, 'start:' || (g->>'game_id'));
  end loop;
  update press.rounds set revision = 1 where id = rid; -- games chosen at Tee off are part of the first version
  return rid;
end $$;

create or replace function press.set_score(p_round uuid, p_pid text, p_hole text, p_patch jsonb, p_request text, p_expected int default null) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; pl press.round_players; h jsonb; par int; prev press.hole_scores; nxt press.hole_scores; k text;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, p_expected);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished. Reopen it to change a score.'; end if;
  select * into pl from press.round_players where round_id = p_round and pid = p_pid;
  if pl.pid is null or not pl.can_score or not (r.created_by = m.id or pl.member_id = m.id) then
    raise exception 'You cannot change this player''s card.' using errcode = '42501';
  end if;
  select x into h from jsonb_array_elements(r.holes) x where x->>'id' = p_hole;
  if h is null then raise exception 'That hole is not part of this round.'; end if;
  par := (h->>'par')::int;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('gross', 'putts', 'penalties', 'bunkerShots', 'teeDirection', 'teeOutcome', 'gir') then raise exception 'Unknown score field.'; end if;
  end loop;
  if p_patch ? 'gross' and p_patch->'gross' <> 'null' and not (jsonb_typeof(p_patch->'gross') = 'number' and (p_patch->>'gross')::numeric between 1 and 99 and (p_patch->>'gross')::numeric % 1 = 0) then
    raise exception 'A score must be a whole number from 1 to 99.';
  end if;
  select * into prev from press.hole_scores where round_id = p_round and pid = p_pid and hole_id = p_hole;
  if found then nxt := prev;
  else nxt := row(p_round, p_pid, p_hole, null, null, null, null, 'unknown', 'unknown', null, 'unknown', 0, m.id, now())::press.hole_scores; end if;
  if p_patch ? 'gross' then nxt.gross := (p_patch->>'gross')::smallint; end if;
  if p_patch ? 'putts' then nxt.putts := (p_patch->>'putts')::smallint; end if;
  if p_patch ? 'penalties' then nxt.penalties := (p_patch->>'penalties')::smallint; end if;
  if p_patch ? 'bunkerShots' then nxt.bunker_shots := (p_patch->>'bunkerShots')::smallint; end if;
  if p_patch ? 'teeDirection' then nxt.tee_direction := p_patch->>'teeDirection'; end if;
  if p_patch ? 'teeOutcome' then nxt.tee_outcome := p_patch->>'teeOutcome'; end if;
  if p_patch ? 'gir' then
    nxt.gir_value := (p_patch->'gir'->>'value')::boolean;
    nxt.gir_source := case when nxt.gir_value is null then 'unknown' else 'explicit' end;
  end if;
  if par = 3 then nxt.tee_direction := 'na'; end if;
  if nxt.putts is not null and nxt.gross is not null and nxt.putts > nxt.gross then raise exception 'Putts cannot be more than the score.'; end if;
  if nxt.penalties is not null and nxt.gross is not null and nxt.penalties >= nxt.gross then raise exception 'Penalty strokes are part of the score, so they must be fewer than it.'; end if;
  if nxt.gir_source <> 'explicit' then
    if nxt.gross is not null and nxt.putts is not null then nxt.gir_value := nxt.gross - nxt.putts <= par - 2; nxt.gir_source := 'derived';
    else nxt.gir_value := null; nxt.gir_source := 'unknown'; end if;
  end if;
  nxt.revision := coalesce(prev.revision, 0) + 1; nxt.updated_by := m.id; nxt.updated_at := now();
  insert into press.hole_scores values (nxt.*)
    on conflict (round_id, pid, hole_id) do update set gross = excluded.gross, putts = excluded.putts, penalties = excluded.penalties,
      bunker_shots = excluded.bunker_shots, tee_direction = excluded.tee_direction, tee_outcome = excluded.tee_outcome,
      gir_value = excluded.gir_value, gir_source = excluded.gir_source, revision = excluded.revision, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, pid, hole_id, before, after) values (p_round, p_request, m.id, 'score', p_pid, p_hole, to_jsonb(prev.gross), to_jsonb(nxt.gross));
  update press.rounds set revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  return r.revision;
end $$;

create or replace function press.choose_par(p_round uuid, p_hole text, p_par int, p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; ch jsonb; hs jsonb; un text[];
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can change the round''s par.' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished.'; end if;
  ch := r.par_choices || jsonb_build_object(p_hole, p_par);
  select * into hs, un from press.holes_for(r.layout->'holes', r.scope, ch);
  update press.rounds set holes = hs, unresolved = un, par_choices = ch, revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, hole_id, after) values (p_round, p_request, m.id, 'par', p_hole, to_jsonb(p_par));
  return r.revision;
end $$;

create or replace function press.add_game(p_round uuid, p_game uuid, p_format text, p_ruleset text, p_settings jsonb, p_players text[], p_holes text[], p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; holes text[];
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can add a game.' using errcode = '42501'; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished.'; end if;
  holes := coalesce(p_holes, array(select x->>'id' from jsonb_array_elements(r.holes) x));
  if cardinality(p_players) < 1 or exists (select 1 from unnest(p_players) x where not exists (select 1 from press.round_players where round_id = p_round and pid = x)) then
    raise exception 'A game player is not in this round.';
  end if;
  if (select count(distinct x) from unnest(p_players) x) <> cardinality(p_players) then raise exception 'A player is listed twice.'; end if;
  if exists (select 1 from unnest(holes) x where not exists (select 1 from jsonb_array_elements(r.holes) h where h->>'id' = x)) then
    raise exception 'A game hole is not part of this round.';
  end if;
  if p_format in ('wolf', 'snake') and exists (select 1 from press.round_players where round_id = p_round and pid = any(p_players) and kind = 'ghost') then
    raise exception 'A ghost cannot make live decisions in this game.';
  end if;
  insert into press.round_games (round_id, game_id, format_id, ruleset, settings, player_ids, hole_ids) values (p_round, p_game, p_format, p_ruleset, coalesce(p_settings, '{}'), p_players, holes);
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, after) values (p_round, p_request, m.id, 'game', to_jsonb(p_format));
  update press.rounds set revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  return r.revision;
end $$;

create or replace function press.add_game_event(p_round uuid, p_game uuid, p_event jsonb, p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds; g press.round_games;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  select * into g from press.round_games where round_id = p_round and game_id = p_game;
  if g.game_id is null then raise exception 'No such game.'; end if;
  if r.status <> 'in_progress' then raise exception 'This round is finished.'; end if;
  if not (r.created_by = m.id or exists (select 1 from press.round_players p where p.round_id = p_round and p.member_id = m.id and p.pid = any(g.player_ids))) then
    raise exception 'Only a player in this game can make that call.' using errcode = '42501';
  end if;
  if p_event->>'type' not in ('wolf', 'press', 'pickup', 'snakeOrder') then raise exception 'Unknown game call.'; end if;
  if not (p_event->>'holeId' = any(g.hole_ids)) then raise exception 'That hole is not part of this game.'; end if;
  insert into press.game_events (round_id, game_id, event, by_member) values (p_round, p_game, p_event || jsonb_build_object('by', m.id::text, 'at', now()), m.id);
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  update press.rounds set revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  return r.revision;
end $$;

create or replace function press.set_round_status(p_round uuid, p_status text, p_request text) returns int
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members; r press.rounds;
begin
  m := press.require_member();
  r := press.round_lock(p_round, p_request, null);
  if exists (select 1 from press.round_requests where round_id = p_round and request_id = p_request) then return r.revision; end if;
  if r.created_by <> m.id then raise exception 'Only the scorekeeper can finish or reopen the round.' using errcode = '42501'; end if;
  if p_status not in ('in_progress', 'finished', 'abandoned') then raise exception 'Unknown status.'; end if;
  update press.rounds set status = p_status, revision = revision + 1, updated_at = now() where id = p_round returning revision into r.revision;
  insert into press.round_requests (round_id, request_id) values (p_round, p_request);
  insert into press.round_audit (round_id, request_id, actor, kind, before, after) values (p_round, p_request, m.id, 'status', to_jsonb(r.status), to_jsonb(p_status));
  return r.revision;
end $$;

create or replace function press.set_round_visibility(p_round uuid, p_visibility text) returns void
language plpgsql security definer set search_path = press, pg_temp as $$
declare m press.members;
begin
  m := press.require_member();
  if p_visibility not in ('private', 'club') then raise exception 'Unknown visibility.'; end if;
  update press.rounds set visibility = p_visibility, updated_at = now() where id = p_round and created_by = m.id;
  if not found then raise exception 'Only the scorekeeper can change who sees this round.' using errcode = '42501'; end if;
end $$;

-- ------------------------------------------------------------------ reads

/** The whole round in the app's Round shape, for someone allowed to see it. Ghost holes only once revealed. */
create or replace function press.round_state(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = press, pg_temp as $$
declare r press.rounds; live text[]; out jsonb;
begin
  if not press.can_view_round(p_round) then raise exception 'No such round.'; end if;
  select * into r from press.rounds where id = p_round;
  select array_agg(pid) into live from press.round_players where round_id = p_round and can_score;
  select jsonb_build_object(
    'schema', 1, 'id', r.id, 'createdBy', r.created_by, 'createdAt', r.created_at, 'playDate', r.play_date, 'timeZone', r.time_zone,
    'status', r.status, 'visibility', r.visibility, 'layout', r.layout, 'scope', r.scope, 'holes', r.holes, 'unresolved', to_jsonb(r.unresolved),
    'parChoices', r.par_choices, 'revision', r.revision, 'audit', '[]'::jsonb, 'seen', '[]'::jsonb,
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.pid, 'kind', p.kind, 'name', p.name, 'memberId', p.member_id, 'index', p.index_at_start,
        'courseHandicap', p.course_handicap, 'canScore', p.can_score) order by p.ord) from press.round_players p where p.round_id = r.id), '[]'),
    'scores', coalesce((select jsonb_object_agg(p.pid, coalesce((select jsonb_object_agg(s.hole_id, jsonb_build_object('holeId', s.hole_id, 'gross', s.gross, 'putts', s.putts,
        'penalties', s.penalties, 'bunkerShots', s.bunker_shots, 'teeDirection', s.tee_direction, 'teeOutcome', s.tee_outcome,
        'gir', jsonb_build_object('value', s.gir_value, 'source', s.gir_source), 'revision', s.revision)) from press.hole_scores s where s.round_id = r.id and s.pid = p.pid), '{}'))
        from press.round_players p where p.round_id = r.id and p.kind <> 'ghost'), '{}'),
    'games', coalesce((select jsonb_agg(jsonb_build_object('id', g.game_id, 'formatId', g.format_id, 'rulesetVersion', g.ruleset, 'settings', g.settings,
        'playerIds', to_jsonb(g.player_ids), 'holeIds', to_jsonb(g.hole_ids), 'createdAt', g.created_at,
        'events', coalesce((select jsonb_agg(e.event order by e.id) from press.game_events e where e.round_id = r.id and e.game_id = g.game_id), '[]')) order by g.created_at, g.game_id)
        from press.round_games g where g.round_id = r.id), '[]'),
    'ghosts', coalesce((select jsonb_object_agg(p.pid, jsonb_build_object('roundId', p.ghost_source, 'ownerId', '', 'ownerName', p.ghost_owner, 'playDate', p.ghost_date,
        'indexAtPlay', p.index_at_start, 'policy', jsonb_build_object('kind', 'specific', 'roundId', p.ghost_source), 'seed', '', 'candidates', '[]'::jsonb,
        'gross', coalesce((select jsonb_object_agg(c.hole_id, c.gross) from press.ghost_cards c
            where c.round_id = r.id and c.pid = p.pid
              and not exists (select 1 from unnest(live) lp where not exists (select 1 from press.hole_scores s where s.round_id = r.id and s.pid = lp and s.hole_id = c.hole_id and s.gross is not null))), '{}')))
        from press.round_players p where p.round_id = r.id and p.kind = 'ghost'), '{}')
  ) into out;
  return out;
end $$;

/** My rounds and the club's shared rounds, newest first, for the Play list. */
create or replace function press.my_rounds(p_limit int default 50) returns table (id uuid, course_name text, tee_name text, play_date date, status text, players text[], holes int, scored int)
language sql stable security definer set search_path = press, pg_temp as $$
  select r.id, r.layout->>'courseName', r.layout->'tee'->>'name', r.play_date, r.status,
    array(select p.name from press.round_players p where p.round_id = r.id order by p.ord),
    jsonb_array_length(r.holes),
    (select count(distinct s.hole_id)::int from press.hole_scores s where s.round_id = r.id and s.gross is not null)
  from press.rounds r
  where press.can_view_round(r.id) and (r.created_by = (press.me()).id or exists (select 1 from press.round_players p where p.round_id = r.id and p.member_id = (press.me()).id))
  order by r.play_date desc, r.created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;

-- New functions only (the identity script granted its own). Everything starts locked, then exactly what a member needs.
revoke all on all functions in schema press from public;
grant execute on function press.can_view_round(uuid), press.current_index(uuid), press.course_handicap(numeric, numeric, int, int, int, int),
  press.holes_problem(jsonb), press.holes_for(jsonb, text, jsonb),
  press.set_my_index(numeric, date), press.add_course(text, text), press.save_layout(uuid, text, jsonb, numeric, int), press.verify_course(uuid, boolean),
  press.start_round(jsonb), press.set_score(uuid, text, text, jsonb, text, int), press.choose_par(uuid, text, int, text),
  press.add_game(uuid, uuid, text, text, jsonb, text[], text[], text), press.add_game_event(uuid, uuid, jsonb, text),
  press.set_round_status(uuid, text, text), press.set_round_visibility(uuid, text), press.round_state(uuid), press.my_rounds(int) to authenticated;
-- press.round_lock is internal: no grant.
