-- Dual-par ("slash") holes, and changing a hole's par or stroke index for one round. Re-runnable.
--
-- A slash hole (3/4, 4/5 or 5/6) plays one stroke longer on some days, for example when the tee is moved back. It is stored as
-- its usual par plus alt_par. Each set of tees can also record the rating and slope of the long layout (every slash hole at
-- its longer par). A round keeps its own choices, never touching the course:
--   rounds.hole_pars  { "18": 5 }   par per hole for this round. A slash hole with no entry is "don't know" (shown as 4/5).
--   rounds.hole_si    { "18": 9 }   stroke indexes that were moved for this round (the holes in between shift by one).
-- The rating, slope and par the round is played to come from the tees: the long layout when every slash hole plays long and
-- it is recorded, and otherwise an estimate of 0.2 rating and 1 slope per stroke of par (Golf.roundLayout gives the same).
-- Each player's course handicap for the round is worked out again from their index on the day whenever a choice changes.
-- Only players in a round in progress can change it. Finished rounds and past rounds are never changed.

alter table public.holes add column if not exists alt_par int;
alter table public.holes drop constraint if exists holes_alt_par_check;
alter table public.holes add constraint holes_alt_par_check check (alt_par is null or alt_par = par + 1);
alter table public.tees add column if not exists alt_course_rating numeric(4,1);
alter table public.tees add column if not exists alt_slope int;
alter table public.tees drop constraint if exists tees_alt_check;
alter table public.tees add constraint tees_alt_check check ((alt_course_rating is null) = (alt_slope is null) and (alt_slope is null or alt_slope between 55 and 155)
  and (alt_course_rating is null or alt_course_rating between 27 and 80));
alter table public.rounds add column if not exists hole_pars jsonb not null default '{}';
alter table public.rounds add column if not exists hole_si jsonb not null default '{}';
alter table public.rounds add column if not exists layout_rating numeric(4,1);
alter table public.rounds add column if not exists layout_slope int;
alter table public.rounds add column if not exists layout_par int;
alter table public.rounds add column if not exists layout_estimated boolean not null default false;

-- The rating, slope and par a round is played to (see the note at the top; the same rule as Golf.roundLayout).
create or replace function public.round_layout(p_round uuid, out course_rating numeric, out slope int, out par_total int, out estimated boolean)
language plpgsql stable security definer set search_path = public as $$
declare r public.rounds; t public.tees; v_slash int; v_long int; v_use_alt boolean; v_d int; v_alt_par int;
begin
  select * into r from public.rounds where id = p_round; if not found then return; end if;
  select * into t from public.tees where id = r.tee_id;
  select count(*), count(*) filter (where (r.hole_pars->>h.number::text)::int = h.alt_par), coalesce(sum(h.alt_par - h.par), 0)
    into v_slash, v_long, v_alt_par from public.holes h where h.course_id = r.course_id and h.alt_par is not null;
  v_use_alt := v_slash > 0 and v_long = v_slash and t.alt_course_rating is not null and t.alt_slope is not null;
  select coalesce(sum(coalesce((r.hole_pars->>h.number::text)::int, h.par) - case when v_use_alt and h.alt_par is not null then h.alt_par else h.par end), 0)
    into v_d from public.holes h where h.course_id = r.course_id;
  course_rating := round(case when v_use_alt then t.alt_course_rating else t.course_rating end + 0.2 * v_d, 1);
  slope := greatest(55, least(155, case when v_use_alt then t.alt_slope else t.slope end + v_d));
  par_total := t.par_total + case when v_use_alt then v_alt_par else 0 end + v_d;
  estimated := v_d <> 0;
end $$;

