-- BC Dads Golf, Phase 1: play and record. A shared course library, rounds scored hole by hole, handicap snapshots.
-- Re-runnable. Deletes nothing.
--
-- Who can do what (the group is trusted; everything is logged instead of moderated):
--   every member can see every course, round and score;
--   courses are added and changed only through save_course (checked here), and once a round exists on a course it can only be
--   changed as a flagged correction with a reason;
--   rounds are started through start_round, which stores each player's handicap index and course handicap for that day;
--   any player in a round can enter or fix anyone's scores in it, and every change to a score is kept in hole_score_edits.

-- ---------------------------------------------------------------- handicap on the member's profile
alter table public.members add column if not exists handicap_index numeric(4,1) check (handicap_index between -10 and 54);

create or replace function public.set_my_handicap(p_index numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  if p_index is not null and (p_index < -10 or p_index > 54) then raise exception 'A handicap index is between +10 and 54.'; end if;
  update public.members set handicap_index = round(p_index, 1) where id = auth.uid();
end $$;

-- ---------------------------------------------------------------- courses
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  location text check (location is null or char_length(location) <= 80),
  holes int not null default 18 check (holes in (9, 18)),
  verified boolean not null default false,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.tees (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  course_rating numeric(4,1) not null check (course_rating between 27 and 80),
  slope int not null check (slope between 55 and 155),
  par_total int not null check (par_total between 27 and 74)
);
create unique index if not exists tees_course_name_idx on public.tees (course_id, lower(btrim(name)));
create table if not exists public.holes (
  course_id uuid not null references public.courses(id) on delete cascade,
  number int not null check (number between 1 and 18),
  par int not null check (par between 3 and 6),
  stroke_index int not null check (stroke_index between 1 and 18),
  primary key (course_id, number),
  unique (course_id, stroke_index)
);
create table if not exists public.hole_yards (
  tee_id uuid not null references public.tees(id) on delete cascade,
  number int not null check (number between 1 and 18),
  yards int not null check (yards between 30 and 800),
  primary key (tee_id, number)
);
create table if not exists public.course_edits (
  id bigint generated always as identity primary key,
  course_id uuid not null references public.courses(id) on delete cascade,
  member_id uuid references public.members(id) on delete set null,
  action text not null check (action in ('created', 'edited', 'verified', 'corrected')),
  flagged boolean not null default false,
  reason text check (reason is null or char_length(reason) <= 300),
  detail jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- rounds and scores
create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id),
  tee_id uuid not null references public.tees(id),
  played_on date not null default current_date,
  holes_played int not null check (holes_played in (9, 18)),
  start_hole int not null default 1 check (start_hole in (1, 10)),
  status text not null default 'in_progress' check (status in ('in_progress', 'complete')),
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists rounds_course_idx on public.rounds (course_id, played_on desc);
create table if not exists public.round_players (
  round_id uuid not null references public.rounds(id) on delete cascade,
  member_id uuid not null references public.members(id),
  position int not null check (position between 1 and 8),     -- order on the card, and the tee order for Wolf
  handicap_index_at_round numeric(4,1),                       -- snapshot: the index on the day
  course_handicap_at_round int,                               -- snapshot: worked out from the index and these tees
  tracks_stats boolean not null default false,
  primary key (round_id, member_id),
  unique (round_id, position)
);
create table if not exists public.hole_scores (
  round_id uuid not null,
  member_id uuid not null,
  hole_number int not null check (hole_number between 1 and 18),
  strokes int not null check (strokes between 1 and 20),
  putts int check (putts between 0 and 10),
  tee_result text check (tee_result in ('fairway', 'left', 'right')),
  strokes_to_green int check (strokes_to_green between 1 and 15),
  penalties int check (penalties between 0 and 10),
  gir_override boolean,
  updated_by uuid references public.members(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (round_id, member_id, hole_number),
  foreign key (round_id, member_id) references public.round_players(round_id, member_id) on delete cascade
);
create table if not exists public.hole_score_edits (
  id bigint generated always as identity primary key,
  round_id uuid not null,
  member_id uuid not null,
  hole_number int not null,
  old jsonb,
  new jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index if not exists hole_score_edits_round_idx on public.hole_score_edits (round_id, changed_at);

-- ---------------------------------------------------------------- the rules
-- Course handicap, the same rule as golf.js: index x slope / 113 + (rating - par), .5 rounding up. A 9-hole course stores
-- 9-hole figures (the index is halved); nine holes on an 18-hole tee use half of the 18-hole figure.
create or replace function public.course_handicap(p_index numeric, p_slope int, p_rating numeric, p_par int, p_holes_played int, p_course_holes int)
returns int language sql immutable as $$
  select case when p_index is null then null
    when p_course_holes = 9 then floor((p_index / 2) * (p_slope / 113.0) + (p_rating - p_par) + 0.5)::int
    when p_holes_played = 9 then floor((p_index * (p_slope / 113.0) + (p_rating - p_par)) / 2 + 0.5)::int
    else floor(p_index * (p_slope / 113.0) + (p_rating - p_par) + 0.5)::int end
$$;

-- Add a course, or change one. p: { id?, name, location?, holes: 9|18, source?: 'scan'|'manual', reason?,
--   hole_list: [{ number, par, stroke_index }], tees: [{ id?, name, course_rating, slope, par_total, yards?: { "1": 410, ... } }] }
-- Every check the app makes is made again here, so nothing bad can be saved. Returns the course id.
create or replace function public.save_course(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_name text := btrim(coalesce(p->>'name', ''));
  v_n int := (p->>'holes')::int;
  v_reason text := nullif(btrim(coalesce(p->>'reason', '')), '');
  v_locked boolean := false;
  v_par int; v_cnt int; v_si int[]; h jsonb; t jsonb; v_tee uuid; k text; v_keep uuid[] := '{}';
  v_lo int; v_hi int; v_rlo numeric; v_rhi numeric;
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'Give the course a name of 2 to 80 characters.'; end if;
  if v_n is null or v_n not in (9, 18) then raise exception 'A course has 9 or 18 holes.'; end if;
  if jsonb_typeof(p->'hole_list') <> 'array' or jsonb_array_length(p->'hole_list') <> v_n then raise exception 'Expected % holes.', v_n; end if;
  if jsonb_typeof(p->'tees') <> 'array' or jsonb_array_length(p->'tees') < 1 or jsonb_array_length(p->'tees') > 8 then raise exception 'Add 1 to 8 sets of tees.'; end if;

  -- holes: each number 1..n once; par 3..6; stroke indexes unique (1..18 on 18 holes; 1..9, all odd or all even on 9)
  select count(distinct (x->>'number')::int), sum((x->>'par')::int), array_agg((x->>'stroke_index')::int order by (x->>'number')::int)
    into v_cnt, v_par, v_si from jsonb_array_elements(p->'hole_list') x;
  if v_cnt <> v_n or exists (select 1 from jsonb_array_elements(p->'hole_list') x where (x->>'number')::int not between 1 and v_n) then raise exception 'Each hole 1 to % must appear once.', v_n; end if;
  if exists (select 1 from jsonb_array_elements(p->'hole_list') x where (x->>'par')::int not between 3 and 6) then raise exception 'Par must be 3, 4, 5 or 6.'; end if;
  if (select count(distinct s) from unnest(v_si) s) <> v_n or exists (select 1 from unnest(v_si) s where s is null or s not between 1 and 18) then raise exception 'Stroke indexes must be different on every hole.'; end if;
  if v_n = 18 and exists (select 1 from unnest(v_si) s where s > 18) then raise exception 'Stroke indexes must be 1 to 18.'; end if;
  if v_n = 9 and not ((select bool_and(s <= 9) from unnest(v_si) s) or (select bool_and(s % 2 = 1) from unnest(v_si) s) or (select bool_and(s % 2 = 0) from unnest(v_si) s)) then
    raise exception 'On a 9-hole card the stroke indexes must be 1 to 9, or all odd, or all even.'; end if;
  if v_n = 18 then v_lo := 60; v_hi := 74; v_rlo := 55; v_rhi := 80; else v_lo := 27; v_hi := 37; v_rlo := 27; v_rhi := 40; end if;
  if v_par not between v_lo and v_hi then raise exception 'The pars add up to %, which is not a usual par for % holes.', v_par, v_n; end if;
  for t in select * from jsonb_array_elements(p->'tees') loop
    if char_length(btrim(coalesce(t->>'name', ''))) not between 1 and 30 then raise exception 'Every set of tees needs a name.'; end if;
    if (t->>'slope')::int not between 55 and 155 then raise exception 'Slope must be 55 to 155.'; end if;
    if (t->>'course_rating')::numeric not between v_rlo and v_rhi then raise exception 'Course rating must be % to %.', v_rlo, v_rhi; end if;
    if (t->>'par_total')::int <> v_par then raise exception 'Tee par % does not match the holes (%).', t->>'par_total', v_par; end if;
  end loop;
  if (select count(distinct lower(btrim(x->>'name'))) from jsonb_array_elements(p->'tees') x) <> jsonb_array_length(p->'tees') then raise exception 'Two sets of tees have the same name.'; end if;

  if v_id is null then
    insert into public.courses (name, location, holes, verified, created_by)
    values (v_name, nullif(btrim(coalesce(p->>'location', '')), ''), v_n, coalesce(p->>'source', '') = 'scan', v_uid) returning id into v_id;
    insert into public.course_edits (course_id, member_id, action, detail) values (v_id, v_uid, 'created', jsonb_build_object('source', coalesce(p->>'source', 'manual')));
  else
    if not exists (select 1 from public.courses where id = v_id) then raise exception 'That course was not found.'; end if;
    if (select holes from public.courses where id = v_id) <> v_n then raise exception 'The number of holes cannot change.'; end if;
    v_locked := exists (select 1 from public.rounds where course_id = v_id);
    if v_locked and v_reason is null then raise exception 'Rounds have been played on this course, so a change needs a reason. It will be marked as a correction.'; end if;
    update public.courses set name = v_name, location = nullif(btrim(coalesce(p->>'location', '')), '') where id = v_id;
    insert into public.course_edits (course_id, member_id, action, flagged, reason, detail)
    values (v_id, v_uid, case when v_locked then 'corrected' else 'edited' end, v_locked, v_reason, jsonb_build_object('before', (select jsonb_agg(to_jsonb(h2) order by h2.number) from public.holes h2 where h2.course_id = v_id)));
  end if;

  -- holes: replace par and stroke index (rounds keep their own scores; the card is the course's card)
  delete from public.holes where course_id = v_id;
  insert into public.holes (course_id, number, par, stroke_index)
  select v_id, (x->>'number')::int, (x->>'par')::int, (x->>'stroke_index')::int from jsonb_array_elements(p->'hole_list') x;

  -- tees: update the ones that already exist (rounds point at them), add new ones, remove only unused ones
  for t in select * from jsonb_array_elements(p->'tees') loop
    v_tee := nullif(t->>'id', '')::uuid;
    if v_tee is not null and exists (select 1 from public.tees where id = v_tee and course_id = v_id) then
      update public.tees set name = btrim(t->>'name'), course_rating = (t->>'course_rating')::numeric, slope = (t->>'slope')::int, par_total = (t->>'par_total')::int where id = v_tee;
    else
      insert into public.tees (course_id, name, course_rating, slope, par_total)
      values (v_id, btrim(t->>'name'), (t->>'course_rating')::numeric, (t->>'slope')::int, (t->>'par_total')::int) returning id into v_tee;
    end if;
    v_keep := v_keep || v_tee;
    delete from public.hole_yards where tee_id = v_tee;
    if jsonb_typeof(t->'yards') = 'object' then
      for k in select jsonb_object_keys(t->'yards') loop
        if (t->'yards'->>k) ~ '^\d+$' and k ~ '^\d+$' and k::int between 1 and v_n and (t->'yards'->>k)::int between 30 and 800 then
          insert into public.hole_yards (tee_id, number, yards) values (v_tee, k::int, (t->'yards'->>k)::int);
        end if;
      end loop;
    end if;
  end loop;
  if exists (select 1 from public.tees x where x.course_id = v_id and not (x.id = any (v_keep)) and exists (select 1 from public.rounds r where r.tee_id = x.id)) then
    raise exception 'A set of tees that has been played cannot be removed.';
  end if;
  delete from public.tees x where x.course_id = v_id and not (x.id = any (v_keep));
  return v_id;
end $$;

create or replace function public.verify_course(p_course uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  update public.courses set verified = true where id = p_course;
  if not found then raise exception 'That course was not found.'; end if;
  insert into public.course_edits (course_id, member_id, action) values (p_course, auth.uid(), 'verified');
end $$;

-- Start a round. p_players: [{ member_id, tracks_stats }] in card order. Handicap snapshots are taken here, from each
-- member's index today and the chosen tees.
create or replace function public.start_round(p_course uuid, p_tee uuid, p_holes int, p_start_hole int, p_played_on date, p_players jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_round uuid; c public.courses; t public.tees; x jsonb; i int := 0; v_member uuid; v_index numeric;
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  select * into c from public.courses where id = p_course; if not found then raise exception 'That course was not found.'; end if;
  select * into t from public.tees where id = p_tee and course_id = p_course; if not found then raise exception 'Pick a set of tees on this course.'; end if;
  if p_holes not in (9, 18) or (c.holes = 9 and p_holes = 18) then raise exception 'Play 9 or 18 holes (a 9-hole course is 9 holes).'; end if;
  if coalesce(p_start_hole, 1) not in (1, 10) or (coalesce(p_start_hole, 1) = 10 and (c.holes = 9 or p_holes = 18)) then raise exception 'A round starts on hole 1, or hole 10 for the back nine.'; end if;
  if p_played_on is null or p_played_on > current_date + 1 or p_played_on < date '2000-01-01' then raise exception 'Pick the day the round was played.'; end if;
  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) not between 1 and 8 then raise exception 'A round has 1 to 8 players.'; end if;
  if (select count(distinct x2->>'member_id') from jsonb_array_elements(p_players) x2) <> jsonb_array_length(p_players) then raise exception 'Each player can only be added once.'; end if;
  insert into public.rounds (course_id, tee_id, played_on, holes_played, start_hole, created_by)
  values (p_course, p_tee, p_played_on, p_holes, coalesce(p_start_hole, 1), auth.uid()) returning id into v_round;
  for x in select * from jsonb_array_elements(p_players) loop
    i := i + 1; v_member := (x->>'member_id')::uuid;
    select handicap_index into v_index from public.members where id = v_member;
    if not found then raise exception 'Every player must be a member of the group.'; end if;
    insert into public.round_players (round_id, member_id, position, handicap_index_at_round, course_handicap_at_round, tracks_stats)
    values (v_round, v_member, i, v_index, public.course_handicap(v_index, t.slope, t.course_rating, t.par_total, p_holes, c.holes), coalesce((x->>'tracks_stats')::boolean, false));
  end loop;
  return v_round;
end $$;

-- Players in a round can finish it, or open it again to fix something. Members who are not playing cannot.
create or replace function public.set_round_status(p_round uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.round_players where round_id = p_round and member_id = auth.uid()) then raise exception 'Only players in this round can do this.'; end if;
  if p_status not in ('in_progress', 'complete') then raise exception 'Unknown status.'; end if;
  update public.rounds set status = p_status, completed_at = case when p_status = 'complete' then now() else null end where id = p_round;
end $$;

-- A player can turn the optional stats on or off for anyone in the round.
create or replace function public.set_tracks_stats(p_round uuid, p_member uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.round_players where round_id = p_round and member_id = auth.uid()) then raise exception 'Only players in this round can do this.'; end if;
  update public.round_players set tracks_stats = coalesce(p_on, false) where round_id = p_round and member_id = p_member;
end $$;

-- A round started by mistake can be deleted by whoever started it (or an admin), but only while it has no scores.
-- Scores are never deleted this way.
create or replace function public.delete_empty_round(p_round uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.rounds where id = p_round and (created_by = auth.uid() or public.is_admin())) then raise exception 'Only whoever started this round can delete it.'; end if;
  if exists (select 1 from public.hole_scores where round_id = p_round) then raise exception 'This round has scores, so it cannot be deleted.'; end if;
  delete from public.rounds where id = p_round;
end $$;

-- Score changes: stamp who and when, and keep every earlier version.
create or replace function public.hole_scores_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
drop trigger if exists hole_scores_stamp on public.hole_scores;
create trigger hole_scores_stamp before insert or update on public.hole_scores for each row execute function public.hole_scores_stamp();

create or replace function public.hole_scores_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.hole_score_edits (round_id, member_id, hole_number, old, new, changed_by)
  values (coalesce(new.round_id, old.round_id), coalesce(new.member_id, old.member_id), coalesce(new.hole_number, old.hole_number),
          case when tg_op = 'INSERT' then null else to_jsonb(old) end, case when tg_op = 'DELETE' then null else to_jsonb(new) end, auth.uid());
  return coalesce(new, old);
end $$;
drop trigger if exists hole_scores_history on public.hole_scores;
create trigger hole_scores_history after insert or update or delete on public.hole_scores for each row execute function public.hole_scores_history();

-- Holes on a 9-hole round must be the nine being played.
create or replace function public.hole_scores_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.rounds; v_course_holes int;
begin
  select * into r from public.rounds where id = new.round_id;
  select holes into v_course_holes from public.courses where id = r.course_id;
  if new.hole_number > v_course_holes
     or (r.holes_played = 9 and v_course_holes = 18 and ((r.start_hole = 1 and new.hole_number > 9) or (r.start_hole = 10 and new.hole_number < 10))) then
    raise exception 'Hole % is not part of this round.', new.hole_number;
  end if;
  return new;
end $$;
drop trigger if exists hole_scores_check on public.hole_scores;
create trigger hole_scores_check before insert or update on public.hole_scores for each row execute function public.hole_scores_check();

-- ---------------------------------------------------------------- who can see and change what
alter table public.courses enable row level security;
alter table public.tees enable row level security;
alter table public.holes enable row level security;
alter table public.hole_yards enable row level security;
alter table public.course_edits enable row level security;
alter table public.rounds enable row level security;
alter table public.round_players enable row level security;
alter table public.hole_scores enable row level security;
alter table public.hole_score_edits enable row level security;

do $$ declare t text; begin
  foreach t in array array['courses', 'tees', 'holes', 'hole_yards', 'course_edits', 'rounds', 'round_players', 'hole_scores', 'hole_score_edits'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select using (public.is_member())', t || '_read', t);
  end loop;
end $$;

-- Scores are written directly (so the app can save them while offline and send them later), but only by players in the round.
drop policy if exists hole_scores_write on public.hole_scores;
create policy hole_scores_write on public.hole_scores for insert
  with check (exists (select 1 from public.round_players rp where rp.round_id = hole_scores.round_id and rp.member_id = auth.uid()));
drop policy if exists hole_scores_update on public.hole_scores;
create policy hole_scores_update on public.hole_scores for update
  using (exists (select 1 from public.round_players rp where rp.round_id = hole_scores.round_id and rp.member_id = auth.uid()))
  with check (exists (select 1 from public.round_players rp where rp.round_id = hole_scores.round_id and rp.member_id = auth.uid()));
drop policy if exists hole_scores_delete on public.hole_scores;
create policy hole_scores_delete on public.hole_scores for delete
  using (exists (select 1 from public.round_players rp where rp.round_id = hole_scores.round_id and rp.member_id = auth.uid()));

grant select on public.courses, public.tees, public.holes, public.hole_yards, public.course_edits, public.rounds, public.round_players, public.hole_score_edits to authenticated;
grant select, insert, update, delete on public.hole_scores to authenticated;
revoke all on public.courses, public.tees, public.holes, public.hole_yards, public.course_edits, public.rounds, public.round_players, public.hole_scores, public.hole_score_edits from anon;
grant select, insert, update, delete on public.courses, public.tees, public.holes, public.hole_yards, public.course_edits, public.rounds, public.round_players, public.hole_scores, public.hole_score_edits to service_role;

revoke all on function public.set_my_handicap(numeric), public.save_course(jsonb), public.verify_course(uuid), public.start_round(uuid, uuid, int, int, date, jsonb),
  public.set_round_status(uuid, text), public.set_tracks_stats(uuid, uuid, boolean), public.delete_empty_round(uuid) from public, anon;
grant execute on function public.set_my_handicap(numeric), public.save_course(jsonb), public.verify_course(uuid), public.start_round(uuid, uuid, int, int, date, jsonb),
  public.set_round_status(uuid, text), public.set_tracks_stats(uuid, uuid, boolean), public.delete_empty_round(uuid) to authenticated;

-- ---------------------------------------------------------------- the assistant's run log: which kind of run (for separate limits)
alter table public.ai_runs add column if not exists kind text check (kind is null or kind in ('idea', 'brainstorm', 'scan'));

-- ---------------------------------------------------------------- live updates on the scorecard
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'hole_scores') then
    alter publication supabase_realtime add table public.hole_scores;
  end if;
end $$;