-- Work out the round's layout again and each player's course handicap from their index on the day.
create or replace function public.round_refresh_handicaps(p_round uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l record; v_course_holes int; v_holes int;
begin
  select * into l from public.round_layout(p_round);
  select c.holes, r.holes_played into v_course_holes, v_holes from public.rounds r join public.courses c on c.id = r.course_id where r.id = p_round;
  update public.rounds set layout_rating = l.course_rating, layout_slope = l.slope, layout_par = l.par_total, layout_estimated = l.estimated where id = p_round;
  update public.round_players set course_handicap_at_round = public.course_handicap(handicap_index_at_round, l.slope, l.course_rating, l.par_total, v_holes, v_course_holes)
  where round_id = p_round;
end $$;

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
  v_lo int; v_hi int; v_rlo numeric; v_rhi numeric; v_old_slash int[] := '{}'; v_new int; rr record;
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
  -- a slash hole (3/4, 4/5, 5/6) is stored as its usual par plus the par one longer
  if exists (select 1 from jsonb_array_elements(p->'hole_list') x where nullif(x->>'alt_par', '') is not null and (x->>'alt_par')::int <> (x->>'par')::int + 1) then
    raise exception 'A hole with two pars is 3/4, 4/5 or 5/6.'; end if;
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
    if (nullif(t->>'alt_course_rating', '') is null) <> (nullif(t->>'alt_slope', '') is null) then raise exception 'For the other layout give both the rating and the slope, or neither.'; end if;
    if nullif(t->>'alt_slope', '') is not null and (t->>'alt_slope')::int not between 55 and 155 then raise exception 'Slope must be 55 to 155.'; end if;
    if nullif(t->>'alt_course_rating', '') is not null and (t->>'alt_course_rating')::numeric not between v_rlo and v_rhi then raise exception 'Course rating must be % to %.', v_rlo, v_rhi; end if;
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

  -- holes: replace par, the slash par and stroke index (rounds keep their own scores and their own choices)
  select coalesce(array_agg(number), '{}') into v_old_slash from public.holes where course_id = v_id and alt_par is not null;
  delete from public.holes where course_id = v_id;
  insert into public.holes (course_id, number, par, stroke_index, alt_par)
  select v_id, (x->>'number')::int, (x->>'par')::int, (x->>'stroke_index')::int, nullif(x->>'alt_par', '')::int from jsonb_array_elements(p->'hole_list') x;
  -- a hole that has just become a slash hole was played at its usual par in the rounds already on this course: say so, so they
  -- do not suddenly show it as "don't know"
  for v_new in select number from public.holes where course_id = v_id and alt_par is not null and not (number = any (v_old_slash)) loop
    update public.rounds r set hole_pars = r.hole_pars || jsonb_build_object(v_new::text, (select par from public.holes where course_id = v_id and number = v_new))
    where r.course_id = v_id and not (r.hole_pars ? v_new::text);
  end loop;

  -- tees: update the ones that already exist (rounds point at them), add new ones, remove only unused ones
  for t in select * from jsonb_array_elements(p->'tees') loop
    v_tee := nullif(t->>'id', '')::uuid;
    if v_tee is not null and exists (select 1 from public.tees where id = v_tee and course_id = v_id) then
      update public.tees set name = btrim(t->>'name'), course_rating = (t->>'course_rating')::numeric, slope = (t->>'slope')::int, par_total = (t->>'par_total')::int,
        alt_course_rating = nullif(t->>'alt_course_rating', '')::numeric, alt_slope = nullif(t->>'alt_slope', '')::int where id = v_tee;
    else
      insert into public.tees (course_id, name, course_rating, slope, par_total, alt_course_rating, alt_slope)
      values (v_id, btrim(t->>'name'), (t->>'course_rating')::numeric, (t->>'slope')::int, (t->>'par_total')::int,
              nullif(t->>'alt_course_rating', '')::numeric, nullif(t->>'alt_slope', '')::int) returning id into v_tee;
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

-- Start a round, now with the par choices for slash holes (left out: "don't know"). The old six-argument call still works.
drop function if exists public.start_round(uuid, uuid, int, int, date, jsonb);
create or replace function public.start_round(p_course uuid, p_tee uuid, p_holes int, p_start_hole int, p_played_on date, p_players jsonb, p_pars jsonb default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_round uuid; c public.courses; t public.tees; x jsonb; i int := 0; v_member uuid; v_index numeric; k text;
begin
  if not public.is_member() then raise exception 'Only members can do this.'; end if;
  select * into c from public.courses where id = p_course; if not found then raise exception 'That course was not found.'; end if;
  select * into t from public.tees where id = p_tee and course_id = p_course; if not found then raise exception 'Pick a set of tees on this course.'; end if;
  if p_holes not in (9, 18) or (c.holes = 9 and p_holes = 18) then raise exception 'Play 9 or 18 holes (a 9-hole course is 9 holes).'; end if;
  if coalesce(p_start_hole, 1) not in (1, 10) or (coalesce(p_start_hole, 1) = 10 and (c.holes = 9 or p_holes = 18)) then raise exception 'A round starts on hole 1, or hole 10 for the back nine.'; end if;
  if p_played_on is null or p_played_on > current_date + 1 or p_played_on < date '2000-01-01' then raise exception 'Pick the day the round was played.'; end if;
  if jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) not between 1 and 8 then raise exception 'A round has 1 to 8 players.'; end if;
  if (select count(distinct x2->>'member_id') from jsonb_array_elements(p_players) x2) <> jsonb_array_length(p_players) then raise exception 'Each player can only be added once.'; end if;
  -- par choices for slash holes: { "18": 5 }. A slash hole left out is "don't know" and is asked again at the hole.
  if p_pars is not null and jsonb_typeof(p_pars) <> 'object' then raise exception 'Unknown par choices.'; end if;
  for k in select jsonb_object_keys(coalesce(p_pars, '{}')) loop
    if not exists (select 1 from public.holes h where h.course_id = p_course and h.number::text = k and h.alt_par is not null
                   and (p_pars->>k) in (h.par::text, h.alt_par::text)) then
      raise exception 'Hole % does not play to that par.', k; end if;
  end loop;
  insert into public.rounds (course_id, tee_id, played_on, holes_played, start_hole, created_by)
  values (p_course, p_tee, p_played_on, p_holes, coalesce(p_start_hole, 1), auth.uid()) returning id into v_round;
  update public.rounds set hole_pars = coalesce(p_pars, '{}') where id = v_round;
  for x in select * from jsonb_array_elements(p_players) loop
    i := i + 1; v_member := (x->>'member_id')::uuid;
    select handicap_index into v_index from public.members where id = v_member;
    if not found then raise exception 'Every player must be a member of the group.'; end if;
    insert into public.round_players (round_id, member_id, position, handicap_index_at_round, course_handicap_at_round, tracks_stats)
    values (v_round, v_member, i, v_index, public.course_handicap(v_index, t.slope, t.course_rating, t.par_total, p_holes, c.holes), coalesce((x->>'tracks_stats')::boolean, false));
  end loop;
  perform public.round_refresh_handicaps(v_round);
  return v_round;
end $$;

-- Change one hole for this round only: its par (null on a slash hole: back to "don't know"; the usual par on any other hole:
-- back to normal) and, if given, its stroke index (the holes in between shift by one). Any player in a round in progress.
create or replace function public.set_round_hole(p_round uuid, p_hole int, p_par int, p_si int default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rounds; h public.holes; v_order int[]; v_vals int[]; v_pos int; v_si jsonb; v_pars jsonb;
begin
  if not exists (select 1 from public.round_players where round_id = p_round and member_id = auth.uid()) then raise exception 'Only players in this round can do this.'; end if;
  select * into r from public.rounds where id = p_round for update;
  if r.status <> 'in_progress' then raise exception 'This round is finished. Open it again to change it.'; end if;
  select * into h from public.holes where course_id = r.course_id and number = p_hole; if not found then raise exception 'That hole is not on this course.'; end if;
  if p_par is not null and p_par not between 3 and 6 then raise exception 'Par must be 3, 4, 5 or 6.'; end if;
  if p_par is null and h.alt_par is null then p_par := h.par; end if;
  v_pars := r.hole_pars - p_hole::text;
  if p_par is not null and (h.alt_par is not null or p_par <> h.par) then v_pars := v_pars || jsonb_build_object(p_hole::text, p_par); end if;
  v_si := r.hole_si;
  if p_si is not null then
    select array_agg(x.number order by x.si), array_agg(x.si order by x.si) into v_order, v_vals
      from (select number, coalesce((r.hole_si->>number::text)::int, stroke_index) si from public.holes where course_id = r.course_id) x;
    v_pos := array_position(v_vals, p_si);
    if v_pos is null then raise exception 'Pick a stroke index from this card.'; end if;
    v_order := array_remove(v_order, p_hole);
    v_order := v_order[1:v_pos - 1] || p_hole || v_order[v_pos:];
    select coalesce(jsonb_object_agg(o.n::text, v_vals[o.i]) filter (where v_vals[o.i] <> hh.stroke_index), '{}') into v_si
      from unnest(v_order) with ordinality o(n, i) join public.holes hh on hh.course_id = r.course_id and hh.number = o.n;
  end if;
  update public.rounds set hole_pars = v_pars, hole_si = v_si where id = p_round;
  perform public.round_refresh_handicaps(p_round);
end $$;

revoke all on function public.round_layout(uuid), public.round_refresh_handicaps(uuid) from public, anon, authenticated;
revoke all on function public.start_round(uuid, uuid, int, int, date, jsonb, jsonb), public.set_round_hole(uuid, int, int, int) from public, anon;
grant execute on function public.start_round(uuid, uuid, int, int, date, jsonb, jsonb), public.set_round_hole(uuid, int, int, int) to authenticated;

-- Eastward Ho!: the 18th plays as a 4 or a 5. The long layout's numbers are Paul's GHIN figures (Blue 71.0/138, Black
-- 73.2/144 at par 72); the other tees have none recorded yet, so a par-5 18th is estimated for them. Rounds already played
-- there were par 4 on the 18th.
update public.holes set alt_par = 5 where number = 18 and par = 4 and course_id in (select id from public.courses where name = 'Eastward Ho!');
update public.tees set alt_course_rating = 71.0, alt_slope = 138 where name = 'Blue' and alt_slope is null and course_id in (select id from public.courses where name = 'Eastward Ho!');
update public.tees set alt_course_rating = 73.2, alt_slope = 144 where name = 'Black' and alt_slope is null and course_id in (select id from public.courses where name = 'Eastward Ho!');
update public.rounds set hole_pars = hole_pars || '{"18": 4}' where not (hole_pars ? '18') and course_id in (select id from public.courses where name = 'Eastward Ho!');
